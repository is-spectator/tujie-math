// Generation only. The offline page receives audio and timestamps, never credentials or URLs.
import { execFileSync } from 'node:child_process'

const instruction = '像一位亲切的小学老师，坐在孩子身边轻松地讲数学。自然微笑，短句之间稍作停顿，语气有起伏，轻轻强调关键数字。'
export const defaultNarrator = Object.freeze({
  model: 'qwen-audio-3.1-tts-plus', voice: 'longanfengyue_v3.1',
})
const sampleRate = 24000
const maxClipBytes = 60 * sampleRate * 2
const maxBytes = 100 * 1024 ** 2

function readKey() {
  if (process.env.DASHSCOPE_API_KEY !== undefined) return process.env.DASHSCOPE_API_KEY.trim()
  if (process.platform !== 'darwin') return ''
  try {
    return execFileSync('/usr/bin/security', [
      'find-generic-password', '-s', 'com.tujie.math.bailian', '-a', 'dashscope-api-key', '-w',
    ], { encoding:'utf8', stdio:['ignore','pipe','ignore'], timeout:3000, maxBuffer:4096 }).trim()
  } catch { return '' }
}

function settings(voice) {
  const model = process.env.TUJIE_BAILIAN_MODEL || defaultNarrator.model
  if (!['qwen-audio-3.1-tts-flash','qwen-audio-3.1-tts-plus'].includes(model))
    throw Error('请使用百炼 Qwen-Audio 3.1 TTS 的 flash 或 plus 模型。')
  const id = voice ?? process.env.TUJIE_BAILIAN_VOICE ?? defaultNarrator.voice
  if (!/^[a-z0-9][a-z0-9_.-]{0,159}$/i.test(id) || /^sk-/i.test(id))
    throw Error('请填写有效的百炼音色 ID。')
  const workspace = process.env.TUJIE_BAILIAN_WORKSPACE || ''
  if (workspace && !/^[a-z0-9][a-z0-9-]{0,62}$/i.test(workspace)) throw Error('请检查北京地域百炼业务空间 ID。')
  const host = workspace ? workspace + '.cn-beijing.maas.aliyuncs.com' : 'dashscope.aliyuncs.com'
  return {url:'https://' + host + '/api/v1/services/audio/tts/SpeechSynthesizer', model, voice:id}
}

