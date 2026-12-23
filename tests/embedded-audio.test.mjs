import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { withEmbeddedAudio } from '../tools/tujie-math/embedded-audio.mjs'

const wav = 'data:audio/wav;base64,UklGRg=='

function harness(t, decode) {
  const events = [], nodes = []
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  globalThis.AudioContext = class {
    async resume() {}
    async decodeAudioData(buffer) {
      assert.equal(Buffer.from(buffer).toString(), 'RIFF')
      return decode()
    }
    createBufferSource() {
      const node = {
        playbackRate: {}, connect() {}, disconnect() {},
        start(_, offset) { this.offset = offset },
        stop() { this.stopped = true }
      }
      nodes.push(node)
      return node
    }
  }
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'AudioContext', previous)
    else delete globalThis.AudioContext
  })
  const player = withEmbeddedAudio(fail => ({
    start(args) {
      events.push('media')
      const src = args.clips?.[args.cue.key]
      if (src) return fail(src, args)
    },
    stop() {}, setSpeed() {}, seek() {}, waiting:false, holdAtBoundary:()=>false
  }))
  const start = (key=0, offset=0) => player.start({
    clips: {0:wav, question:wav}, cue:{key}, offset:()=>offset, report:msg=>events.push(msg)
  })
  return {player, start, nodes, events}
}

test('preview can play the same embedded audio across seek, speed, interaction and stop', async t=>{
  const {player, start, nodes, events} = harness(t, ()=>({duration:6}))
  const starting = start(0,.75)
  assert.equal(player.waiting,true)
  await starting
  assert.equal(player.waiting,false)
  assert.equal(nodes[0].offset,.75)
  assert.equal(player.holdAtBoundary(100),true)
  assert.equal(player.holdAtBoundary(2101),false)
  player.setSpeed(1.25)
  assert.equal(nodes[0].playbackRate.value,1.25)
  player.seek(2.5)
  assert(nodes[0].stopped)
  assert.equal(nodes[1].offset,2.5)
  assert.equal(nodes[1].playbackRate.value,1.25)
  nodes[1].onended()
  assert.equal(player.holdAtBoundary(200),false)
  await start('question')
  assert.equal(player.holdAtBoundary(201),false)
  player.stop()
  assert(nodes[2].stopped)
  assert.deepEqual(events,['media','',''])
  await start('local')
  assert.equal(events.at(-1),'media')
})

test('stale decoding cannot restart narration, errors stop waiting without speech synthesis', async t=>{
  const pending=Promise.withResolvers()
  const {player, start, nodes, events}=harness(t,()=>pending.promise)
  const first=start()
  player.stop()
  pending.resolve({duration:5})
  await first
  assert.deepEqual(nodes,[])
  assert.deepEqual(events,['media'])
  assert.equal(player.waiting,false)
  const bad=harness(t,()=>{throw Error('decode')})
  await bad.start()
  assert.equal(bad.player.waiting,false)
  assert.deepEqual(bad.nodes,[])
  assert.match(bad.events.at(-1),/浏览器/)
})

test('shipped offline player contains the tested fallback and only activates it for embedded WAV', ()=>{
  const page=readFileSync(new URL('../assets/player.html',import.meta.url),'utf8')
  assert(page.includes(withEmbeddedAudio.toString()))
  assert(page.includes('if(_&&Rr(x))return onWavFailure('))
  assert(!page.includes('window.audioLog'))
})
