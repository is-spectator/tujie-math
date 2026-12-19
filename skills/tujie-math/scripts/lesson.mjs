#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { compile } from './compile.mjs'
import { compileFractions } from './fractions.mjs'

function main() {
  const {values:v} = parseArgs({options:{
    input:{type:'string'}, out:{type:'string'}, check:{type:'boolean'}, help:{type:'boolean'}
  }})
  if (v.help) return {usage:'node lesson.mjs --input plan.json [--check | --out course.html]', formats:['word-problem','fraction-course'], stdin:'--input -', version:'1.1.0'}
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
  let output = null
  if (v.out && report.ready) {
    const template = readFileSync(new URL('../assets/player.html',import.meta.url),'utf8')
    const notice = /<!-- PLAYER_TEMPLATE_NOTICE_START -->[\s\S]*?<!-- PLAYER_TEMPLATE_NOTICE_END -->/g
    if ([...template.matchAll(notice)].length !== 1) throw Error('播放器模板提示已变化，请重新安装完整工具包')
    const shell = template.replace(notice, '')
    const marker = '<script type="application/json" id="lesson-data">{}</script>'
    if (shell.split(marker).length !== 2) throw Error('播放器模板已变化，请重新安装完整工具包')
    const json = JSON.stringify(data).replace(/[<>&]/g, c => ({'<':'\\u003c','>':'\\u003e','&':'\\u0026'})[c])
    const title = data.name.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    const html = shell.replace(/<title>[^<]*<\/title>/, () => '<title>' + title + ' · 图解数学</title>')
      .replace(marker, () => marker.replace('{}', () => json))
    output = resolve(v.out)
    writeFileSync(output,html,{flag:'wx',mode:0o600})
  }
  if (report.counts.review) process.exitCode = 2
  return {ok:!report.counts.review, ...report, output}
}

try {
  console.log(JSON.stringify(main()))
} catch (error) {
  console.log(JSON.stringify({ok:false, error:error.code === 'EEXIST' ? '文件已存在，请更换输出路径' : error.message}))
  process.exitCode = 1
}
