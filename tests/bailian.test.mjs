import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSpeaker, decodeAudio, narrate } from '../scripts/bailian.mjs'

const key = 'sk-test-only-do-not-distribute'
const voice = 'fixture-voice'
const pcm = Buffer.alloc(4800, 7) // 0.1 seconds of mono 24 kHz, 16-bit PCM
const event = (bytes, finish_reason = 'stop') =>
  'data: ' + JSON.stringify({ output: { audio: { data: bytes.toString('base64') }, finish_reason } }) + '\r\n\r\n'

function fakeService(t, handler) {
  const original = process.env
  process.env = { DASHSCOPE_API_KEY: key }
  t.after(() => { process.env = original })
  return t.mock.method(globalThis, 'fetch', handler)
}

function course(...lines) {
  return { questions: [{ lesson: { steps: lines.map(voice => ({ voice })) } }] }
}

test('the relay speaker uses the same Plus voice and explicit direct settings still take precedence', async t => {
  const requests = fakeService(t, async () => new Response(event(pcm)))
  await createSpeaker()('先看图。')
  const {model, input} = JSON.parse(requests.mock.calls[0].arguments[1].body)
  assert.equal(model, 'qwen-audio-3.1-tts-plus')
  assert.equal(input.voice, 'longanfengyue_v3.1')
  assert.equal(input.rate, 1)
  process.env.TUJIE_BAILIAN_MODEL = 'qwen-audio-3.1-tts-flash'
  process.env.TUJIE_BAILIAN_VOICE = 'fixture-environment'
  const data = course('数一数。')
  assert.equal((await narrate(data, {check:true})).voice, 'fixture-environment')
  const report = await narrate(data, {voice})
  const sent = JSON.parse(requests.mock.calls[1].arguments[1].body)
  assert.equal(report.model, process.env.TUJIE_BAILIAN_MODEL)
  assert.equal(report.voice, voice)
  assert.equal(sent.model, report.model)
  assert.equal(sent.input.voice, report.voice)
})

test('only normalized spoken cues leave the compiler, once per distinct line', async t => {
  const requests = fakeService(t, async () => new Response(event(pcm)))
  const privateText = 'private-worksheet-content'
  const data = course('先算1/2×3。', '再加1。')
  const { lesson } = data.questions[0]
  lesson.course = { steps: [{ voice: '先算2分之1乘以3。', caption: privateText }] }
  lesson.pause = { question: privateText, hint: '数一数。', why: '每组都一样。', options: [privateText] }
  lesson.spokenPause = { question: '现在有几组？' }
  Object.assign(data.questions[0], { studentAnswer: privateText, text: privateText, image: privateText })
  data.questions.push({ lesson })
  const report = await narrate(data, { voice })
  assert.equal(report.embedded, true)
  assert.equal(report.unique, 5)
  const lines = requests.mock.calls.map(({ arguments: [url, options] }) => {
    assert.equal(new URL(url).hostname, 'dashscope.aliyuncs.com')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.authorization, 'Bearer ' + key)
    assert.ok(!JSON.stringify([url, options]).includes(privateText))
    assert.ok(!options.body.includes(key))
    const body = JSON.parse(options.body)
    assert.deepEqual(Object.keys(body).sort(), ['input', 'model'])
    const { input } = body
    assert.equal(input.voice, voice)
    return input.text
  })
  assert.deepEqual(lines.sort(), ['先算2分之1乘以3。', '再加1。', '现在有几组？', '数一数。', '每组都一样。'].sort())
  assert.deepEqual(lesson.clipSeconds, [0.1, 0.1])
  assert.equal(lesson.narration[0], lesson.course.narration[0])
  assert.deepEqual(Object.keys(lesson.narration).sort(), ['0', '1', 'hint', 'question', 'why'])
  assert.ok(!JSON.stringify({ data, report }).includes(key))
})

