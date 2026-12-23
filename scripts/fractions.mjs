// Exact, data-only compilation for fraction arithmetic lessons. Uploaded
// handwriting is never an input to this module or a field in its output.
import { fractionMath } from './fraction-core.mjs'
import { fractionShape } from './fraction-values.mjs'

const MAX_INPUT_CHARS = 220
const MAX_TOKENS = 64
const MAX_OPERATIONS = 12
const MAX_COMPONENT = 999_999n
const MAX_RESULT_COMPONENT = 1_000_000_000_000_000_000n
const VISUAL_KINDS = new Set([
  'common-denominator', 'operation-order', 'simplify',
  'mixed', 'nested', 'reciprocal',
])
const OP_SYMBOL = { '+': '＋', '-': '−', '×': '×', '÷': '÷' }
const OP_KIND = { '+': 'add', '-': 'subtract', '×': 'multiply', '÷': 'divide' }

function need(condition, message) {
  if (!condition) throw Error(message)
}

function object(value, name) {
  need(value !== null && typeof value === 'object' && !Array.isArray(value), `${name} 应为对象`)
  return value
}

function text(value, name, max = 80) {
  need(typeof value === 'string' && value.trim() && value.trim().length <= max &&
    !/[<>\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/u.test(value),
  `${name} 应为不超过 ${max} 字的单行文字`)
  need(!/(?:姓名|学校|学号|班级)[：:]|(?:学生|考生|我的|本人|手写)(?:作答|答案|填写|解答)[：:]|(?:批注|得分|成绩)[：:]|1[3-9]\d{9}|https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]+/i.test(value),
    `${name} 含身份、作答或联系方式，请先脱敏`)
  return value.trim()
}

function absolute(n) { return n < 0n ? -n : n }

function gcd(a, b) {
  a = absolute(a)
  b = absolute(b)
  while (b !== 0n) [a, b] = [b, a % b]
  return a || 1n
}

function rational(n, d = 1n) {
  need(d !== 0n, '除数或分母不能为零')
  if (d < 0n) { n = -n; d = -d }
  const divisor = gcd(n, d)
  n /= divisor
  d /= divisor
  need(absolute(n) <= MAX_RESULT_COMPONENT && d <= MAX_RESULT_COMPONENT,
    '计算结果过大，请缩小题目范围')
  return { n, d }
}

