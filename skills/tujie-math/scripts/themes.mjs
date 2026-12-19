// Original, parameter-based lessons. Build the example and its practice problem
// with the same arithmetic so a change of numbers keeps the teaching objective.
const MAX_RESULT = 100_000_000

function choices(answer, distractors, values) {
  if (!Number.isSafeInteger(answer) || answer < 1 || answer > MAX_RESULT) {
    throw new RangeError('计算结果应为 1 到 100000000 之间的整数。')
  }
  const candidates = [...new Set([...distractors, answer - 1, answer + 1, answer - 2, answer + 2])]
  const wrong = candidates.filter(n => Number.isSafeInteger(n) && n > 0 && n <= MAX_RESULT && n !== answer)
  // Stable for repeated compilation, with the answer position varying by problem.
  const seed = values.reduce((acc, n) => (Math.imul(acc, 31) + n) >>> 0, answer)
  const options = wrong.slice(0, 2)
  options.splice(seed % 3, 0, answer)
  return options
}

function checkpoint(target, answer, unit, question, distractors, given, hint, why) {
  return { at: 12, target, question, options: choices(answer, distractors, Object.values(given)), unit, hint, why }
}

function exercise(text, given, answer, distractors, hint) {
  return { text, given, answer, options: choices(answer, distractors, Object.values(given)), hint }
}

function saw(values, variant) {
  function task([n, t]) {
    if (n < 2) throw new RangeError('锯木题至少要锯成 2 段。')
    return exercise(
      `一根木料要锯成${n}段，每刀只锯一处，用${t}分钟。连续锯完要多少分钟？`,
      { 段数: n, 每刀用时: t }, (n - 1) * t,
      [n * t, (n - 2) * t, (n + 1) * t],
      '先数相邻木段的分界，再想每个分界需要几分钟。'
    )
  }
  const [n, t] = values
  const { text, given, answer } = task(values)
  return {
    topic: '锯木头问题', text, heading: ['锯完要', '多久', '？'], unit: '分钟', family: 'saw-time',
    given, calc: [
      ['刀数', '段数', '-', 1, '原来已有一段，每锯一刀就多一段。', '次'],
      ['总用时', '刀数', '*', '每刀用时', '把每一刀花的时间加起来。', '分钟'],
    ],
    answer, rule: '总用时＝（段数－1）×每刀用时',
    scenes: [
      ['dots', { 段数: 1 }, '起初是一整根木料', '还没动锯，已经有几段？'],
      ['dots', { 段数: 2, 刀数: 1 }, '锯一刀，分成两段', '每多一条分界，就多出一段。'],
      ['dots', { 段数: '段数', 刀数: '刀数' }, '只数木段之间的分界', `原有的一段不用锯，分成${n}段要锯${n - 1}刀。`, '刀数'],
      ['bars', { 每次: '每刀用时' }, '一小格表示锯一刀的用时', `每刀${t}分钟，一共要算几个${t}分钟？`],
      ['bars', { 每次: '每刀用时', 共用: '总用时' }, '把每刀用时接起来', `锯完共用${answer}分钟。`, '总用时'],
      ['dots', { 段数: '段数', 刀数: '刀数' }, '木料两头都不用锯', '先数刀数，再算用时。', '$rule'],
    ],
    pause: checkpoint('刀数', n - 1, '次', '一共要锯几次？', [n, n + 1], given,
      '从一整根开始，每锯一刀，段数就增加一。', '原来的一段也计入段数，所以要少锯一次。'),
    quiz: task(variant),
  }
}