test('preflight, missing credentials and rejected lines never start a request', async t => {
  const requests = fakeService(t, async () => new Response(event(pcm)))
  const preview = await narrate(course('先看图。'), { voice, check: true })
  assert.equal(preview.embedded, false)
  assert.equal(preview.unique, 1)
  for (const line of ['', '讲'.repeat(221), '学号1234', '电话13800000000', key, 'https://example.invalid']) {
    await assert.rejects(narrate(course('先看图。', line), { voice }), /旁白/)
  }
  process.env.DASHSCOPE_API_KEY = ''
  await assert.rejects(narrate(course('先看图。'), { voice }), /DASHSCOPE_API_KEY/)
  assert.equal(requests.mock.callCount(), 0)
})

test('split SSE and streaming RIFF headers produce one seekable WAV', async () => {
  const sse = Buffer.from(event(pcm.subarray(0, 1234), null) + event(pcm.subarray(1234)) + 'data: [DONE]\n\n')
  const wav = await decodeAudio([sse.subarray(0, 2), sse.subarray(2, 771), sse.subarray(771)])
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(wav.readUInt32LE(4), wav.length - 8)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt32LE(24), 24000)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.toString('ascii', 36, 40), 'data')
  assert.equal(wav.readUInt32LE(40), pcm.length)
  assert.deepEqual(wav.subarray(44), pcm)
  const stream = Buffer.from(wav)
  stream.writeUInt32LE(0xffffffff, 4)
  stream.writeUInt32LE(0xffffffff, 40)
  assert.deepEqual(await decodeAudio([Buffer.from(event(stream))]), wav)
  stream.writeUInt16LE(2, 22)
  await assert.rejects(decodeAudio([Buffer.from(event(stream))]))
})

test('truncated, malformed, duplicate and oversized streams cannot become audio', async () => {
  for (const bad of [
    'data: {', 'data: {"output":{"audio":{"data":"???"},"finish_reason":"stop"}}',
    event(pcm, null) + 'data: [DONE]\n', event(pcm) + event(pcm), event(Buffer.from('RIFF')),
    event(pcm.subarray(0, 200)), event(pcm.subarray(1)), event(Buffer.alloc(60 * 24000 * 2 + 2)),
  ]) await assert.rejects(decodeAudio([Buffer.from(bad)]), /语音/)
})

test('failed synthesis does not mutate the lesson or expose upstream error details', async t => {
  let status
  fakeService(t, async () => new Response(key, { status }))
  for (status of [401, 403, 429, 500]) {
    const data = course('先看图。', '再算一算。')
    const before = structuredClone(data)
    await assert.rejects(narrate(data, { voice }), error => !error.message.includes(key) && /百炼/.test(error.message))
    assert.deepEqual(data, before)
  }
})

test('CLI writes a self-contained file only after all clips succeed', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'tujie-tts-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const output = join(folder, 'lesson.html')
  const cli = fileURLToPath(new URL('../scripts/lesson.mjs', import.meta.url))
  const plan = fileURLToPath(new URL('../examples/word-course-plan.json', import.meta.url))
  // Install the mock before importing the CLI in each subprocess. No live key, keychain or network.
  const stub = `let calls = 0
    globalThis.fetch = async () => new Response(++calls === 2 && process.env.FAIL_SECOND
      ? 'data: {' : ${JSON.stringify(event(pcm))})`
  const run = fail => spawnSync(process.execPath, [
    '--import', 'data:text/javascript;base64,' + Buffer.from(stub).toString('base64'),
    cli, '--tts', 'bailian', '--voice', voice, '--input', plan, '--out', output,
  ], { encoding: 'utf8', env: { HOME: folder, DASHSCOPE_API_KEY: key, FAIL_SECOND: fail } })
  const failed = run('yes')
  assert.equal(failed.status, 1)
  assert.equal(JSON.parse(failed.stdout).ok, false)
  assert.ok(!(failed.stdout + failed.stderr).includes(key))
  await assert.rejects(readFile(output), { code: 'ENOENT' })
  const ok = run('')
  assert.equal(ok.status, 0, ok.stdout + ok.stderr)
  assert.equal(JSON.parse(ok.stdout).audio.embedded, true)
  const html = await readFile(output, 'utf8')
  assert.match(html, /data:audio\/wav;base64,UklGR/)
  assert.ok(!(ok.stdout + ok.stderr + html).includes(key))
  assert.doesNotMatch(html, /dashscope\.aliyuncs\.com/)
})
