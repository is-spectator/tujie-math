import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compileFractions } from '../scripts/fractions.mjs'
import { compile } from '../scripts/compile.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const fractionPlan = JSON.parse(await readFile(new URL('../examples/fraction-course-plan.json', import.meta.url)))
const eightFractionPlan = JSON.parse(await readFile(new URL('../examples/eight-fraction-worksheet-plan.json', import.meta.url)))
const wordPlan = JSON.parse(await readFile(new URL('../examples/word-course-plan.json', import.meta.url)))

test('public plans compile to a teaching course, including exact fraction work', () => {
  const fractions = compileFractions(fractionPlan)
  assert.deepEqual(fractions.report.counts, { review: 0, teach: 1 })
  assert.equal(fractions.report.items[0].result, '7/8')
  assert.equal(fractions.data.readonly, true)
  assert.equal(fractions.data.questions[0].lesson.course.steps.length, 6)
  assert.equal(fractions.data.questions[0].lesson.course.exercises.length, 2)
  const words = compile(wordPlan)
  assert.equal(words.report.ready, 1)
  assert.equal(words.report.items[0].answer, 12)
})

test('all eight printed fraction questions compile into six distinct offline courses', async () => {
  const { report, data } = compileFractions(eightFractionPlan)
  assert.equal(report.ready, 8)
  assert.deepEqual(report.counts, { review: 0, teach: 8 })
  assert.deepEqual(report.items.map(item => item.result),
    ['13/20', '3/4', '7/20', '2/9', '1', '5/3', '11', '24/5'])
  assert.equal(data.modules.length, 6)
  assert.ok(data.questions.every(question => question.lesson.steps.length === 6 &&
    question.lesson.course.steps.length === 6 &&
    question.lesson.course.exercises.length === 2))

  const folder = await mkdtemp(join(tmpdir(), 'tujie-eight-fractions-'))
  try {
    const output = join(folder, 'eight-lessons.html')
    const result = spawnSync(process.execPath,
      [join(root, 'scripts/lesson.mjs'), '--input', join(root, 'examples/eight-fraction-worksheet-plan.json'), '--out', output],
      { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const html = await readFile(output, 'utf8')
    const embedded = JSON.parse(html.match(/id="lesson-data">([^<]*)<\/script>/)[1])
    assert.equal(embedded.questions.length, 8)
    assert.equal(embedded.modules.length, 6)
    assert.equal(embedded.readonly, true)
    assert.equal(JSON.stringify(embedded).includes('studentAnswer'), false)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('uploaded answers and grading modes cannot enter course data', () => {
  assert.throws(() => compileFractions({ ...fractionPlan, mode: 'grade' }), /只支持 mode: teach/)
  assert.throws(() => compileFractions({ ...fractionPlan, studentAnswer: '7\/8' }), /不接收学生作答/)
  assert.throws(() => compile({ ...wordPlan, questions: [{ ...wordPlan.questions[0], studentAnswer: '12' }] }), /不接收 studentAnswer/)
})

test('CLI exports a standalone course with embedded license and no student response', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tujie-release-'))
  try {
    const output = join(folder, 'lesson.html')
    const result = spawnSync(process.execPath, [join(root, 'scripts/lesson.mjs'), '--input', join(root, 'examples/fraction-course-plan.json'), '--out', output], { encoding: 'utf8' })
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.equal(JSON.parse(result.stdout).ready, 1)
    const html = await readFile(output, 'utf8')
    const data = JSON.parse(html.match(/id="lesson-data">([^<]*)<\/script>/)[1])
    assert.equal(data.readonly, true)
    assert.equal(data.questions.length, 1)
    assert.equal(JSON.stringify(data).includes('studentAnswer'), false)
    assert.match(html, /connect-src 'none'/)
    assert.match(html, /Copyright \(c\) 2026 Tujie Math contributors/)
    assert.equal((await stat(output)).mode & 0o777, 0o600)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('uncertain problems stay in the review report and cause exit code 2', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'tujie-review-'))
  try {
    const input = join(folder, 'plan.json')
    const plan = structuredClone(fractionPlan)
    plan.questions.push({ page: 2, number: 2, uncertain: true, review: '分母看不清' })
    await writeFile(input, JSON.stringify(plan))
    const result = spawnSync(process.execPath, [join(root, 'scripts/lesson.mjs'), '--input', input, '--check'], { encoding: 'utf8' })
    assert.equal(result.status, 2)
    const report = JSON.parse(result.stdout)
    assert.equal(report.ready, 1)
    assert.equal(report.counts.review, 1)
    assert.match(report.items[1].reason, /分母看不清/)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
