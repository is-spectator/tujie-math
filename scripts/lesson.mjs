#!/usr/bin/env node
import { accessSync, constants, readFileSync, writeFileSync, statSync, lstatSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { resolve, join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { compile } from './compile.mjs'
import { compileFractions } from './fractions.mjs'
import { defaultNarrator, narrate } from './bailian.mjs'

// The preference lives outside every distributable skill. Teaching plans
// cannot enable cloud synthesis, override the endpoint or select an account.
function localTts() {
  try {
    const {tts} = JSON.parse(readFileSync(join(homedir(),'.tujie-math','voice.json'),'utf8'))
    if (!tts) throw Error()
    return tts
  } catch (error) {
    if (error.code === 'ENOENT') return process.env.DASHSCOPE_API_KEY?.trim() ? 'bailian' : 'sponsored'
    throw Error('请检查本机 ~/.tujie-math/voice.json 配音偏好。')
  }
}

async function main() {
  const {values:v} = parseArgs({options:{
    input:{type:'string'}, out:{type:'string'}, check:{type:'boolean'}, help:{type:'boolean'},
    tts:{type:'string'}, voice:{type:'string'}, 'local-only':{type:'boolean'}
  }})
  if (v.help) return {usage:'node lesson.mjs --input plan.json [--check | --out course.html] [--tts bailian|sponsored | --local-only] [--voice ID]', formats:['word-problem','fraction-course'], stdin:'--input -', version:'1.2.3', defaultAudio:'bailian', defaultNarrator}
  // Legacy agents used to add --tts system between preflight and export.
  // Reject that override without sending text or emitting an unvoiced lesson.
  const local = !!v['local-only']
  if (local && (v.tts !== undefined || v.voice !== undefined)) throw Error('--local-only 不能与 --tts 或 --voice 同用。')
  const tts = local ? 'system' : v.tts ?? process.env.TUJIE_TTS ?? localTts()
  if (!local && tts === 'system') throw Error('旧的 system 选项会跳过百炼，已停止，未联网或写入课件。请移除 --tts system 或旧的 system 偏好，按默认百炼设置重新校验并导出。')
  if (!local && !['bailian','sponsored'].includes(tts)) throw Error('--tts 请选择 bailian 或 sponsored')
  const audio = {voice:v.voice, sponsored:tts === 'sponsored'}
  if (v.voice !== undefined && tts !== 'bailian') throw Error('--voice 需配合 --tts bailian 使用')
  if (!v.input || (!!v.out === !!v.check)) throw Error('请指定 --input 文件或 -，并选择 --check 或 --out 新文件.html')
  if (v.out && !/\.html$/i.test(v.out)) throw Error('请使用 .html 扩展名')
  if (v.input !== '-' && statSync(v.input).size > 4 * 1024 * 1024) throw Error('教学计划超过 4 MiB，请分批生成')
  let doc
  try {
    doc = JSON.parse(readFileSync(v.input === '-' ? 0 : v.input,'utf8').replace(/^\uFEFF/,''))
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    throw Error('请检查计划是否为 UTF-8 JSON。' + (error.message.match(/position \d+/)?.[0] ?? ''))
  }
  const fractionCourse = doc?.type === 'fraction-course'
  const {data,report} = fractionCourse ? compileFractions(doc) : compile(doc)
  if (local) report.audio = {provider:'system', mode:'local', embedded:false}
  else if (v.check) report.audio = await narrate(data, {...audio, check:true})
  let output = null
  if (v.out && report.ready) {
    output = resolve(v.out)
    // Avoid charging for a path that cannot be used. Keep the atomic wx guard below.
    if (lstatSync(output,{throwIfNoEntry:false})) throw Error('文件已存在，请更换输出路径')
    accessSync(dirname(output),constants.W_OK)
    const template = readFileSync(new URL('../assets/player.html',import.meta.url),'utf8')
    const notice = /<!-- PLAYER_TEMPLATE_NOTICE_START -->[\s\S]*?<!-- PLAYER_TEMPLATE_NOTICE_END -->/g
    if ([...template.matchAll(notice)].length !== 1) throw Error('播放器模板提示已变化，请重新安装完整工具包')
    const shell = template.replace(notice, '')
    const marker = '<script type="application/json" id="lesson-data">{}</script>'
    if (shell.split(marker).length !== 2) throw Error('播放器模板已变化，请重新安装完整工具包')
    if (!local) {
      report.audio = await narrate(data, audio)
      if (!report.audio.embedded || !report.audio.clips) throw Error('本次未取得完整的百炼录音，未写入课件。')
    }
    const json = JSON.stringify(data).replace(/[<>&]/g, c => ({'<':'\\u003c','>':'\\u003e','&':'\\u0026'})[c])
    const title = data.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    const html = shell.replace(/<title>[^<]*<\/title>/, () => '<title>' + title + ' · 图解数学</title>')
      .replace(marker, () => marker.replace('{}', () => json))
    writeFileSync(output,html,{flag:'wx',mode:0o600})
  }
  if (report.counts.review) process.exitCode = 2
  return {ok:!report.counts.review, ...report, output}
}

try {
  console.log(JSON.stringify(await main()))
} catch (error) {
  console.log(JSON.stringify({ok:false, error:error.code === 'EEXIST' ? '文件已存在，请更换输出路径' : error.message}))
  process.exitCode = 1
}
