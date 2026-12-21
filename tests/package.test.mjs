import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  return result.stdout
}

test('standalone Skill ZIP installs and compiles without the source repository', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tujie-skill-release-'))
  try {
    const info = JSON.parse(run('python3', [join(root, 'tools/tujie-math/package.py'), '--output-dir', folder]))
    const archive = await readFile(info.archive)
    const digest = createHash('sha256').update(archive).digest('hex')
    assert.equal(await readFile(join(folder, 'tujie-math-skill.sha256'), 'utf8'), `${digest}  tujie-math-skill.zip\n`)
    const installed = join(folder, 'installed')
    run('unzip', ['-q', info.archive, '-d', installed])
    const skill = join(installed, 'tujie-math')
    assert.match(await readFile(join(skill, 'LICENSE'), 'utf8'), /^MIT License/)
    assert.match(await readFile(join(skill, 'THIRD_PARTY_NOTICES.md'), 'utf8'), /SIL OPEN FONT LICENSE/)
    assert.deepEqual(JSON.parse(await readFile(join(skill, 'references/eight-fraction-worksheet-plan.json'), 'utf8')),
      JSON.parse(await readFile(join(root, 'examples/eight-fraction-worksheet-plan.json'), 'utf8')))
    const output = join(folder, 'installed.html')
    const report = JSON.parse(run(process.execPath, [join(skill, 'scripts/lesson.mjs'), '--input', join(root, 'examples/fraction-course-plan.json'), '--out', output]))
    assert.equal(report.ready, 1)
    const html = await readFile(output, 'utf8')
    assert.match(html, /异分母减法与分数除法/)
    assert.match(html, /"readonly":true/)
    const eightReport = JSON.parse(run(process.execPath,
      [join(skill, 'scripts/lesson.mjs'), '--input', join(skill, 'references/eight-fraction-worksheet-plan.json'), '--check']))
    assert.equal(eightReport.ready, 8)
    assert.deepEqual(eightReport.counts, { review: 0, teach: 8 })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
