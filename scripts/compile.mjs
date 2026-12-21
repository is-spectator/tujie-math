// The public lesson format is data only. No evaluated expressions or HTML.
import { expand } from './themes.mjs'

function requireThat(ok, message) {
  if (!ok) throw Error(message)
}
function object(value, what) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), what + ' 应为对象')
  return value
}
function array(value, min, max, what) {
  requireThat(Array.isArray(value) && value.length >= min && value.length <= max,
    what + ' 数组需要 ' + (min === max ? min : min + '–' + max) + ' 项')
  return value
}
function words(value, what, limit = 40, empty = false) {
  requireThat(typeof value === 'string' && (empty || value.trim()) && value.trim().length <= limit &&
    !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(value), what + ' 请用不超过 ' + limit + ' 字的单行文字')
  requireThat(!/(?:姓名|学校|学号|班级)[：:]|(?:学生|考生|我的|本人|手写)(?:作答|答案|填写|解答)[：:]|(?:批注|得分|分数)[：:]|1[3-9]\d{9}|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]+/i.test(value),
    what + ' 含身份标记、联系方式、作答或链接，请脱敏')
  return value.trim()
}
function number(value, what) {
  requireThat(Number.isFinite(value) && value >= 0 && value <= 100000000 && Number(value.toFixed(6)) === value,
    what + ' 需为 0 到 1 亿之间的数字，最多六位小数')
  return value
}
const symbols = { '+': '＋', '-': '−', '*': '×', '/': '÷' }
function evaluate(a, op, b) {
  // Work in millionths so finite elementary-school decimals stay exact.
  // Never round a division or silently accept a repeating decimal.
  const scale = 1000000n
  const left = BigInt(Math.round(a * Number(scale))), right = BigInt(Math.round(b * Number(scale)))
  let n, d = 1n
  switch (op) {
    case '+': n = left + right; break
    case '-': n = left - right; break
    case '*': n = left * right; d = scale; break
    case '/': n = left * scale; d = right; break
    default: throw Error('运算符只支持 + - * /')
  }
  requireThat(d !== 0n && n % d === 0n, '除数为零，或计算结果无法用六位小数精确表示')
  return number(Number(n / d) / Number(scale), '运算结果')
}
function quantity(input, env) {
  if (typeof input === 'number') return number(input, '数量')
  requireThat(env.has(input), '引用了未定义的数量，请检查 given、calc 和 scenes')
  return env.get(input)
}
function solve(given, calc, expected, unit, tag) {
  const env = new Map(), equations = new Map(), summary = []
  const entries = array(Object.entries(object(given, tag + '.given')), 1, 8, tag + '.given')
  for (const [key, value] of entries) {
    const name = words(key, '已知量名称', 10)
    requireThat(key === name && !env.has(name), '请检查已知量名称或空格')
    env.set(name, number(value, name))
  }
  const used = new Set()
  for (const row of array(calc, 1, 4, 'calc')) {
    const [key, a, op, b, reason, suffix] = array(row, 6, 6, 'calc 每步')
    const name = words(key, '结果名', 10)
    requireThat(!env.has(name) && name !== '$rule', '结果名不能与先前的量重复')
    const left = quantity(a, env), right = quantity(b, env)
    const result = evaluate(left, op, right)
    const label = words(suffix, '这一步的单位', 8, true)
    const formula = left + ' ' + symbols[op] + ' ' + right + ' ＝ ' + result + (label ? '（' + label + '）' : '')
    used.add(a)
    used.add(b)
    env.set(name, result)
    equations.set(name, formula)
    summary.push([name, words(reason, '运算理由', 48), formula])
  }
  const last = calc.at(-1)[0]
  for (const key of env.keys()) {
    requireThat(key === last || used.has(key), tag + ' 存在未用于后续计算的量，请核对列式')
  }
  requireThat(calc.at(-1)[5] === unit, '最后一步的单位与所求单位不同')
  requireThat(env.get(last) === number(expected, tag + '.answer'), tag + ' 的计算结果和独立答案不符，请核对题意和列式')
  return { env, equations, summary, last }
}
function options(spec, target, unit, name) {
  const raw = array(spec.options, 3, 3, name + '.options').map(n => number(n, '选项'))
  requireThat(new Set(raw).size === 3 && raw.includes(target), name + ' 需要三个不同的选项，且含唯一正确答案')
  return { options: raw.map(v => String(v) + unit), correct: raw.indexOf(target), hint: words(spec.hint, name + '.hint', 46) }
}
function lessonFor(plan, custom) {
  const { calc, given, answer } = plan
  const unit = words(plan.unit, 'unit', 8, true)
  const { env, equations, summary, last } = solve(given, calc, answer, unit, '原题')
  const text = words(plan.text, 'text', 155)
  const rule = words(plan.rule, 'rule', 42)
  const heading = array(plan.heading, 3, 3, 'heading').map((v,i) => words(v,'heading',15,i !== 1))
  requireThat(heading.join('').length <= 22, '标题请缩短至 22 字以内')
  const frames = [], steps = []
  for (const scene of array(plan.scenes, 6, 6, 'scenes')) {
    const [kind, rows, caption, line, ref, speech] = array(scene, 4, 6, '每一镜')
    requireThat(['bars','parts','dots'].includes(kind), '图形请用 bars、parts 或 dots')
    const labels = [], values = []
    for (const [k, v] of array(Object.entries(object(rows,'图形数据')),1,3,'每镜所画数量')) {
      labels.push(words(k,'图中标签',8))
      values.push(quantity(v, env))
    }
    if (kind === 'dots') requireThat(values.every(Number.isInteger), '点图需要整数')
    if (custom) requireThat(!Object.values(rows).includes(last) || steps.length >= 3, '前几镜请先建立关系，勿直接展示结果')
    const math = ref === '$rule' ? rule : ref == null ? '' : equations.get(ref)
    requireThat(math !== undefined, '画面引用了不存在的算式')
    frames.push({ kind, labels, values, caption: words(caption, '图注', 32) })
    const subtitle = words(line, '字幕', 43)
    steps.push({ subtitle, voice: words(speech ?? subtitle, '旁白', 65), math })
  }
  requireThat(steps[4].math === equations.get(last), '第五镜应引用最后一步的结果名')
  requireThat([...equations.values()].every(eq => steps.some(step => step.math === eq)), '每条算式都应出现在讲解中')
  const lesson = { heading, lines: [text], steps, frames, rule, summary }
  if (plan.pause) {
    const p = object(plan.pause, 'pause')
    requireThat([6,12,18,24].includes(p.at) && env.has(p.target), '提问需指定时刻 6/12/18/24 及可核对的 target')
    requireThat(!equations.has(p.target) || !steps.slice(0,p.at/6).some(s => s.math === equations.get(p.target)),
      '提问要早于对应算式揭晓')
    lesson.pause = {
      at: p.at, question: words(p.question,'pause.question',38),
      ...options(p,env.get(p.target),words(p.unit,'pause.unit',8,true),'pause'),
      why: words(p.why,'pause.why',60),
    }
  }
  const q = object(plan.quiz, 'quiz')
  const changed = object(q.given,'quiz.given')
  requireThat(Object.keys(changed).length === Object.keys(given).length &&
    Object.keys(given).every(k => Object.hasOwn(changed,k)) && Object.keys(given).some(k => given[k] !== changed[k]),
    '变式请保留已知量名称并换一组数')
  const variant = solve(changed, calc, q.answer, unit, '变式')
  const prompt = words(q.text,'quiz.text',120)
  requireThat(prompt !== text, '变式请修改题干')
  lesson.quiz = {
    prompt, ...options(q,q.answer,unit,'quiz'),
    why: [...variant.equations.values()].join('，'),
  }
  return { text, unit, lesson, answer, topic: words(plan.topic,'topic',16) }
}

