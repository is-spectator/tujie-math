// Dedicated RED Skill voice relay. Only the local reverse proxy can set the IP.
// No course, audio, caller IP or upstream error details are written to disk.
import { createHmac } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { isAbsolute } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const route = '/skill-voice/v1/narrate'
const maxBody = 128 * 1024
const defaults = {
  IP_DAY: [3000, 120, 8],
  DAY: [20000, 800, 80],
  MONTH: [200000, 8000, 800]
}

function budgets(env) {
  return Object.entries(defaults).map(([scope, caps]) => caps.map((cap, i) => {
    const name = 'VOICE_' + scope + '_' + ['CHARS', 'LINES', 'BATCHES'][i]
    const raw = env[name] ?? String(cap)
    if (!/^(0|[1-9]\d*)$/.test(raw) || Number(raw) > cap) throw Error('Invalid limit: ' + name)
    return Number(raw)
  }))
}

function ledger(path, limits) {
  if (!path || !isAbsolute(path)) throw Error('VOICE_DB must be an absolute path')
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 2000; PRAGMA synchronous = FULL;' +
    'CREATE TABLE IF NOT EXISTS salt(id INTEGER PRIMARY KEY CHECK(id=1), secret BLOB NOT NULL);' +
    'INSERT OR IGNORE INTO salt VALUES (1, randomblob(32));' +
    'CREATE TABLE IF NOT EXISTS usage (' +
    ' period TEXT NOT NULL, subject TEXT NOT NULL, chars INTEGER NOT NULL, lines INTEGER NOT NULL,' +
    ' batches INTEGER NOT NULL, PRIMARY KEY(period, subject)) WITHOUT ROWID;')
  const secret = db.prepare('SELECT secret FROM salt WHERE id=1').get().secret
  const read = db.prepare('SELECT chars,lines,batches FROM usage WHERE period=? AND subject=?')
  const add = db.prepare('INSERT INTO usage VALUES (?,?,?,?,1) ON CONFLICT(period,subject) DO UPDATE SET ' +
    'chars=chars+excluded.chars, lines=lines+excluded.lines, batches=batches+1')
  const prune = db.prepare('DELETE FROM usage WHERE (length(period)=10 AND period<?) OR (length(period)=7 AND period<?)')

  function reserve(ip, texts, now) {
    const day = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
    const month = day.slice(0, 7)
    const visitor = createHmac('sha256', secret).update(day + '/' + ip).digest('hex')
    const keys = [[day, visitor], [day, 'all'], [month, 'all']]
    const chars = texts.reduce((sum, line) => sum + line.length, 0)
    // Reserve the full batch before making any paid request. An upstream
    // failure or a dropped connection cannot give the caller a free retry.
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const [i, key] of keys.entries()) {
        const row = read.get(...key)
        const [maxChars, maxLines, maxBatches] = limits[i]
        if ((row?.chars ?? 0) + chars > maxChars ||
            (row?.lines ?? 0) + texts.length > maxLines ||
            (row?.batches ?? 0) + 1 > maxBatches) {
          db.exec('ROLLBACK')
          return false
        }
      }
      prune.run(day, month)
      for (const key of keys) add.run(...key, chars, texts.length)
      db.exec('COMMIT')
      return true
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return { reserve, close: () => db.close() }
}

function source(req) {
  const ip = req.headers['x-real-ip']
  if (req.socket.remoteAddress !== '127.0.0.1' || req.headers.origin !== undefined ||
      !ip || ip.includes('%') || !isIP(ip)) return null
  if (isIP(ip) === 4) return ip
  const addr = new URL('http://[' + ip + ']').hostname.slice(1, -1)
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(addr)
  if (!mapped) return addr
  return mapped.slice(1).flatMap(part => [parseInt(part, 16) >> 8, parseInt(part, 16) & 255]).join('.')
}

// A narrow text-only request shape keeps the relay from becoming a general
// URL fetcher or a configurable model endpoint. This is a heuristic content
// check, not authentication. The persistent hard budgets apply to every call.
function validLine(line) {
  if (typeof line !== 'string' || !line || line.length > 220 || line.trim() !== line ||
      !/\p{Script=Han}/u.test(line) || /\p{C}/u.test(line)) return false
  const text = line.normalize('NFKC')
  if (!/^[\p{Script=Han}a-zA-Z0-9παβγ°△∠○□×÷+−=≈≥≤%‰℃°.,!?;:、。·“”‘’「」『』()\s\-]+$/u.test(text)) return false
  const compact = text.replace(/\s/g, '')
  return !/(?:姓名|我叫|住址|家庭地址|身份证|学号|手机号|电话|邮箱|微信|密码|个人信息|联系人|银行卡|验证码|密钥|手机号码|https?:|www\.|sk-|[a-z0-9]\.[a-z]{2}|[.。](?:com|net|cn|org|io|xyz)\b)/i.test(compact) &&
    !/(?:\d[.()\-]*){10}/.test(compact)
}

