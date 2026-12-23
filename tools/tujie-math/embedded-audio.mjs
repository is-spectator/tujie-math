// This function is inlined in the offline player at build time. Keep it
// self-contained. Some preview panes support Web Audio but disallow media
// URLs even for an embedded WAV. Decode the same bytes locally in that case.
export function withEmbeddedAudio(createMedia) {
  let context, current, rate = 1, useBuffers = false
  const media = createMedia(playBuffer)

  function detach(clip) {
    const node = clip.node
    if (!node) return
    clip.node = null
    node.onended = null
    node.stop()
    node.disconnect()
  }
  function stop() {
    media.stop()
    if (current) {
      clearTimeout(current.timer)
      detach(current)
      current = null
    }
  }
  function seek(seconds) {
    const clip = current
    if (!clip) return media.seek(seconds)
    if (!clip.buffer) return // offset() is sampled again after decoding.
    detach(clip)
    clip.deadline = null
    if (seconds >= clip.buffer.duration) return
    const node = context.createBufferSource()
    node.buffer = clip.buffer
    node.playbackRate.value = rate
    node.connect(context.destination)
    node.onended = () => {
      node.disconnect()
      if (clip.node === node) clip.node = null
    }
    node.start(0, Math.max(0, seconds))
    clip.node = node
  }
  async function playBuffer(wav, {cue, offset, report}) {
    const clip = current = {step: typeof cue.key === 'number'}
    function fail() {
      if (current !== clip) return
      stop()
      report('预览器无法播放录音，请在浏览器中打开课件。')
    }
    clip.timer = setTimeout(fail, 4000)
    try {
      context ??= new AudioContext()
      const raw = atob(wav.slice(wav.indexOf(',') + 1))
      const bytes = Uint8Array.from(raw, ch => ch.charCodeAt(0))
      const [buffer] = await Promise.all([context.decodeAudioData(bytes.buffer), context.resume()])
      if (current !== clip) return
      clearTimeout(clip.timer)
      clip.buffer = buffer
      seek(offset())
      useBuffers = true
      report('')
    } catch {
      fail()
    }
  }
  return {
    start(args) {
      stop()
      const wav = args.clips?.[args.cue.key]
      if (useBuffers && typeof wav === 'string' && wav.startsWith('data:audio/wav;base64,')) {
        return playBuffer(wav, args)
      }
      return media.start(args)
    },
    stop, seek,
    setSpeed(speed) {
      rate = speed
      media.setSpeed(speed)
      if (current?.node) current.node.playbackRate.value = speed
    },
    holdAtBoundary(now) {
      if (!current) return media.holdAtBoundary(now)
      if (!current.step || !current.node) return false
      current.deadline ??= now + 2000
      return now < current.deadline
    },
    resetFailure: media.resetFailure,
    get waiting() { return current ? !current.buffer : media.waiting }
  }
}

// Restrict the alternate path to embedded recordings. The media player
// releases its Audio element and invalidates pending events before handoff.
export function installEmbeddedAudio(html) {
  const factory = 'function rb(){let u,r,o=1,s=!1;'
  const failure = 'f(),_&&Or(x)&&(s=!0);const R=Rr(x)?null:ib(E.line,o)'
  for (const marker of [factory, failure]) {
    if (html.split(marker).length !== 2) throw Error('Unexpected offline narration build')
  }
  return html.replace(factory, () =>
    withEmbeddedAudio.toString() + '\nfunction rb(){return withEmbeddedAudio(createMediaNarration)}' +
    'function createMediaNarration(onWavFailure){let u,r,o=1,s=!1;'
  ).replace(failure, () =>
    'f();if(_&&Rr(x))return onWavFailure(x,{cue:E,offset:N,report:M});_&&Or(x)&&(s=!0);const R=Rr(x)?null:ib(E.line,o)')
}
