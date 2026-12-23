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

test('custom lessons support four verified steps and exact finite decimals', () => {
  const question = {
    page: 1, number: 1, kind: 'plan', topic: '分配后再调整',
    text: '甲桶有3.125升水，乙桶有2.875升水，合并后平分成4份；每份用去0.125升，再添0.25升。现在每份有多少升？',
    unit: '升', heading: ['每份现在有', '多少升', '？'],
    given: { 甲桶: 3.125, 乙桶: 2.875, 份数: 4, 用量: 0.125, 添量: 0.25 },
    calc: [
      ['总量', '甲桶', '+', '乙桶', '把两桶水合并。', '升'],
      ['每份', '总量', '/', '份数', '把总量平均分配。', '升'],
      ['用后', '每份', '-', '用量', '扣除每份用掉的水。', '升'],
      ['剩余', '用后', '+', '添量', '再加上补充的水。', '升'],
    ],
    answer: 1.625, rule: '先合并、再平分，最后依次减去用量并加上补充量。',
    scenes: [
      ['bars', { 甲桶: '甲桶', 乙桶: '乙桶' }, '两桶水', '先看原来各有多少水。'],
      ['parts', { 总量: '总量' }, '合并', '先求两桶的总量。', '总量'],
      ['bars', { 总量: '总量', 份数: '份数' }, '平分', '把水平均分成四份。', '每份'],
      ['bars', { 每份: '每份', 用量: '用量' }, '用去一些', '从每份中扣除用掉的水。', '用后'],
      ['bars', { 用后: '用后', 添量: '添量', 剩余: '剩余' }, '补充水', '再加上补充的水。', '剩余'],
      ['bars', { 剩余: '剩余' }, '检查顺序', '合并、平分、扣除、补充。', '$rule'],
    ],
    quiz: {
      text: '甲桶有2.125升水，乙桶有1.875升水，合并后平分成4份；每份用去0.125升，再添0.25升。现在每份有多少升？',
      given: { 甲桶: 2.125, 乙桶: 1.875, 份数: 4, 用量: 0.125, 添量: 0.25 },
      answer: 1.125, options: [0.875, 1.125, 1.625], hint: '按合并、平分、扣除、补充的顺序计算。',
    },
  }
  const result = compile({ mode: 'teach', questions: [question] })
  assert.equal(result.report.ready, 1)
  assert.equal(result.data.questions[0].lesson.summary.length, 4)
  assert.ok(result.data.questions[0].lesson.steps.slice(1, 5).every(step => step.math))

  const precise = structuredClone(question)
  precise.given.份数 = precise.quiz.given.份数 = 64
  precise.given.用量 = precise.quiz.given.用量 = 0.000001
  precise.given.添量 = precise.quiz.given.添量 = 0.000002
  precise.answer = 0.093751
  precise.quiz.answer = 0.062501
  precise.quiz.options = [0.062499, 0.062501, 0.093751]
  assert.equal(compile({ mode: 'teach', questions: [precise] }).report.ready, 1)

  const repeating = structuredClone(precise)
  repeating.given.甲桶 = 4.125
  repeating.given.份数 = 3
  assert.match(compile({ mode: 'teach', questions: [repeating] }).report.items[0].reason,
    /无法用六位小数精确表示/)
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
      [join(root, 'scripts/lesson.mjs'), '--input', join(root, 'examples/eight-fraction-worksheet-plan.json'), '--out', output, '--local-only'],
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
    const result = spawnSync(process.execPath, [join(root, 'scripts/lesson.mjs'), '--input', join(root, 'examples/fraction-course-plan.json'), '--out', output, '--local-only'], { encoding: 'utf8' })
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
