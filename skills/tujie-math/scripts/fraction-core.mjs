// Exact arithmetic for elementary-school fraction expressions. A slash inside
// a number is a fraction bar, not a division operator of equal precedence to ×.
// No evaluation of arbitrary math markup or of text supplied as a final answer.
import { gcd, format, simplify, normalize, literal } from './fraction-values.mjs'
export { equalFraction, parseFractionValue } from './fraction-values.mjs'

const abs = (n) => (n < 0n ? -n : n)
const signs = { '+': '＋', '-': '－', '*': '×', '/': '÷' }
const names = { '+': '加法', '-': '减法', '*': '乘法', '/': '除法' }

// Find two products whose coefficients add to one after rewriting each
// division as multiplication by the reciprocal. Cross-multiply exactly.
export function factorization(expression) {
  const parts = expression.match(/^(\d+\/\d+)([×÷])(\d+\/\d+)＋(\d+\/\d+)([×÷])(\d+\/\d+)$/)
  if (!parts) return
  const inverse = [false, parts[2] === '÷', false, parts[5] === '÷']
  const factors = [parts[1], parts[3], parts[4], parts[6]].map((v, i) => {
    const value = literal(v)
    if (!value?.n) return
    return inverse[i] ? simplify(value.d, value.n) : value
  })
  if (!factors.every(Boolean)) return
  for (const i of [1, 0]) {
    for (const j of [3, 2]) {
      const common = factors[i], other = factors[j]
      if (common.n * other.d !== other.n * common.d || common.n === common.d) continue
      const left = factors[1 - i], right = factors[5 - j]
      if (left.n * right.d + right.n * left.d !== left.d * right.d) continue
      const factor = simplify(common.n, common.d).text
      return {
        inverse,
        positions: [i, j],
        factor,
        improper: common.n > common.d,
        equation: '(' + left.text + '＋' + right.text + ')×' + factor + '＝1×' + factor + '＝' + factor,
      }
    }
  }
}

