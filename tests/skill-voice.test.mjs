import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { createVoiceServer } from '../server/skill-voice.mjs'
import { decodeAudio, narrate } from '../scripts/bailian.mjs'
import { compile } from '../scripts/compile.mjs'
import { compileFractions } from '../scripts/fractions.mjs'

const ip = '192.0.2.21'
const other = '192.0.2.22'
const route = '/skill-voice/v1/narrate'
const lines = ['先算加法。', '一加二等于三。', '看看图。', '再画三个。', '一共六个。', '记住了吗？']
const good = { lessons: [lines] }
const one = { lessons: [Array(6).fill(lines[0])] }
const wav = await decodeAudio([Buffer.from('data: ' + JSON.stringify({
  output: { audio: { data: Buffer.alloc(2400, 4).toString('base64') }, finish_reason: 'stop' }
}))])
const localFetch = globalThis.fetch
const records = async res => (await res.text()).trim().split('\n').map(line => JSON.parse(line))

async function fixture(t, { speak = async () => wav, now, limits = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'skill-voice-'))
  const path = join(dir, 'quota.sqlite')
  let server
  async function start() {
    server = createVoiceServer({ speak, now, env: { VOICE_DB: path, ...limits } })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  async function stop() {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  await start()
  t.after(async () => {
    if (server.listening) await stop()
    await rm(dir, { recursive: true, force: true })
  })
  function send(data = good, address = ip, options = {}) {
    const headers = { 'content-type': 'application/json', ...options.headers }
    if (address) headers['x-real-ip'] = address
    return localFetch('http://127.0.0.1:' + server.address().port + (options.path || route), {
      method: 'POST', body: typeof data === 'string' ? data : JSON.stringify(data),
      ...options, headers, redirect: 'error'
    })
  }
  function usage() {
    const db = new DatabaseSync(path, { readOnly: true })
    try { return db.prepare('SELECT * FROM usage').all() } finally { db.close() }
  }
  return { send, start, stop, path, usage }
}

test('real sponsored client and all plans work through a local-only mock speaker', async t => {
  const calls = []
  const { send } = await fixture(t, { speak: async line => { calls.push(line); return wav } })
  t.mock.method(globalThis, 'fetch', (url, opts) => {
    assert.equal(url, 'https://primary-math.clyna.ai' + route)
    return send(opts.body, ip, opts)
  })
  for (const file of ['word-course-plan', 'fraction-course-plan', 'eight-fraction-worksheet-plan']) {
    const plan = JSON.parse(await readFile(new URL('../examples/' + file + '.json', import.meta.url)))
    const { data } = plan.type === 'fraction-course' ? compileFractions(plan) : compile(plan)
    calls.length = 0
    const report = await narrate(data, { sponsored: true })
    assert.equal(report.embedded, true)
    assert.equal(report.unique, calls.length)
    assert.equal(new Set(calls).size, calls.length)
    for (const { lesson } of data.questions) {
      for (const part of [lesson, lesson.course].filter(Boolean)) {
        assert.deepEqual(part.clipSeconds, Array(6).fill(0.05))
        assert.equal(Object.keys(part.narration).length, part.pause ? 9 : 6)
      }
    }
  }
})

test('indexed NDJSON streams out of order, deduplicates and stores only aggregate usage', async t => {
  const { send, usage, path, stop } = await fixture(t, { speak: async text => {
    if (text === lines[0]) await delay(20)
    const audio = Buffer.from(wav)
    audio[44] = lines.indexOf(text)
    return audio
  } })
  const res = await send({ lessons: [lines, lines.concat(lines.slice(0,3))] })
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/x-ndjson')
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const events = await records(res)
  assert.deepEqual(events.pop(), { done: true })
  assert.equal(events[0].index, 1)
  assert.deepEqual(events.map(e => e.index).sort(), [0,1,2,3,4,5])
  for (const e of events) assert.equal(Buffer.from(e.wav, 'base64')[44], e.index)
  assert.equal(usage().length, 3)
  for (const row of usage()) {
    assert.equal(row.batches, 1)
    assert.equal(row.lines, 6)
    assert.equal(row.chars, lines.join('').length)
  }
  await stop()
  const disk = await readFile(path)
  for (const needle of [ip, ...lines, 'RIFF', wav.toString('base64')]) assert.equal(disk.includes(needle), false)
})

test('rejects untrusted requests, malformed input and private or irrelevant speech before charging', async t => {
  const { send, usage } = await fixture(t, { speak: async () => assert.fail('no speech expected') })
  const rows = [
    [good, null], [good, 'not-an-ip'], [good, ip + ', ' + other],
    [good, ip, { headers: { origin: 'null' } }], [good, ip, { headers: { origin: 'https://example.com' } }],
    [good, ip, { method: 'PUT' }], [good, ip, { path: route + '?model=custom' }],
    [good, ip, { headers: { 'content-type': 'text/plain' } }], ['{'], [' '.repeat(132000)],
    [null], [{}], [{ lessons: [] }], [{ lessons: [lines.slice(1)] }], [{ lessons: Array(17).fill(lines) }],
    [{ lessons: [Array(6).fill('今天天气好。')] }], [{ lessons: [lines, Array(6).fill('今天很开心。')] }],
    ...['url', 'voice', 'model', 'input', 'image', 'studentAnswer'].map(k => [{ ...good, [k]: 'test' }]),
    ...['', ' ', '哈哈\n', '2 + 3', '甲'.repeat(221), '姓名是小明。', '联系 138 1234 5678。',
      '一、二。\u200b', '请看www.example.cn', '链接 https://example.com', '请听<speak>。', '邮箱a@b.cn',
      '身份证号', '验证码', '分数sk-123', 2, null, [], { text: '加法' }].map(line => [
      { lessons: [lines, [line, ...lines.slice(1)]] }
    ])
  ]
  for (const row of rows) {
    const res = await send(...row)
    assert.equal(res.status, 400, JSON.stringify(row).slice(0, 100))
    assert.deepEqual(await res.json(), { error: 'invalid' })
  }
  assert.deepEqual(usage(), [])
})

test('IP, site and month reservations persist through restart, with Beijing day boundaries', async t => {
  let clock = Date.parse('2026-01-30T15:59:59Z')
  const { send, start, stop, usage } = await fixture(t, {
    now: () => clock,
    limits: { VOICE_IP_DAY_BATCHES: 1, VOICE_DAY_BATCHES: 2, VOICE_MONTH_BATCHES: 3 }
  })
  async function check(address, code, headers) {
    const res = await send(one, address, { headers })
    assert.equal(res.status, code)
    await res.text()
  }
  await check(ip, 200)
  await stop()
  await start()
  await check(ip, 429, { 'x-forwarded-for': other })
  await check('::ffff:192.0.2.21', 429)
  await check(other, 200)
  await check('2001:db8::2', 429)
  clock += 1000
  await check('2001:db8::2', 200)
  await check(ip, 429)
  assert.equal(usage().find(row => row.period === '2026-01').batches, 3)
  assert.equal(usage().find(row => row.period === '2026-01-31' && row.subject === 'all').batches, 1)
  clock += 86400000
  await check(ip, 200)
  assert.equal(usage().length, 3)
})

test('each budget dimension declines the entire batch and never debits a partial reservation', async t => {
  for (const scope of ['IP_DAY', 'DAY', 'MONTH']) {
    for (const [metric, budget] of [['CHARS', lines[0].length], ['LINES', 1]]) {
      const limits = { ['VOICE_' + scope + '_' + metric]: budget }
      const { send, usage } = await fixture(t, { limits })
      assert.equal((await send()).status, 429)
      assert.deepEqual(usage(), [])
      const res = await send(one)
      assert.equal(res.status, 200)
      await res.text()
      assert.equal((await send(one)).status, 429)
      assert.ok(usage().every(row => row.lines === 1 && row.batches === 1))
    }
  }
  for (const raw of ['-1', '20001', 'NaN', '2.5']) {
    assert.throws(() => createVoiceServer({ speak: () => wav, env: { VOICE_DB: '/unused', VOICE_DAY_CHARS: raw } }), /Invalid limit/)
  }
})

test('simultaneous batches obey IP, site and per-batch concurrency ceilings', async t => {
  const gate = Promise.withResolvers()
  let calls = 0
  const { send, usage } = await fixture(t, { speak: async () => { calls++; await gate.promise; return wav } })
  try {
    const first = await send()
    assert.equal((await send()).status, 429)
    assert.equal(calls, 2)
    const second = await send(good, other)
    assert.equal((await send(good, '192.0.2.23')).status, 429)
    assert.equal(calls, 4)
    assert.equal(usage().filter(r => r.subject !== 'all').length, 2)
    gate.resolve()
    for (const res of [first, second]) assert.deepEqual((await records(res)).at(-1), { done: true })
    assert.equal(calls, 12)
  } finally { gate.resolve() }
})

test('upstream error ends the stream safely and does not refund the reserved batch', async t => {
  let calls = 0
  const { send, usage } = await fixture(t, { limits: { VOICE_IP_DAY_BATCHES: 1 }, speak: async () => {
    calls++
    if (calls === 1) return wav
    throw Error('private error containing sk-secret')
  } })
  const events = await records(await send())
  assert.deepEqual(events.at(-1), { error: 'upstream' })
  assert.ok(!JSON.stringify(events).includes('secret'))
  assert.ok(calls < 6)
  assert.ok(usage().every(row => row.lines === 6))
  assert.equal((await send()).status, 429)
})

test('client disconnect stops subsequent synthesis and keeps outstanding work counted', async t => {
  const gate = Promise.withResolvers()
  let calls = 0
  const { send } = await fixture(t, { speak: async () => { calls++; await gate.promise; return wav } })
  try {
    const res = await send()
    await res.body.cancel()
    await delay(40)
    assert.equal((await send()).status, 429)
    gate.resolve()
    await delay(40)
    assert.equal(calls, 2)
    const next = await send(one)
    assert.equal(next.status, 200)
    await next.text()
  } finally { gate.resolve() }
})


test('service entry point handles a release symlink and fails closed without credentials', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'skill-voice-current-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const current = join(folder, 'current')
  await symlink(new URL('../', import.meta.url), current, 'dir')
  const proc = spawnSync(process.execPath, [join(current, 'server/skill-voice.mjs')], {
    env: { DASHSCOPE_API_KEY: '', VOICE_DB: join(folder, 'test.sqlite') },
    encoding: 'utf8', timeout: 3000
  })
  assert.equal(proc.status, 1)
  assert.match(proc.stderr, /configuration or storage unavailable/)
})