// Refuse the entire request before sending any part of a suspicious script.
function clean(text) {
  if (!text?.trim() || text.length > 220 || /[<>{}@]|姓名|电话|学号|个人信息|https?:|sk-|1[3-9]\d{9}/i.test(text))
    throw Error('旁白为空、过长或可能包含个人信息，请检查并删去敏感内容。')
  return text.trim().replace(/(\d+)\/(\d+)/g,'$2分之$1')
    .replace(/[×*]/g,'乘以').replace(/÷/g,'除以').replace(/[=＝]/g,'等于')
    .replace(/[+＋]/g,'加').replace(/(^|[，。；（(＝=])[-−－](?=\d)/g,'$1负').replace(/[-−－]/g,'减')
    .replace(/(千米|米)\/(时|分|秒)/g,'$1每$2')
}

function cues(data) {
  const groups = new Map()
  for (const {lesson} of data.questions) {
    for (const part of [lesson.course, lesson]) {
      if (!part) continue
      if (groups.has(part)) { groups.get(part).copies++; continue }
      const lines = part.steps.map(step => clean(step.voice))
      const entries = Object.entries(lines)
      if (part.pause) for (const key of ['question','hint','why'])
        entries.push([key,clean(part.spokenPause?.[key] || part.pause[key])])
      groups.set(part, {part, entries, copies:1})
    }
  }
  return [...groups.values()]
}

function invalid() { return Error('百炼没有返回完整的语音，请稍后重试。') }

// Qwen SSE carries mono 16-bit PCM, sometimes prefixed by a streaming RIFF
// header with placeholder lengths. Rebuild a seekable WAV with exact sizes.
export async function decodeAudio(body) {
  const parts = []
  let size = 0, stop = false
  for await (const chunk of body) {
    size += chunk.byteLength
    if (size > maxClipBytes * 2) throw invalid()
    parts.push(chunk)
  }
  const audio = []
  for (const row of Buffer.concat(parts).toString('utf8').split(/\r?\n/)) {
    if (!row.startsWith('data:')) continue
    const content = row.slice(5).trim()
    if (!content || content === '[DONE]') continue
    let event
    try { event = JSON.parse(content) } catch { throw invalid() }
    if (stop || event.code || !event.output) throw invalid()
    const part = event.output.audio?.data
    if (part) {
      if (typeof part !== 'string' || !/^[a-z0-9+/]+={0,2}$/i.test(part) || part.length % 4) throw invalid()
      audio.push(Buffer.from(part, 'base64'))
    }
    stop = event.output.finish_reason === 'stop'
  }
  let pcm = Buffer.concat(audio)
  if (pcm.toString('ascii',0,4) === 'RIFF') {
    if (pcm.length < 44 || pcm.toString('ascii',8,16) !== 'WAVEfmt ' ||
        pcm.readUInt32LE(16) !== 16 || pcm.readUInt16LE(20) !== 1 || pcm.readUInt16LE(22) !== 1 ||
        pcm.readUInt32LE(24) !== sampleRate || pcm.readUInt16LE(34) !== 16 ||
        pcm.toString('ascii',36,40) !== 'data') throw invalid()
    pcm = pcm.subarray(44)
  }
  if (!stop || pcm.length < 2400 || pcm.length % 2 || pcm.length > maxClipBytes) throw invalid()
  const header = Buffer.from('524946460000000057415645666d74201000000001000100c05d000080bb0000020010006461746100000000','hex')
  header.writeUInt32LE(36 + pcm.length, 4)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header,pcm])
}

async function synthesize({url,model,voice}, key, text) {
  const input = {text, voice, format:'pcm', sample_rate:sampleRate, rate:1, instruction}
  let response
  try {
    response = await fetch(url, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(45000),
      headers:{authorization:'Bearer ' + key, 'content-type':'application/json', 'X-DashScope-SSE':'enable'},
      body:JSON.stringify({model,input}),
    })
    if (response.ok) return await decodeAudio(response.body)
  } catch (error) {
    if (error?.name === 'TimeoutError') throw Error('百炼配音超时，请稍后重试。')
    throw Error('无法取得完整的百炼配音，请检查网络与服务状态。')
  }
  await response.body?.cancel().catch(()=>{})
  if ([401,403].includes(response.status)) throw Error('百炼授权失败，请核对北京地域密钥和模型权限。')
  if (response.status === 429) throw Error('百炼限流，请稍后重试。')
  throw Error('百炼配音失败（HTTP ' + response.status + '），请检查额度、音色 ID 和目标模型。')
}

export function createSpeaker(voice) {
  return speakerFor(settings(voice))
}

function speakerFor(config) {
  const key = readKey()
  if (!key) throw Error('未配置百炼，请在本机设置 DASHSCOPE_API_KEY 或检查本机凭据。')
  return text => synthesize(config, key, clean(text))
}