function tokenize(text) {
  if (typeof text !== 'string' || text.length > 400) return
  const norm = normalize(text, true)
  if (!norm) return
  const s = norm.replace(/(?:=(?:[?□▢⬜_]+|\(\)|\[\])?|\?)?[。]?$/, '')
  const tokens = [],
    stack = []
  let operand = true,
    count = 0
  for (let i = 0; i < s.length; ) {
    const c = s[i]
    if (operand && (c === '(' || c === '[')) {
      if (stack.length >= 12) return
      stack.push(c === '(' ? ')' : ']')
      tokens.push('(')
      i++
    } else if (!operand && (c === ')' || c === ']')) {
      if (stack.pop() !== c) return
      tokens.push(')')
      i++
    } else if (operand) {
      if (c === '-' && i && tokens.at(-1) !== '(') return
      const word = s.slice(i).match(/^-?(?:\d+又)?\d+(?:\/\d+)?/)?.[0]
      if (!word) return
      const value = literal(word)
      if (!value) return
      tokens.push(value)
      i += word.length
      operand = false
    } else {
      // A slash *between* grouped values explicitly denotes division.
      // Reject 1/2/3/4 because the source no longer fixes the grouping.
      if (c === '/' && s[i + 1] !== '(' && s[i + 1] !== '[') {
        if (![')', ']'].includes(s[i - 1]) || /^\d+\//.test(s.slice(i + 1))) return
      }
      if (!'+-×÷/'.includes(c) || ++count > 12) return
      tokens.push(c === '×' ? '*' : c === '÷' ? '/' : c)
      operand = true
      i++
    }
  }
  if (operand || stack.length || !count || !tokens.some((t) => t.kind === 'F' || t.kind === 'M')) return
  return tokens
}

function unwrap(tokens) {
  for (let i = 1; i < tokens.length - 1; i++) {
    while (tokens[i - 1] === '(' && typeof tokens[i] === 'object' && tokens[i + 1] === ')') {
      tokens.splice(i - 1, 3, tokens[i])
      i--
    }
  }
}

const parens = (s) => (s.startsWith('-') ? '(' + s + ')' : s)
const show = (tokens) =>
  tokens
    .map((t, i) =>
      typeof t === 'string' ? signs[t] || t : i > 0 && tokens[i - 1] !== '(' ? parens(t.text) : t.text,
    )
    .join('')

// Choose the innermost brackets first, then × and ÷, then ＋ and －.
// Ties stay in their original order, including identical repeated subtrees.
function next(tokens) {
  let level = 0,
    best = -1,
    at
  for (const [i, t] of tokens.entries()) {
    if (t === '(') level++
    else if (t === ')') level--
    else if (typeof t === 'string') {
      const rank = level * 2 + Number(t === '*' || t === '/')
      if (rank > best) {
        best = rank
        at = i
      }
    }
  }
  return at
}

function step(left, op, right, skills) {
  const { n: a, d: b } = left,
    { n: c, d } = right
  if (op === '/' && c === 0n) return
  const symbol = signs[op]
  const fraction = b !== 1n || d !== 1n || left.kind === 'F' || right.kind === 'F'
  if (fraction) skills.add('分数' + names[op])
  const chain = [left.text + symbol + parens(right.text)]
  const lines = []
  if (left.kind === 'M' || right.kind === 'M') {
    skills.add('带分数化假分数')
    lines.push('先把带分数化成假分数。')
    chain.push(format(a, b) + symbol + parens(format(c, d)))
  }
  let n, den
  if (op === '+' || op === '-') {
    den = (b / gcd(b, d)) * d
    const x = a * (den / b),
      y = c * (den / d)
    n = op === '+' ? x + y : x - y
    if (b !== d) {
      skills.add('通分')
      chain.push(format(x, den) + symbol + parens(format(y, den)))
      const keep = b === den ? '左边的分数不动，只改写右边的数。'
        : d === den ? '右边的分数不动，只改写左边的数。' : ''
      lines.push('先通分，公分母是' + den + '。' + keep + '再把分子相' + (op === '+' ? '加' : '减') + '。')
    } else if (fraction) {
      skills.add('同分母加减法')
      lines.push('每份一样大，分母不变，分子相' + (op === '+' ? '加' : '减') + '。')
    } else lines.push('算出这一步的' + (op === '+' ? '和' : '差') + '。')
  } else {
    if (op === '/') {
      n = a * d * (c < 0n ? -1n : 1n)
      den = b * abs(c)
      if (fraction) {
        skills.add('乘倒数')
        const inverse = format(c < 0n ? -d : d, abs(c))
        chain.push(format(a, b) + '×' + parens(inverse))
        lines.push('被除数不变，除以' + format(c, d) + '，改成乘它的倒数' + inverse + '。')
      } else lines.push('用被除数作分子，除数作分母。')
    } else {
      n = a * c
      den = b * d
      lines.push(fraction ? '分子相乘，分母相乘。' : '先算这两个数的积。')
    }
  }
  const result = simplify(n, den)
  if (!result) return
  if (result.d !== den && fraction) {
    skills.add('约分')
    chain.push(format(n, den))
    lines.push('分子和分母同时除以' + den / result.d + '，约成最简。')
  }
  if (chain.at(-1) !== result.text) chain.push(result.text)
  return { result, equation: chain.join('＝'), explanation: lines.join('') }
}

export function fractionMath(text) {
  const tokens = tokenize(text)
  if (!tokens) return
  unwrap(tokens)
  const expression = show(tokens)
  const signature = tokens.map((t) => t.kind || t).join('')
  const skills = new Set(),
    steps = []
  if (tokens.length > 3) skills.add('运算顺序')
  if (tokens.includes('(')) skills.add('括号优先')
  if (tokens.some((t) => t.n < 0n)) skills.add('负数运算')
  while (tokens.length > 1) {
    const i = next(tokens)
    const op = tokens[i],
      before = show(tokens)
    const part = step(tokens[i - 1], op, tokens[i + 1], skills)
    if (!part) return
    if (part.result.n < 0n) skills.add('负数运算')
    tokens.splice(i - 1, 3, part.result)
    unwrap(tokens)
    steps.push({ before, after: show(tokens), equation: part.equation, explanation: part.explanation, op })
  }
  const answer = tokens[0].text
  const quick = factorization(expression)
  if (quick && quick.factor === answer) {
    skills.add('乘法分配律')
    skills.add('凑整')
    return { expression, answer, signature, skills: [...skills], steps, shortcut: quick.equation }
  }
  return { expression, answer, signature, skills: [...skills], steps }
}