function travel(kind, values, variant) {
  const chase = kind === 'chase'
  const rate = chase ? '速度差' : '速度和'
  const end = chase ? '追上' : '相遇'
  const change = chase ? '蓝车每分钟多走的路程，正好用来补上间距。' : '两车都向对方靠近，走的路程都能缩短间距。'
  function task([d, a, b]) {
    if (chase && a <= b) throw new RangeError('追及题中，后方蓝车的速度必须大于前方红车的速度。')
    const closing = chase ? a - b : a + b
    if (d % closing !== 0) throw new RangeError(`起始距离必须能被${rate}整除，才能得到整分钟数。`)
    const initial = chase ? `红车在蓝车前方${d}米，两车同时同向出发。` : `蓝车和红车相距${d}米，同时相向出发。`
    return exercise(
      `${initial}蓝车每分钟行${a}米，红车每分钟行${b}米。几分钟后${chase ? '蓝车追上红车' : '两车相遇'}？`,
      { 起始间距: d, 蓝车速度: a, 红车速度: b }, d / closing,
      [d / a, d / b, d / (chase ? a + b : Math.abs(a - b))],
      change + '再算要缩短多少个这样的距离。'
    )
  }
  const [d, a, b] = values
  const { text, given, answer } = task(values)
  const closing = chase ? a - b : a + b
  const speeds = { 蓝车: '蓝车速度', 红车: '红车速度' }
  return {
    topic: chase ? '追及问题' : '相遇问题', text, heading: ['几分钟后', end, '？'], unit: '分钟',
    travel: { type: kind, params: { d, a, b, unit: '米', time: '分', names: ['蓝车', '红车'] } },
    given, calc: [
      [rate, '蓝车速度', chase ? '-' : '+', '红车速度', change, '米/分'],
      ['所需时间', '起始间距', '/', rate, '间距缩短到零时，两车到达同一位置。', '分钟'],
    ],
    answer, rule: `${chase ? '追及' : '相遇'}时间＝起始间距÷${rate}`,
    scenes: [
      ['bars', { 间距: '起始间距' }, `两车相距${d}米`, chase ? '蓝车在后面，红车在前面。' : '两车从两端同时出发。'],
      ['bars', speeds, chase ? '两车同向行驶' : '两车相向行驶', '看箭头，哪部分路程能缩短间距？'],
      ['bars', speeds, chase ? '只算蓝车多走的部分' : '合起来看两车走的路程', change, rate],
      ['bars', { 间距: '起始间距', 每分缩短: rate }, `每分钟缩短${closing}米`, `${d}米里有几个${closing}米？`],
      ['bars', { 分钟数: '所需时间' }, '间距缩短到零', `${answer}分钟后，${chase ? '蓝车追上红车' : '两车相遇'}。`, '所需时间'],
      ['bars', speeds, '先看方向，再算时间', chase ? '同向追赶，用速度差。' : '相向而行，用速度和。', '$rule'],
    ],
    pause: checkpoint(rate, closing, '米', '经过一分钟，两车的间距缩短多少米？',
      [chase ? a + b : Math.abs(a - b), a, b], given,
      chase ? '蓝车前进时，红车也在往前走。' : '从两端开始，看看两车各走了多少米。', change),
    quiz: task(variant),
  }
}

function rectangle(kind, values, variant) {
  const area = kind === 'area'
  const name = area ? '面积' : '周长'
  const unit = area ? '平方厘米' : '厘米'
  function task([a, b]) {
    if (a < b || a > 18 * b) throw new RangeError('长方形的长不能小于宽，且长宽比不能超过 18。')
    const surface = a * b
    const outline = (a + b) * 2
    return exercise(
      `一张长方形卡纸长${a}厘米，宽${b}厘米。它的${name}是多少${unit}？`,
      { 长: a, 宽: b }, area ? surface : outline,
      [area ? outline : surface, a + b, 2 * a],
      area ? '把卡纸想成一排排的单位方格，先数每排几个，再数有几排。' : '沿边走一圈，两条长边和两条短边都要算进去。'
    )
  }
  const [a, b] = values
  const { text, given, answer } = task(values)
  const sides = { 长: '长', 宽: '宽' }
  const common = {
    topic: '长方形的' + name, text, heading: ['长方形的', name, '是多少？'], unit,
    family: 'rectangle-' + kind, given, answer, quiz: task(variant),
  }
  if (area) {
    return {
      ...common, calc: [['面积', '长', '*', '宽', '每排格数乘排数，得到单位方格的总数。', unit]],
      rule: '长方形面积＝长×宽',
      scenes: [
        ['bars', sides, '面积表示铺满的面有多大', '想象用边长一厘米的小正方形铺满卡纸。'],
        ['bars', { 长: '长' }, '沿着长边铺第一排', '每个小正方形占一厘米长。'],
        ['bars', { 每排格数: '长' }, `一排能铺${a}格`, '再沿着宽边看，一共能铺几排？'],
        ['bars', { 每排格数: '长', 排数: '宽' }, `每排${a}格，有${b}排`, '每格的面积是一平方厘米。'],
        ['bars', { 面积: '面积' }, '计算单位方格总数', `卡纸面积是${answer}平方厘米。`, '面积'],
        ['bars', sides, '面积要用平方单位', '长和宽的单位相同时，直接相乘。', '$rule'],
      ],
      pause: checkpoint('长', a, '个', '边长一厘米的小正方形，沿长边一排能铺几个？',
        [b, a + b, a - 1], given, '看长边，一厘米刚好放一个。', '长边有多少厘米，每排就有多少个单位方格。'),
    }
  }
  return {
    ...common, calc: [
      ['一组边长', '长', '+', '宽', '先走过一条长边和一条宽边。', unit],
      ['周长', '一组边长', '*', 2, '对边相等，剩下两条边与刚才的一组一样长。', unit],
    ],
    rule: '长方形周长＝（长＋宽）×2',
    scenes: [
      ['bars', sides, '周长是四条边的总长度', '沿卡纸边缘走一圈，最后回到起点。'],
      ['bars', sides, '先看相邻的两条边', '走完一条长边，再走一条宽边。'],
      ['bars', { 一长一宽: '一组边长' }, '两条邻边合为一组', `一长一宽合起来是${a + b}厘米。`, '一组边长'],
      ['bars', { 一长一宽: '一组边长' }, '另两条边也有一长一宽', '长方形的对边相等，这两组一样长。'],
      ['bars', { 周长: '周长' }, '两组正好绕一圈', `卡纸的周长是${answer}厘米。`, '周长'],
      ['bars', sides, '长和宽都各有两条', '沿边算长度，单位仍是厘米。', '$rule'],
    ],
    pause: checkpoint('一组边长', a + b, unit, '一条长边和一条宽边合起来有多长？',
      [a * b, a, b], given, '先只走相邻的两条边。', '两段首尾相连，长度相加。'),
  }
}