const math = /加法|减法|乘法|除法|加减|乘除|加上|减去|乘以|除以|相加|相减|算式|计算|等于|运算|单位|平均|倍数|分数|分之|分母|分子|约分|通分|小数|整数|数位|方程|余数|求和|几何|角度|面积|体积|周长|边长|长度|三角形|方形|半径|路程|速度|间隔|总数|数量|一共|还剩|多少|几[个段米分次组倍刀]|[零一二三四五六七八九十百千万两\d][加减乘除]|[+×÷=]/
async function readBatch(req) {
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*"?utf-8"?)?$/i.test(req.headers['content-type'] ?? '') ||
      req.headers['content-encoding'] !== undefined || Number(req.headers['content-length']) > maxBody) return
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > maxBody) return
    chunks.push(chunk)
  }
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  const lessons = data?.lessons
  if (!Array.isArray(lessons) || Object.keys(data).length !== 1 ||
      lessons.length < 1 || lessons.length > 16) return
  for (const part of lessons) {
    if (!Array.isArray(part) || ![6, 9].includes(part.length) ||
        !part.every(validLine) || !part.some(line => math.test(line))) return
  }
  return [...new Set(lessons.flat())]
}

function fail(res, code) {
  if (res.destroyed || res.writableEnded) return
  const error = code === 400 ? 'invalid' : code === 429 ? 'limited' : 'unavailable'
  res.writeHead(code, { 'Content-Type': 'application/json', Connection: 'close' })
  res.end(JSON.stringify({ error }))
}

async function stream(res, lines, speak) {
  const controller = new AbortController()
  res.once('close', () => controller.abort())
  res.setTimeout(60000, () => res.destroy())
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
  res.flushHeaders()
  let next = 0
  const open = () => !res.destroyed && !res.writableEnded && !controller.signal.aborted
  async function worker() {
    try {
      while (open() && next < lines.length) {
        const index = next++
        const wav = await speak(lines[index])
        if (!open()) return
        if (!Buffer.isBuffer(wav) || wav.length <= 44 || wav.length > 44 + 60 * 48000 ||
            wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw Error()
        const record = JSON.stringify({ index, wav: wav.toString('base64') }) + '\n'
        if (!res.write(record)) await once(res, 'drain', { signal: controller.signal })
      }
    } catch {
      if (open()) res.end('{"error":"upstream"}\n')
    }
  }
  // Keep the concurrency slot until both in-flight calls have settled, even
  // when a client disconnected or one worker already signalled an error.
  await Promise.all([worker(), worker()])
  if (open()) res.end('{"done":true}\n')
}

export function createVoiceServer({ speak, env = process.env, now = Date.now }) {
  if (typeof speak !== 'function') throw Error('Missing speaker')
  const usage = ledger(env.VOICE_DB, budgets(env))
  const busy = new Set()
  const server = createServer({ headersTimeout: 10000, requestTimeout: 15000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const ip = source(req)
    let lines
    if (ip && req.method === 'POST' && req.url === route) {
      try { lines = await readBatch(req) } catch { /* invalid JSON or truncated body */ }
    }
    if (!lines) {
      req.resume()
      return fail(res, 400)
    }
    if (res.destroyed) return
    if (busy.size >= 2 || busy.has(ip)) return fail(res, 429)
    busy.add(ip)
    try {
      if (!usage.reserve(ip, lines, now())) return fail(res, 429)
      await stream(res, lines, speak)
    } catch {
      if (res.headersSent) res.destroy()
      else fail(res, 503)
    } finally {
      busy.delete(ip)
    }
  })
  server.once('close', usage.close)
  return server
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.filename === realpathSync(process.argv[1])) {
  process.umask(0o077)
  try {
    const { createSpeaker } = await import('../scripts/bailian.mjs')
    const server = createVoiceServer({ speak: createSpeaker() })
    server.once('error', () => {
      console.error('Voice relay unavailable.')
      process.exitCode = 1
    })
    server.listen(5337, '127.0.0.1')
  } catch {
    console.error('Voice relay configuration or storage unavailable.')
    process.exitCode = 1
  }
}
