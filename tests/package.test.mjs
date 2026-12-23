import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

function run(command, args, env = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return result.stdout
}

// Simulate the installed skill on a fresh machine and on a Mac with an
// existing preference. Subprocesses cannot contact the service or Keychain.
async function verifyVoiceDefaults(cli, home) {
  const plan = join(root, 'examples/word-course-plan.json')
  const output = join(home, 'spoken.html')
  const mock = `
    globalThis.fetch = async (url, options) => {
      const {model, input} = JSON.parse(options.body)
      if (url !== 'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer' ||
          model !== 'qwen-audio-3.1-tts-plus' || input.voice !== 'longanfengyue_v3.1' ||
          input.rate !== 1) process.exit(90)
      const output = {audio:{data:Buffer.alloc(4800,1).toString('base64')}, finish_reason:'stop'}
      return new Response('data: ' + JSON.stringify({output}))
    }`
  const invoke = (args, env = {}) => spawnSync(process.execPath, [
    '--import', 'data:text/javascript;base64,' + Buffer.from(mock).toString('base64'),
    cli, '--input', plan, ...args,
  ], {encoding:'utf8',env:{HOME:home,USERPROFILE:home,DASHSCOPE_API_KEY:'', ...env}})
  const key = {DASHSCOPE_API_KEY:'test-only-do-not-use'}
  assert.equal(JSON.parse(invoke(['--check']).stdout).audio.mode, 'sponsored')
  assert.equal(JSON.parse(invoke(['--check'], key).stdout).audio.mode, 'direct')
  await mkdir(join(home, '.tujie-math'))
  await writeFile(join(home, '.tujie-math/voice.json'), '{"tts":"bailian"}')
  const preflight = JSON.parse(invoke(['--check']).stdout).audio
  assert.equal(preflight.mode, 'direct')
  assert.equal(preflight.model, 'qwen-audio-3.1-tts-plus')
  assert.equal(preflight.voice, 'longanfengyue_v3.1')
  assert.equal(preflight.embedded, false)
  const out = ['--out', output]
  for (const rejected of [
    invoke([...out, '--tts', 'system'], key),
    invoke(out, { ...key, TUJIE_TTS:'system' }),
    invoke(out), // direct mode without a credential
  ]) {
    assert.equal(rejected.status, 1, rejected.stdout)
    assert.equal(JSON.parse(rejected.stdout).ok, false)
    await assert.rejects(readFile(output), {code:'ENOENT'})
  }
  const result = invoke(out, key)
  assert.equal(result.status, 0, result.stdout)
  assert.deepEqual(JSON.parse(result.stdout).audio, {...preflight, embedded:true})
  const page = await readFile(output, 'utf8')
  assert.ok(!page.includes(key.DASHSCOPE_API_KEY))
  const data = JSON.parse(page.split('id="lesson-data">')[1].split('</script>')[0])
  const {narration,clipSeconds} = data.questions[0].lesson
  assert.deepEqual(Object.keys(narration), ['0','1','2','3','4','5','question','hint','why'])
  for (const clip of Object.values(narration)) assert.match(clip, /^data:audio\/wav;base64,UklGR/)
  assert.deepEqual(clipSeconds, Array(6).fill(.1))
}

