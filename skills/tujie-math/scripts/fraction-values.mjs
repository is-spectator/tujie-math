// Shared numeric input grammar. No course material or keys are sent here.
const limit = 10n ** 15n
const abs = (n) => (n < 0n ? -n : n)
export function gcd(a, b) {
  a = abs(a)
  while (b) [a, b] = [b, a % b]
  return a
}
export function format(n, d) {
  return d === 1n ? String(n) : n + '/' + d
}
export function simplify(n, d) {
  if (!d) return
  if (d < 0n) [n, d] = [-n, -d]
  const factor = gcd(n, d)
  n /= factor
  d /= factor
  if (abs(n) >= limit || d >= limit) return
  return { n, d, text: format(n, d) }
}

// Accept numeric TeX fractions only. Keep token boundaries so that a missing
// symbol cannot turn two operands into one larger number.
export function normalize(value, question = false) {
  if (
    typeof value !== 'string' ||
    !value.length ||
    value.length > 400 ||
    /[⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉]|[\d０-９½¼¾⅐-⅞][½¼¾⅐-⅞]|[½¼¾⅐-⅞][\d０-９]/.test(value)
  )
    return
  let source = value.normalize('NFKC').trim()
  if (question)
    source = source
      .replace(/^(?:第\s*\d{1,4}\s*[题題]\s*[:、.]?|\d{1,4}(?:、|\.(?=\s|[([\\$])))\s*/, '')
      .replace(/^(?:计算|計算|脱式计算|脫式計算)(?:下面的算式|下列算式)?\s*[:。]?\s*/, '')
  const s = source
    .replace(
      /^(?:\\\[([\s\S]*)\\\]|\\\(([\s\S]*)\\\)|\$\$([\s\S]*)\$\$|\$([^$]+)\$)(?=\s*(?:=|[?。]|$))/,
      '$1$2$3$4',
    )
    .replace(/\\(?:d|t)?frac\s*(?:\{\s*(\d+)\s*\}|(\d))\s*(?:\{\s*(\d+)\s*\}|(\d))/g, ' $1$2/$3$4 ')
    .replace(/\\left\s*(?=[([])|\\right\s*(?=[)\]])/g, '')
    .replace(/\\(?:times|cdot)(?![a-zA-Z])|[xX*✕✖]/g, '×')
    .replace(/\\div(?![a-zA-Z])/g, '÷')
    .replace(/[⁄∕]/g, '/')
    .replace(/[−﹣]/g, '-')
    // A printed mixed number has a nonzero whole and a proper fractional
    // part on the same line. Never join two fractions or adjacent rows.
    .replace(
      /(^|[+×÷(\[-]) *([1-9]\d{0,7}) +([1-9]\d{0,14}) *\/ *([1-9]\d{0,14})(?= *(?:[+×÷)\]=?。-]|$))/g,
      (raw, boundary, whole, top, bottom) => Number(top) < Number(bottom)
        ? boundary + whole + '又' + top + '/' + bottom
        : raw,
    )
  if (/\d\s+\d/.test(s)) return
  return s.replace(/\s/g, '')
}

export function literal(s) {
  const m = s.match(/^(-?)(?:(\d{1,8})又)?(\d{1,15})(?:\/(\d{1,15}))?$/)
  if (!m) return
  const [, minus, whole, top, bottom] = m
  const d = BigInt(bottom || 1)
  if (!d || (whole && (!bottom || +top === 0 || BigInt(top) >= d || +whole === 0))) return
  const n = (BigInt(whole || 0) * d + BigInt(top)) * (minus ? -1n : 1n)
  return { n, d, kind: whole ? 'M' : bottom ? 'F' : 'I', text: s }
}

export function parseFractionValue(value) {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value)
  const s = normalize(value)
  if (!s) return
  const decimal = s.match(/^(-?)(\d{0,15})\.(\d{1,15})$/)
  if (decimal) {
    const [, sign, whole, digits] = decimal
    return simplify(BigInt(sign + whole + digits), 10n ** BigInt(digits.length))?.text
  }
  const x = literal(s)
  if (x) return simplify(x.n, x.d)?.text
}

export function equalFraction(value, answer) {
  const a = parseFractionValue(value)
  return a !== undefined && a === parseFractionValue(answer)
}

// Derive the same grouping from the displayed expression on both sides.
// One as an independent operand matters (e.g. the complement of a part).
// The whole part of a mixed number can vary without changing the lesson.
export function fractionShape(expression) {
  const s = normalize(expression)
  if (!s) return ''
  const integers = []
  const shape = s
    .replaceAll('[', '(').replaceAll(']', ')')
    .replace(/(^|\()-(?=\d)/g, '$1')
    .replace(/(?:\d+又)?\d+(?:\/\d+)?/g, (part) => {
      if (part.includes('又')) return 'M'
      if (part.includes('/')) return 'F'
      integers.push(part === '1' ? 'one' : 'integer')
      return 'I'
    })
    .replaceAll('×', '*').replaceAll('÷', '/')
  return shape + ':' + integers.join(',')
}

export function fractionSubtitle(fraction) {
  const [shape] = fractionShape(fraction?.expression).split(':')
  if (fraction?.shortcut) return '提取共同因数凑一'
  if (shape.includes('M')) return '带分数化假分数'
  if (/\/\([^()]*\(/.test(shape)) return '整组作除数'
  if (/(?:^|\()[IF]\/[IF]-/.test(shape)) return '商作被减数'
  if (/-[IF]\/[IF](?:[()+-]|$)/.test(shape)) return '商作减数'
  if (/-[IF]\*[IF](?:[()+-]|$)/.test(shape)) return '积作减数'
  if (/(?:^|\()[IF]\*[IF]-/.test(shape)) return '积作被减数'
  const names = { '+': '加', '-': '减', '*': '乘', '/': '除' }
  const order = fraction?.steps?.map((s) => names[s.op]) || []
  return order.length > 1 ? order.join(' → ') : ''
}
