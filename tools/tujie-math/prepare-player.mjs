// Maintainer-only. Run `node verify-client.mjs` in math-studio first, then
// `node tools/tujie-math/prepare-player.mjs /absolute/path/math-studio` here.
// Extract a data-free template from math-studio's public ../图解数学.html.
import { readFileSync as read, writeFileSync as write } from 'node:fs'
import { createHash } from 'node:crypto'
import { installEmbeddedAudio } from './embedded-audio.mjs'
import { resolve, join } from 'node:path'
import { strict as assert } from 'node:assert'

if (!process.argv[2]) throw Error('Pass the math-studio directory.')
const root = resolve(process.argv[2])
const assets = new URL('../../assets/', import.meta.url)
const licenses = ['NotoSansSC-OFL.txt', ...['react', 'react-dom','scheduler','lucide-react'].map(n => 'node_modules/' + n + '/LICENSE')]
const notices = licenses.map(file => file.split('/').at(-2) || 'Noto Sans SC').map((name, i) =>
  name + '\n' + read(join(root,licenses[i]), 'utf8').trim().replace(/[ \t]+$/gm, '') + '\n').join('\n') +
  '\nTujie Math\n' + read(new URL('../../LICENSE', import.meta.url), 'utf8').trim() + '\n'
let html = read(join(root,'..','图解数学.html'),'utf8')
const sourceSha = createHash('sha256').update(html).digest('hex')
function once(re, fn) {
  let count = 0
  html = html.replace(re, (...args) => { count++; return fn(...args) })
  assert.equal(count, 1, 'Unexpected player build. Recheck template markers before shipping.')
}
once(/<script type="application\/json" id="lesson-data">[^<]*<\/script>/g, () =>
  '<script type="application/json" id="lesson-data">{}</script>')
// The production web app also compiles a fallback demo into its JS. Remove
// that entire declaration. Fail closed when the next build has a new shape.
once(/const [\w$]+="图解数学 · 亲子体验卷",[\s\S]*?([\w$]+)=\{title:[\w$]+,home:[\w$]+,name:[\w$]+,readonly:[\w$]+,questions:[\w$]+,pages:[\w$]+\},(?=[\w$]+=JSON\.parse\(document\.getElementById\("lesson-data"\))/g,
  (_, name) => 'const ' + name + '=null,')
once(/<script>window.MATH_FILES=([^<]+)<\/script>/g, (_, json) => {
  const files = JSON.parse(json)
  const allowed = {}
  for (const image of ['logo','bulb','blue','red','child']) {
    const path = 'art/' + image + '.png'
    assert.match(files[path], /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/)
    allowed[path] = files[path]
  }
  return '<script>window.MATH_FILES=' + JSON.stringify(allowed) + '</script>'
})
const unexpected = html.match(/亲子体验卷|data:audio\/[^,]+,[A-Za-z0-9+/]{12}|data:application\/pdf;base64,|bankId|[A-Z][A-Z0-9_]*_API_KEY|sourceMappingURL|\/Users\//)
if (unexpected) throw Error('Unexpected player data at ' + unexpected.index + ': ' + unexpected[0].slice(0,50))
// Use the real embedded WAV length, including a natural pause before the
// next scene. A six-second cap forced long spoken explanations to race.
once(/k\.fit=typeof E\.key=="number"\?Math\.max\(1,u\.duration\/5\.95\):1/g,
  () => 'k.fit=typeof E.key=="number"&&!Rr(x)?Math.max(1,u.duration/5.95):1')
once(/Math\.min\(6,Math\.max\(3\.65,u\[v\]\+\(v===4\?1\.1:\.85\)\)\)/g,
  () => 'Math.max(3.65,u[v]+(v===4?1.1:.85))')
// Opening a file isn't a playback gesture. Wait for Play on first load
// instead of treating an autoplay denial as a broken recording.
once(/start:h&&r===null,setExample:o/g,
  () => 'start:h&&r===null&&!!navigator.userActivation?.hasBeenActive,setExample:o')
// An embedded recording that fails to play should show subtitles instead
// of unexpectedly switching to the device voice.
once(/const R=ib\(E\.line,o\)/g, () => 'const R=Rr(x)?null:ib(E.line,o)')
html = installEmbeddedAudio(html)
const hashes = [...html.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)]
  .map(m => "'sha256-" + createHash('sha256').update(m[1]).digest('base64') + "'")
assert.equal(hashes.length, 2)
const csp = "default-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'; img-src data:; font-src data:; media-src data:; style-src 'unsafe-inline'; script-src " + hashes.join(' ')
once(/<head>/g, () => '<head><meta http-equiv="Content-Security-Policy" content="' + csp + '">')
once(/<\/html>/g, () => '</html>\n<!--\n' + notices.replaceAll('-->', '-- >') + '-->\n')
const templateNotice = '<!-- PLAYER_TEMPLATE_NOTICE_START --><main style="max-width:42rem;margin:8vh auto;padding:2rem;font:18px/1.6 system-ui,sans-serif;color:#162b45;background:white;border:1px solid #dce5ec;border-radius:18px"><h1>这是播放器模板</h1><p>这里没有课程数据。请打开由图解数学工具导出的课程 HTML。</p></main><!-- PLAYER_TEMPLATE_NOTICE_END -->'
once(/<body style="margin:0">/g, match => match + templateNotice)
once(/^<!doctype html>/i, match =>
  `<!-- Public math-studio offline player; source SHA-256 ${sourceSha}; extracted by tools/tujie-math/prepare-player.mjs. The lesson-data block is deliberately empty. -->\n${match}`)
html = html.replace('href="data:,">  \n', 'href="data:,">\n').trimEnd() + '\n'
write(new URL('player.html',assets), html)
console.log('Player template bytes:', Buffer.byteLength(html))