test('standalone and RED Skill ZIPs are reproducible and compile without the source repository', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tujie-skill-release-'))
  try {
    // The packager mirrors the CLI into skills/. Build in a disposable copy.
    const source = join(folder, 'source')
    for (const name of ['assets', 'scripts', 'examples', 'skills/tujie-math', 'tools/tujie-math/package.py',
      'LICENSE', 'THIRD_PARTY_NOTICES.md', 'package.json']) {
      await cp(join(root, name), join(source, name), { recursive: true })
    }
    const secret = 'test-only-do-not-package-this-value'
    for (const name of ['.env', 'assets/private.wav', 'scripts/private.json']) {
      await writeFile(join(source, 'skills/tujie-math', name), secret)
    }
    const version = JSON.parse(await readFile(join(root, 'package.json'))).version
    const sample = 'eight-fraction-worksheet-plan.json'
    const html = []
    for (const red of [false, true]) {
      const name = red ? 'tujie-math-redskill' : 'tujie-math-skill'
      const args = [join(source, 'tools/tujie-math/package.py'), '--output-dir', folder]
      if (red) args.push('--redskill')
      const info = JSON.parse(run('python3', args, { DASHSCOPE_API_KEY: secret }))
      const digest = createHash('sha256').update(await readFile(info.archive)).digest('hex')
      assert.equal(JSON.parse(run('python3', args)).sha256, digest)
      assert.equal(await readFile(join(folder, name + '.sha256'), 'utf8'), `${digest}  ${name}.zip\n`)
      const installed = join(folder, name)
      run('unzip', ['-q', info.archive, '-d', installed])
      const skill = red ? installed : join(installed, 'tujie-math')
      const read = file => readFile(join(skill, file), 'utf8')
      const ext = red ? 'js' : 'mjs'
      const files = run('unzip', ['-Z1', info.archive]).trim().split('\n')
      assert.equal(files.length, info.files)
      for (const file of files) {
        assert.doesNotMatch(file, /\.env|private\.|\.wav$/)
        const content = await readFile(join(installed, file), 'utf8')
        assert.ok(!content.includes(secret), file)
        if (red) {
          assert.match(file, /\.(?:md|txt|js|json|html)$/)
          if (/\.(?:js|md)$/.test(file)) assert.ok(!content.includes('.mjs'), file)
        }
      }
      assert.match(await read(red ? 'LICENSE.txt' : 'LICENSE'), /^MIT License/)
      assert.match(await read('THIRD_PARTY_NOTICES.md'), /SIL OPEN FONT LICENSE/)
      assert.ok((await read('SKILL.md')).includes(`scripts/lesson.${ext}`))
      assert.ok((await read(`scripts/bailian.${ext}`)).length > 0)
      if (red) {
        assert.ok((await read('SKILL.md')).includes(`\nversion: ${version}\n`))
        assert.equal(JSON.parse(await read('scripts/package.json')).type, 'module')
        assert.match(await read('INSTALL.md'), /--tts bailian/)
      } else {
        assert.ok(files.includes('tujie-math/agents/openai.yaml'))
      }
      const plan = join(skill, 'references', sample)
      assert.deepEqual(JSON.parse(await readFile(plan)), JSON.parse(await readFile(join(root, 'examples', sample))))
      const cli = join(skill, 'scripts', 'lesson.' + ext)
      const help = JSON.parse(run(process.execPath, [cli, '--help']))
      assert.equal(help.version, version)
      assert.deepEqual(help.defaultNarrator, {model:'qwen-audio-3.1-tts-plus', voice:'longanfengyue_v3.1'})
      const clean = spawnSync(process.execPath,[cli,'--input',plan,'--check'],
        {encoding:'utf8',env:{HOME:folder,USERPROFILE:folder}})
      assert.equal(clean.status,0,clean.stdout)
      assert.equal(JSON.parse(clean.stdout).audio?.mode,'sponsored')
      await verifyVoiceDefaults(cli, installed)
      const output = join(folder, name + '.html')
      const report = JSON.parse(run(process.execPath,
        [cli, '--input', join(root, 'examples/fraction-course-plan.json'), '--out', output, '--local-only']))
      assert.equal(report.ready, 1)
      assert.deepEqual(report.audio, {provider:'system', mode:'local', embedded:false})
      const page = await readFile(output, 'utf8')
      assert.match(page, /异分母减法与分数除法/)
      assert.match(page, /"readonly":true/)
      html.push(page)
      const eightReport = JSON.parse(run(process.execPath, [cli, '--input', plan, '--check', '--tts', 'bailian']))
      assert.equal(eightReport.ready, 8)
      assert.deepEqual(eightReport.counts, { review: 0, teach: 8 })
      assert.equal(eightReport.audio.provider, 'bailian')
      assert.ok(eightReport.audio.unique > 0)
      assert.equal(eightReport.audio.embedded, false)
    }
    assert.ok(html[0] === html[1], 'The RED and standard compilers must produce the same course')
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