function tree(kind, values, variant) {
  const excluded = { 'tree-both': 0, 'tree-one': 1, 'tree-none': 2 }[kind]
  const policy = ['两端都种', '只种起点，终点不种', '两端都不种'][excluded]
  const rule = ['棵数＝间隔数＋1', '棵数＝间隔数', '棵数＝间隔数－1'][excluded]
  function task([distance, spacing]) {
    if (distance % spacing || distance < 2 * spacing) throw new RangeError('路长必须是间距的整数倍，且至少有两个间隔。')
    const count = distance / spacing
    return exercise(
      `在一条长${distance}米的直路一侧，每隔${spacing}米设一个种树点。${policy}，中间都种。共种几棵树？`,
      { 路长: distance, 间距: spacing }, count + 1 - excluded,
      [count - 1, count, count + 1, count + 2],
      '先画出间隔和两端的点，再按要求划掉不种树的点。'
    )
  }
  const [distance, spacing] = values
  const { text, given, answer } = task(values)
  const count = distance / spacing
  const ends = excluded ? '全部点数' : '棵数'
  const calc = [
    ['间隔数', '路长', '/', '间距', '每个间隔都一样长，路长除以间距就是间隔数。', '个'],
    [ends, '间隔数', '+', 1, '从起点开始，每走过一个间隔，就到达一个新的点。', excluded ? '个' : '棵'],
  ]
  if (excluded) calc.push(['棵数', ends, '-', excluded, `有${excluded}个端点不种树，要把它们扣除。`, '棵'])
  return {
    topic: '植树问题', text, heading: ['路边共种', '几棵树', '？'], unit: '棵', family: kind,
    given, calc, answer, rule,
    scenes: [
      ['bars', { 路长: '路长' }, '只看直路的一侧', `这条路长${distance}米，${policy}。`],
      ['bars', { 路长: '路长', 间距: '间距' }, `每${spacing}米算一个间隔`, '间隔是一段路，树要种在点上。'],
      ['dots', { 间隔: '间隔数' }, '先数路被分成几段', `路上共有${count}个间隔。`, '间隔数'],
      ['dots', { 间隔: '间隔数', 端点: ends }, '先标出起点、终点和中间的点', '每段的末尾有一个点，起点还要另算。', ...(excluded ? [ends] : [])],
      ['dots', { 间隔: '间隔数', 树: '棵数' }, policy, `${policy}，一共种${answer}棵树。`, '棵数'],
      ['dots', { 间隔: '间隔数', 树: '棵数' }, '先数间隔，再看两端', '用全部点数减去不种树的点数。', '$rule'],
    ],
    pause: checkpoint('间隔数', count, '个', '这条路上有几个相等的间隔？',
      [count - 1, count + 1], given, '想想路长里有几个这样的间距。', '路长除以间距，得到的是间隔数。'),
    quiz: task(variant),
  }
}

export function expand(q) {
  const { kind, values, variant, text } = q ?? {}
  const moving = kind === 'meet' || kind === 'chase'
  const arity = moving ? 3 : 2
  for (const [field, numbers] of Object.entries({ values, variant })) {
    if (!Array.isArray(numbers) || numbers.length !== arity ||
        Array.from(numbers).some(n => !Number.isSafeInteger(n) || n < 1 || n > 100_000)) {
      throw new RangeError(`${field} 必须包含 ${arity} 个 1 到 100000 之间的正整数。`)
    }
  }
  if (values.every((n, i) => n === variant[i])) throw new RangeError('variant 需要换一组数字。')
  let plan
  if (kind === 'saw') plan = saw(values, variant)
  else if (moving) plan = travel(kind, values, variant)
  else if (kind === 'area' || kind === 'perimeter') plan = rectangle(kind, values, variant)
  else if (['tree-both', 'tree-none', 'tree-one'].includes(kind)) plan = tree(kind, values, variant)
  else throw new RangeError('未知的图解题型。')

  if (text !== undefined) {
    if (typeof text !== 'string' || !text.trim()) throw new TypeError('题干 text 不能为空。')
    if (moving && !plan.travel.params.names.every(name => text.includes(name))) {
      throw new Error('车辆动画使用蓝车、红车。请保留原题中的称呼，改用自定义教学计划和通用图。')
    }
    plan.text = text.trim()
  }
  return plan
}