// The shared edition sends only the approved narration, without a key,
// auth headers, the course plan, pictures, custom models or voice IDs.
async function sponsoredAudio(groups, texts, save) {
  const lessons = groups.map(g=>g.entries.map(([,t])=>t))
  const url = 'https://primary-math.clyna.ai/skill-voice/v1/narrate'
  const response = await fetch(url, {
    method:'POST', redirect:'error', credentials:'omit', signal:AbortSignal.timeout(600000),
    headers:{'content-type':'application/json'}, body:JSON.stringify({lessons}),
  }).catch(()=>null)
  if (!response?.ok || !/^application\/x-ndjson\b/i.test(response.headers.get('content-type') || '')) {
    await response?.body?.cancel().catch(()=>{})
    if (response?.status === 429) throw Error('共享配音额度已满或正在使用，本次未导出，请稍后重试。')
    if (response?.status === 400) throw Error('请检查旁白内容和课件大小，请分批导出。')
    throw Error('共享配音服务暂不可用，未导出课件，请检查服务状态。')
  }
  const seen = new Set()
  let pending = '', done = false
  try {
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      pending += chunk
      let pos
      while ((pos = pending.indexOf('\n')) >= 0) {
        if (done || pos > maxClipBytes * 2) throw invalid()
        const event = JSON.parse(pending.slice(0,pos))
        pending = pending.slice(pos+1)
        if (event.done === true) { done = true; continue }
        const {index,wav} = event
        if (!Number.isInteger(index) || index<0 || index>=texts.length || seen.has(index) ||
            typeof wav !== 'string' || !/^[a-z0-9+/]+={0,2}$/i.test(wav)) throw invalid()
        const audio = Buffer.from(wav,'base64')
        if (audio.length < 2444 || audio.length > maxClipBytes+44 || audio.length % 2 ||
            audio.toString('ascii',0,4)!=='RIFF' || audio.readUInt32LE(4)!==audio.length-8 ||
            audio.toString('ascii',8,16)!=='WAVEfmt ' || audio.readUInt32LE(16)!==16 ||
            audio.readUInt16LE(20)!==1 || audio.readUInt16LE(22)!==1 ||
            audio.readUInt32LE(24)!==sampleRate || audio.readUInt16LE(34)!==16 ||
            audio.toString('ascii',36,40)!=='data' || audio.readUInt32LE(40)!==audio.length-44) throw invalid()
        seen.add(index)
        save(texts[index],audio)
      }
      if (pending.length > maxClipBytes*2) throw invalid()
    }
    if (!done || pending.trim() || seen.size !== texts.length) throw invalid()
  } catch { throw Error('共享配音没有完整返回，本次未导出。请检查网络。') }
}

export async function narrate(data, {voice, check = false, sponsored = false} = {}) {
  const config = sponsored ? null : settings(voice)
  const groups = cues(data)
  const lines = new Map()
  for (const {entries,copies} of groups)
    for (const [,text] of entries) lines.set(text,(lines.get(text) || 0) + copies)
  const report = {provider:'bailian', mode:sponsored?'sponsored':'direct', clips:groups.reduce((n,g)=>n+g.entries.length,0),
    unique:lines.size, characters:[...lines.keys()].reduce((n,t)=>n+t.length,0), embedded:false}
  if (config) Object.assign(report, {model:config.model, voice:config.voice})
  if (sponsored && (groups.length>16 || lines.size>120 || report.characters>3000))
    throw Error('本次超过共享配音单批上限，请按页拆分。')
  if (check || !lines.size) return report
  const pending = lines.keys(), clips = new Map()
  let bytes = 0, failure
  function save(text,wav) {
    bytes += wav.length * lines.get(text)
    if (bytes > maxBytes) throw Error('内嵌配音超过 100 MiB，请分几份课件导出。')
    clips.set(text,{src:'data:audio/wav;base64,' + wav.toString('base64'), seconds:(wav.length-44)/(2*sampleRate)})
  }
  async function worker(speak) {
    while (!failure) {
      const item = pending.next()
      if (item.done) return
      try {
        save(item.value, await speak(item.value))
      } catch (error) { failure ??= error }
    }
  }
  if (sponsored) await sponsoredAudio(groups,[...lines.keys()],save)
  else {
    const speak = speakerFor(config)
    await Promise.all([worker(speak),worker(speak)])
  }
  if (failure) throw failure
  for (const {part,entries} of groups) {
    part.narration = Object.fromEntries(entries.map(([k,t])=>[k,clips.get(t).src]))
    part.clipSeconds = part.steps.map((_,i)=>clips.get(entries[i][1]).seconds)
  }
  return {...report, embedded:true}
}
