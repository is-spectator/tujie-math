import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { join } from 'node:path'
import { compileFractions } from '../scripts/fractions.mjs'
import { compile } from '../scripts/compile.mjs'
import { narrate, decodeAudio } from '../scripts/bailian.mjs'
import { createVoiceServer } from '../server/skill-voice.mjs'

const audio = async value => {
  const output = { audio:{data:Buffer.alloc(4800,value).toString('base64')},finish_reason:'stop' }
  return decodeAudio([Buffer.from('data: '+JSON.stringify({output}))])
}
const load = async name=>JSON.parse(await readFile(new URL('../examples/'+name+'.json',import.meta.url)))
const course = async ()=>compile(await load('word-course-plan')).data

test('packaged shared mode only sends de-identified cues, never sends local credentials, and deduplicates verified lessons', async t=>{
  const temp = await mkdtemp(join(tmpdir(),'tujie-relay-'))
  let calls=0, sent
  const server=createVoiceServer({env:{VOICE_DB:join(temp,'test.sqlite')},speak:async ()=>audio(++calls)})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await rm(temp,{recursive:true,force:true})})
  const real=globalThis.fetch
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    assert.equal(url,'https://primary-math.clyna.ai/skill-voice/v1/narrate')
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.deepEqual(Object.keys(init.headers),['content-type'])
    sent=JSON.parse(init.body)
    assert.deepEqual(Object.keys(sent),['lessons'])
    return real('http://127.0.0.1:'+server.address().port+new URL(url).pathname,
      {...init,headers:{...init.headers,'x-real-ip':'192.0.2.10'}})
  })
  const data=compileFractions(await load('eight-fraction-worksheet-plan')).data
  const report=await narrate(data,{sponsored:true,check:true})
  assert.equal(sent,undefined)
  assert.equal(report.clips,84)
  assert.equal(report.unique,62)
  const res=await narrate(data,{sponsored:true})
  assert.equal(res.embedded,true)
  assert.equal(calls,62)
  assert.equal(sent.lessons.length,14)
  const word=await course()
  const out=await narrate(word,{sponsored:true})
  assert.equal(out.clips,9)
  assert.equal(calls,71)
  assert.equal(word.questions[0].lesson.narration.why.startsWith('data:audio/wav;base64,'),true)
  assert.equal(JSON.stringify(sent).includes(word.questions[0].lesson.lines[0]),false)
  assert.deepEqual(word.questions[0].lesson.clipSeconds, Array(6).fill(.1))
})

test('no automatic retries, no partial courses, no arbitrary URL or voice data on relay errors', async t=>{
  let result
  const stub=t.mock.method(globalThis,'fetch',async()=>result)
  const wav=(await audio(5)).toString('base64')
  const line=JSON.stringify({index:0,wav})+'\n'
  for(const body of [line,line+line,'{"done":true}\n','{"error":"private"}\n',line.replace(wav,'YWJj'),'bad']){
    result=new Response(body,{headers:{'content-type':'application/x-ndjson'}})
    const data=await course()
    await assert.rejects(narrate(data,{sponsored:true}), /共享配音没有完整返回/)
    assert(!data.questions[0].lesson.narration)
  }
  result=new Response('private quota detail',{status:429})
  await assert.rejects(narrate(await course(),{sponsored:true}),/额度/)
  assert.equal(stub.mock.callCount(),7)
})

test('the offline template allows only the shipped JS via matching CSP hashes', async()=>{
  const {createHash}=await import('node:crypto')
  const page=await readFile(new URL('../assets/player.html',import.meta.url),'utf8')
  const scripts=[...page.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length,2)
  const hashes=scripts.map(m=>"'sha256-"+createHash('sha256').update(m[1]).digest('base64')+"'")
  assert.equal(page.match(/script-src ([^"]+)"/)[1],hashes.join(' '))
  assert(page.includes("media-src data:;"))
})