function shown(value) {
  return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`
}

function rawFraction(n, d) {
  return d === 1n ? String(n) : `${n}/${d}`
}

function component(raw, name) {
  need(/^\d{1,6}$/.test(raw), `${name} 需为不超过六位的非负整数`)
  const value = BigInt(raw)
  need(value <= MAX_COMPONENT, `${name} 不能超过 ${MAX_COMPONENT}`)
  return value
}

function literal(raw) {
  const mixed = /^(\d+)(?:[ \t]+|又)(\d+)\/(\d+)$/.exec(raw)
  if (mixed) {
    const whole = component(mixed[1], '带分数整数部分')
    const n = component(mixed[2], '带分数分子')
    const d = component(mixed[3], '带分数分母')
    need(whole > 0n && n > 0n && n < d, '带分数需为整数部分加真分数')
    const value = rational(whole * d + n, d)
    const expanded = rawFraction(whole * d + n, d)
    return { value, mixed: true,
      conversion: `${whole} ${n}/${d} = ${expanded}${expanded === shown(value) ? '' : ` = ${shown(value)}`}` }
  }
  const fraction = /^(\d+)\/(\d+)$/.exec(raw)
  if (fraction) {
    return { value: rational(component(fraction[1], '分子'), component(fraction[2], '分母')), mixed: false }
  }
  return { value: rational(component(raw, '整数')), mixed: false }
}

function tokensFor(source) {
  const original = text(source, '算式', MAX_INPUT_CHARS)
  need(/^[\d\s+\-−×÷*\/()[\]（）［］又]+$/u.test(original),
    '算式只支持整数、a/b、带分数和 + - × ÷ 及圆/方括号；不要包含等号或作答')
  const expression = original
    .replaceAll('（', '(').replaceAll('）', ')')
    .replaceAll('［', '[').replaceAll('］', ']')
    .replaceAll('−', '-').replaceAll('*', '×')
  const tokens = []
  for (let i = 0; i < expression.length;) {
    const rest = expression.slice(i)
    if (/^\s/u.test(rest)) { i += rest.match(/^\s/u)[0].length; continue }
    if (/^\d/.test(rest)) {
      const match = /^(\d{1,6})(?:(?:[ \t]+|又)(\d{1,6})\/(\d{1,6})|\/(\d{1,6}))?(?!\d)/.exec(rest)
      need(match, '数字过长或分数写法不完整')
      const raw = match[2] ? match[0] :
        match[4] ? `${match[1]}/${match[4]}` : match[1]
      tokens.push({ type: 'number', raw, ...literal(raw) })
      i += match[0].length
    } else {
      const symbol = expression[i]
      need('+-×÷()[]'.includes(symbol), '算式中有不支持的符号；分数用 a/b，除法用 ÷')
      tokens.push({ type: symbol })
      i++
    }
    need(tokens.length <= MAX_TOKENS, `算式不能超过 ${MAX_TOKENS} 个记号`)
  }
  return { expression, tokens }
}

function parse(source) {
  const { expression, tokens } = tokensFor(source)
  let position = 0
  let operations = 0
  let binaryOperations = 0
  let depth = 0
  const peek = () => tokens[position]?.type
  const take = () => tokens[position++]

  function primary() {
    const token = take()
    need(token, '算式意外结束')
    if (token.type === 'number') return { type: 'number', ...token }
    if (token.type === '(' || token.type === '[') {
      depth++
      need(depth <= 12, '括号嵌套过深')
      const node = sum()
      const closing = token.type === '(' ? ')' : ']'
      need(peek() === closing, '括号没有正确闭合')
      take()
      depth--
      return node
    }
    throw Error('缺少数字或括号内算式')
  }

  function unary() {
    if (peek() === '+' || peek() === '-') {
      const op = take().type
      operations++
      need(operations <= MAX_OPERATIONS, '运算步骤过多，请分成多节课')
      return { type: 'unary', op, child: unary() }
    }
    return primary()
  }

  function product() {
    let node = unary()
    while (peek() === '×' || peek() === '÷') {
      const op = take().type
      operations++
      binaryOperations++
      need(operations <= MAX_OPERATIONS, '运算步骤过多，请分成多节课')
      node = { type: 'binary', op, left: node, right: unary() }
    }
    return node
  }

  function sum() {
    let node = product()
    while (peek() === '+' || peek() === '-') {
      const op = take().type
      operations++
      binaryOperations++
      need(operations <= MAX_OPERATIONS, '运算步骤过多，请分成多节课')
      node = { type: 'binary', op, left: node, right: product() }
    }
    return node
  }

  const tree = sum()
  need(position === tokens.length, '算式末尾有多余记号或缺少运算符')
  need(binaryOperations >= 1, '请提供包含至少一步加减乘除的完整算式')
  return { expression, tree }
}

function shape(node) {
  if (node.type === 'number') return '#'
  if (node.type === 'unary') return `(${node.op}${shape(node.child)})`
  return `(${shape(node.left)}${node.op}${shape(node.right)})`
}

function leaves(node, result = []) {
  if (node.type === 'number') result.push(shown(node.value))
  else if (node.type === 'unary') leaves(node.child, result)
  else { leaves(node.left, result); leaves(node.right, result) }
  return result
}

function whole(root) {
  function render(node, outermost = false) {
    if (node.display !== undefined) return node.display
    if (node.type === 'number') return node.raw
    if (node.type === 'unary') return `${OP_SYMBOL[node.op]}${render(node.child)}`
    const expression = `${render(node.left)} ${OP_SYMBOL[node.op]} ${render(node.right)}`
    return outermost ? expression : `(${expression})`
  }
  return render(root, true)
}

function convertMixed(root, steps) {
  function visit(node) {
    if (node.type === 'number') {
      if (node.mixed) {
        node.display = shown(node.value)
        steps.push({ kind: 'convert', formula: node.conversion,
          reason: '先把带分数化成假分数，后续按分数计算。',
          result: shown(node.value), whole: whole(root) })
      }
    } else if (node.type === 'unary') {
      visit(node.child)
    } else {
      visit(node.left)
      visit(node.right)
    }
  }
  visit(root)
}

function evaluate(node, steps, root = node) {
  if (node.type === 'number') return node.value
  if (node.type === 'unary') {
    const value = evaluate(node.child, steps, root)
    if (node.op === '+') {
      node.display = shown(value)
      return value
    }
    const result = rational(-value.n, value.d)
    node.display = shown(result)
    steps.push({ kind: 'negate', formula: `−(${shown(value)}) = ${shown(result)}`,
      reason: '负号改变这个数的符号。', result: shown(result), whole: whole(root) })
    return result
  }
  const left = evaluate(node.left, steps, root)
  const right = evaluate(node.right, steps, root)
  const symbol = OP_SYMBOL[node.op]
  let result, formula, reason
  if (node.op === '+' || node.op === '-') {
    const denominator = left.d / gcd(left.d, right.d) * right.d
    const a = left.n * (denominator / left.d)
    const b = right.n * (denominator / right.d)
    result = rational(node.op === '+' ? a + b : a - b, denominator)
    const action = node.op === '+' ? '相加' : '相减'
    if (left.d === right.d) {
      formula = `${shown(left)} ${symbol} ${shown(right)} = ${shown(result)}`
      reason = `同分母${action}，分母不变，分子${action}并约分。`
    } else {
      formula = `${shown(left)} ${symbol} ${shown(right)} = ${rawFraction(a, denominator)} ${symbol} ${rawFraction(b, denominator)} = ${shown(result)}`
      reason = `先通分到 ${denominator}，再将分子${action}并约分。`
    }
  } else if (node.op === '×') {
    result = rational(left.n * right.n, left.d * right.d)
    const raw = rawFraction(left.n * right.n, left.d * right.d)
    formula = `${shown(left)} × ${shown(right)} = ${raw}${raw === shown(result) ? '' : ` = ${shown(result)}`}`
    reason = '分子乘分子，分母乘分母，最后约分。'
  } else {
    need(right.n !== 0n, '除数不能为零')
    const reciprocal = rational(right.d, right.n)
    result = rational(left.n * right.d, left.d * right.n)
    formula = `${shown(left)} ÷ ${shown(right)} = ${shown(left)} × ${shown(reciprocal)} = ${shown(result)}`
    reason = '除以非零数，改为乘它的倒数，再约分。'
  }
  node.display = shown(result)
  steps.push({ kind: OP_KIND[node.op], formula, reason,
    left: shown(left), right: shown(right), op: node.op,
    result: shown(result), whole: whole(root) })
  return result
}

// Match the original 图解数学 curriculum boundary: number substitutions may
// change, but operand kinds, operation order and required skills may not.
function profile(math) {
  const ops = math.steps.map(step => step.op)
  const add = ops.some(op => '+-'.includes(op))
  const mul = ops.some(op => '*/'.includes(op))
  const different = math.skills.some(skill => /通分|异分母/.test(skill))
  const names = { '+': '加', '-': '减', '*': '乘', '/': '除' }
  const name = (math.expression.includes('(') ? '含括号的' : '') +
    (add && mul
      ? ops.length === 2 ? '分数' + ops.map(op => names[op]).join('') + '混合运算' : '分数四则混合运算'
      : add
        ? (different ? '异分母' : '同分母') + '分数' +
          (ops.every(op => op === '+') ? '加法' : ops.every(op => op === '-') ? '减法' : '加减混合运算')
        : ops.every(op => op === '*') ? '分数乘法'
          : ops.every(op => op === '/') ? '分数除法' : '分数乘除混合运算')
  return { grade: mul ? 6 : 5, level: ops.length, name,
    shape: fractionShape(math.expression), skills: math.skills }
}

function compatible(target, candidate) {
  const p = profile(target), other = profile(candidate)
  return p.grade === other.grade && p.name === other.name &&
    p.level === other.level && p.shape === other.shape &&
    p.skills.includes('乘法分配律') === other.skills.includes('乘法分配律') &&
    p.skills.every(skill => other.skills.includes(skill))
}

const say = phrase => phrase.replace(/[-−－](\d+)(?=\/|[。，]|$)/g, (match, n, index, text) =>
  index && /[\d)]/.test(text[index-1]) ? '减' + n : '负' + n)
  .replace(/(\d+)\/(\d+)/g, '$2分之$1')
  .replaceAll('(', '，括号里，').replaceAll(')', '，括号结束，')
const finish = phrase => /[。！？]$/.test(phrase) ? phrase : phrase + '。'

// Six synchronized scenes, with the middle three showing the verified
// operations. These are the fields consumed by the original FractionMotion.
function scenes(math, lines, objective) {
  const n = math.steps.length
  const order = math.skills.includes('括号优先')
    ? '先看括号里，先乘除，后加减。同一级运算从左到右。'
    : n > 1 ? '先乘除，后加减。同一级运算从左到右。'
      : '先找准分子、分母和运算符号。'
  const stages = [objective, order], equations = ['', ''], results = ['', '']
  for (let j = 0; j < 3; j++) {
    const first = n <= 3 ? j : Math.ceil((j * n) / 3)
    const end = n <= 3 ? j + 1 : Math.ceil(((j + 1) * n) / 3)
    const group = math.steps.slice(first, end)
    const eq = group.map(step => step.equation).join('；')
    const note = group.length
      ? group.map((step, i) => finish(lines?.[first + i] || step.explanation)).join('')
      : j === 1 ? '把这一步的结果放回原来的位置，看它表示多少。'
        : '再检查分子和分母，有公因数就同时约去。'
    const detail = eq.length <= 67 ? eq : group.map(step => step.after).join('，')
    stages.push(note.length <= 95 ? note : '按标出的顺序逐步计算，每次只换掉算完的部分。')
    equations.push(detail.length <= 115 ? detail : group.at(-1).after)
    results.push(group.at(-1)?.equation.split('＝').at(-1))
  }
  stages.push(math.shortcut
    ? '两项有相同因数，可以用乘法分配律提出来。括号里凑成一，结果是' + math.answer + '。'
    : '这道题的结果是' + math.answer + '。')
  equations.push(math.answer)
  return stages.map((subtitle, index) => {
    // Let the animation show the whole equality chain. Speak the reasoning
    // and one intermediate result, leaving the final answer to scene six.
    const result = results[index]
    const spoken = say(subtitle)
    const voice = result && index < Math.min(n + 1, 4) && !spoken.endsWith(say(result) + '。')
      ? spoken.replace(/。$/, '，') + '得到' + say(result) + '。' : spoken
    return { subtitle, math: equations[index], voice }
  })
}

function studentMath(math) {
  return { expression: math.expression, answer: math.answer,
    skills: math.skills, steps: math.steps,
    ...(math.shortcut ? { shortcut: math.shortcut } : {}) }
}

function teachingMath(source, label, anchor, used) {
  parse(source) // Reject answers and unsupported notation before normalizing.
  const math = fractionMath(source)
  need(math && compatible(anchor, math), `${label}需保留原题的运算结构和必要技能`)
  need(!used.has(math.expression), `${label}需使用不同于原题和其他教材的算式`)
  used.add(math.expression)
  return math
}

function plannedModules(raw, questions) {
  const questionCount = questions.length
  need(raw !== undefined, '分数标准课需要 modules：每类题写同结构例题和两道练习')
  need(Array.isArray(raw) && raw.length <= questionCount,
    'modules 数组不能多于题目总数')
  const modules = [], covered = []
  for (const [index, source] of raw.entries()) {
    const module = object(source, `模块 ${index + 1}`)
    need(Object.keys(module).every(field =>
      ['title', 'objective', 'rule', 'summary', 'visualKind', 'questionIndexes',
        'example', 'method', 'pitfall', 'lines', 'exercises'].includes(field)),
    `模块 ${index + 1} 含不支持的字段`)
    const title = text(module.title, `模块 ${index + 1} 标题`, 25)
    const objective = text(module.objective, `模块 ${index + 1} 目标`, 120)
    const rule = text(module.rule, `模块 ${index + 1} 方法`, 120)
    const summary = text(module.summary, `模块 ${index + 1} 小结`, 180)
    const example = text(module.example, `模块 ${index + 1} 同类例题`, MAX_INPUT_CHARS)
    const method = text(module.method, `模块 ${index + 1} 通用解法`, 180)
    const pitfall = text(module.pitfall, `模块 ${index + 1} 易错提醒`, 120)
    need(Array.isArray(module.lines) && module.lines.length >= 1 &&
      module.lines.length <= MAX_OPERATIONS, `模块 ${index + 1} 需逐步编写例题旁白`)
    const lines = module.lines.map((line, i) =>
      text(line, `模块 ${index + 1} 第 ${i + 1} 步旁白`, 95))
    need(Array.isArray(module.exercises) && module.exercises.length === 2,
      `模块 ${index + 1} 必须有两道同结构练习`)
    const exercises = module.exercises.map((rawExercise, i) => {
      const exercise = object(rawExercise, `模块 ${index + 1} 练习 ${i + 1}`)
      need(Object.keys(exercise).every(field => ['expression', 'hint'].includes(field)),
        `模块 ${index + 1} 练习 ${i + 1} 含不支持的字段`)
      return { expression: text(exercise.expression,
        `模块 ${index + 1} 练习 ${i + 1} 算式`, MAX_INPUT_CHARS),
      hint: text(exercise.hint, `模块 ${index + 1} 练习 ${i + 1} 提示`, 120) }
    })
    need(VISUAL_KINDS.has(module.visualKind), `模块 ${index + 1} 图示类型不受支持`)
    need(Array.isArray(module.questionIndexes) && module.questionIndexes.length >= 1 &&
      module.questionIndexes.length <= questionCount,
    `模块 ${index + 1} 需要至少一个题目序号`)
    for (const questionIndex of module.questionIndexes) {
      need(Number.isSafeInteger(questionIndex) && questionIndex >= 1 &&
        questionIndex <= questionCount, '模块题目序号必须在计划题目范围内')
      covered.push(questionIndex)
    }
    modules.push({ title, objective, rule, summary, example, method,
      pitfall, lines, exercises,
      visualKind: module.visualKind, questionIndexes: module.questionIndexes })
  }
  need(covered.every((number, index) => index === 0 || number > covered[index - 1]),
    '模块须按原计划顺序归组，题目不能重复')
  const grouped = new Set(covered)
  for (let index = 0; index < questionCount; index++) {
    if (grouped.has(index + 1)) continue
    const row = questions[index]
    need(row?.uncertain === true ||
      (typeof row?.review === 'string' && !!row.review.trim()),
    `第 ${index + 1} 题未编入模块；只有明确标记 uncertain/review 的题可留待核对`)
  }
  return modules
}

export function compileFractions(doc) {
  object(doc, '课程')
  need(doc.type === 'fraction-course', '课程 type 必须是 fraction-course')
  need(doc.mode === 'teach', '分数课程只支持 mode: teach，不批改上传的试卷')
  need(!Object.hasOwn(doc, 'studentAnswer') && !Object.hasOwn(doc, 'grade'),
    '分数课程不接收学生作答或判题字段')
  need(Object.keys(doc).every(key => ['type', 'mode', 'title', 'questions', 'modules'].includes(key)),
    '课程含不支持的字段，请只保留课程标题与印刷算式')
  const name = text(doc.title ?? '分数混合运算', '课程标题', 25)
  need(Array.isArray(doc.questions) && doc.questions.length >= 1 && doc.questions.length <= 300,
    'questions 数组需要 1–300 题')
  need(!doc.questions.some(row => row && typeof row === 'object' &&
    (Object.hasOwn(row, 'studentAnswer') || Object.hasOwn(row, 'grade'))),
  '分数课程不接收 studentAnswer 或判题字段')
  const modules = plannedModules(doc.modules, doc.questions)
  const questions = [], mathByOutput = [], items = [], used = new Set(), outputIndexByInput = new Map()
  const counts = { review: 0, teach: 0 }
  for (const [index, raw] of doc.questions.entries()) {
    const page = raw?.page ?? 1
    const number = String(raw?.number ?? index + 1)
    const item = { index: index + 1, page, number }
    try {
      const row = object(raw, '题目')
      need(Number.isSafeInteger(page) && page >= 1 && page <= 9999 && /^\d{1,6}$/.test(number),
        '页码与题号应为正整数')
      const key = `${page}/${number}`
      need(!used.has(key), '同页题号重复，请核对')
      used.add(key)
      need(Object.keys(row).every(field =>
        ['page', 'number', 'expression', 'variant', 'shortcut', 'variantShortcut', 'review', 'uncertain'].includes(field)),
      '题目含不支持的字段，请只保留印刷算式')
      need(!row.uncertain && !row.review,
        row.review ? text(row.review, '待核对原因', 85) : '印刷算式不清，请核对')
      const original = parse(row.expression)
      const steps = []
      convertMixed(original.tree, steps)
      const answer = shown(evaluate(original.tree, steps))
      const math = fractionMath(original.expression)
      need(math && math.answer === answer, '原项目分数引擎与独立核算不一致，请核对题目')
      let variantAnswer
      if (row.variant !== undefined) {
        const variant = parse(row.variant)
        need(shape(original.tree) === shape(variant.tree), '变式须保留原题运算和括号结构')
        const originalLeaves = leaves(original.tree)
        const variantLeaves = leaves(variant.tree)
        need(originalLeaves.some((value, i) => value !== variantLeaves[i]), '变式请更换至少一个数值')
        const variantSteps = []
        convertMixed(variant.tree, variantSteps)
        variantAnswer = shown(evaluate(variant.tree, variantSteps))
        need(fractionMath(variant.expression)?.answer === variantAnswer,
          '旧变式与原项目分数引擎核算不一致')
      }
      if (row.shortcut !== undefined) {
        const alternate = parse(row.shortcut)
        const shortcutSteps = []
        convertMixed(alternate.tree, shortcutSteps)
        need(shown(evaluate(alternate.tree, shortcutSteps)) === answer,
          '另一种解法与原题结果不一致，请核对算式')
      }
      if (row.variantShortcut !== undefined) {
        need(variantAnswer !== undefined, '旧变式的简算需要同时提供 variant')
        const alternate = parse(row.variantShortcut)
        const variantShortcutSteps = []
        convertMixed(alternate.tree, variantShortcutSteps)
        need(shown(evaluate(alternate.tree, variantShortcutSteps)) === variantAnswer,
          '变式的另一种解法与变式结果不一致，请核对算式')
      }
      item.status = 'teach'
      item.result = answer
      if (variantAnswer !== undefined) item.variantResult = variantAnswer
      outputIndexByInput.set(index + 1, questions.length)
      // Keep the printed bracket shape in the question label. fractionMath
      // intentionally canonicalizes square brackets for its worked steps.
      questions.push({ id: `p${page - 1}q${index}`, page: page - 1, number,
        text: original.expression })
      mathByOutput.push(math)
    } catch (error) {
      item.status = 'review'
      item.reason = error.message
    }
    counts[item.status]++
    items.push(item)
  }
  const curriculumExpressions = new Set(mathByOutput.map(math => math.expression))
  const outputModules = []
  for (const [index, module] of modules.entries()) {
    const indexes = module.questionIndexes
      .filter(number => outputIndexByInput.has(number))
      .map(number => outputIndexByInput.get(number))
    if (!indexes.length) continue
    const anchor = mathByOutput[indexes[0]]
    for (const questionIndex of indexes.slice(1))
      need(compatible(anchor, mathByOutput[questionIndex]),
        `模块 ${index + 1} 中的原题须属于同一种运算结构和必要技能`)
    const example = teachingMath(module.example, `模块 ${index + 1} 例题`, anchor, curriculumExpressions)
    need(module.lines.length === example.steps.length,
      `模块 ${index + 1} 旁白数须与例题运算步骤数一致`)
    const exerciseMaths = module.exercises.map((exercise, i) =>
      teachingMath(exercise.expression, `模块 ${index + 1} 练习 ${i + 1}`, anchor, curriculumExpressions))
    need(new Set([example.answer, ...exerciseMaths.map(math => math.answer)]).size === 3,
      `模块 ${index + 1} 例题和两练必须有三个不同结果`)
    const course = { title: module.title, skills: example.skills,
      objective: module.objective, method: module.method, pitfall: module.pitfall,
      example: studentMath(example),
      exercises: exerciseMaths.map((math, i) => ({
        expression: math.expression, answer: math.answer,
        hint: module.exercises[i].hint,
      })),
      steps: scenes(example, module.lines, module.objective) }
    for (const questionIndex of indexes) {
      const q = questions[questionIndex], math = mathByOutput[questionIndex]
      const steps = scenes(math, null, module.objective)
      Object.assign(q, {
        type: 'generated', title: module.title,
        method: { category: '分数运算', name: module.title, rule: module.rule },
        lesson: {
          original: true, heading: ['', module.title, ''], lines: [math.expression],
          rule: module.rule, steps,
          summary: steps.slice(2, 5).map((step, i) => [`第${i + 1}步`, step.subtitle, step.math]),
          fraction: studentMath(math), course,
        },
      })
    }
    outputModules.push({ title: module.title, objective: module.objective,
      rule: module.rule, summary: module.summary,
      visualKind: module.visualKind, questionIndexes: indexes })
  }
  const pageCount = doc.questions.reduce((max, row) =>
    Math.max(max, Number.isSafeInteger(row?.page) ? row.page : 1), 1)
  return { report: { type: 'fraction-course', mode: 'teach', total: doc.questions.length,
    ready: questions.length, counts, items },
  data: { type: 'fraction-course', name, readonly: true,
    pages: Array.from({ length: pageCount }, () => ({})),
    modules: outputModules, questions } }
}