function checkStem(stem, values) {
  const numbers = (stem.normalize('NFKC').match(/\d+(?:\.\d+)?/g) || []).map(Number)
  for (const value of values) {
    const i = numbers.indexOf(value)
    requireThat(i !== -1, '题干数字和 values 不一致，请核对原题并用阿拉伯数字记录数量')
    numbers.splice(i, 1)
  }
  requireThat(!numbers.length, '题干还有未使用的数字，请检查是否混入题号、作答或额外条件')
}
export function compile(doc) {
  const qs = array(object(doc,'课程').questions,1,300,'questions')
  requireThat(doc.mode == null || doc.mode === 'teach', '公开版只支持 mode: teach，不批改上传的试卷')
  requireThat(!qs.some(q => q && Object.hasOwn(q,'studentAnswer')),
    '公开版不接收 studentAnswer；请先只提取题干，不录入学生作答')
  const name = words(doc.title ?? '图解数学', 'title', 25)
  const questions = [], items = [], used = new Set()
  const counts = { review:0, teach:0 }
  for (const [index, row] of qs.entries()) {
    const page = row?.page ?? 1, no = String(row?.number ?? (index + 1))
    const item = { index:index+1, page, number:no }
    try {
      object(row,'题目')
      requireThat(Number.isSafeInteger(page) && page >= 1 && page <= 9999 && /^\d{1,6}$/.test(no), '页码、题号应为正整数')
      const key = page + '/' + no
      requireThat(!used.has(key),'同页题号重复，请核对')
      used.add(key)
      requireThat(!row.uncertain && !row.review, row.review ? words(row.review,'review',85) : '题干不清，请核对')
      const custom = row.kind === 'plan'
      const plan = custom ? row : expand(row)
      if (!custom && row.text !== undefined) checkStem(words(row.text,'题干',155), row.values)
      if (!custom && row.answer !== undefined) requireThat(row.answer === plan.answer,'独立答案与复算结果不一致')
      const { lesson, text, unit, answer, topic } = lessonFor(plan, custom)
      Object.assign(item, { status:'teach', topic, answer, unit, variantAnswer:plan.quiz.answer })
      const travel = !custom && plan.travel
      const q = {
        id: 'p' + (page - 1) + 'q' + index, page: page - 1, number: no,
        type: travel ? travel.type : 'generated', params: travel ? travel.params : {},
        title: topic, text, unit, aiAssisted: true, lesson, practice:{value:answer,unit},
      }
      if (!custom && plan.family) q.family = plan.family
      questions.push(q)
    } catch (error) {
      item.status = 'review'
      item.reason = error.message
    }
    counts[item.status]++
    items.push(item)
  }
  const pages = Array.from({ length:Math.max(0,...questions.map(q=>q.page+1)) }, () => ({}))
  const report = { mode: 'teach', total:qs.length, ready:questions.length,
    topics:[...new Set(questions.map(q=>q.title))], counts, items }
  return { report, data:{ name, readonly:true, pages, questions } }
}
