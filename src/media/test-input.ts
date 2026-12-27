// For the loopback SkyWay launcher only. These are normal MediaStreamTracks:
// they use the same publisher, codecs, subscriptions and renderers as real devices.
export function createTestInput(user: string, side: 'robot' | 'operator') {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 360
  const ctx = canvas.getContext('2d')!
  const stream = canvas.captureStream(15)
  const audio = new AudioContext()
  const destination = audio.createMediaStreamDestination()
  let frame = 0
  const start = performance.now()
  function draw() {
    const t = (performance.now() - start) / 1000
    ctx.fillStyle = side === 'robot' ? '#123b4a' : '#372b56'
    ctx.fillRect(0, 0, 640, 360)
    ctx.fillStyle = side === 'robot' ? '#55dfb5' : '#ffc67a'
    ctx.fillRect(0, 0, 640, 8)
    ctx.font = 'bold 21px sans-serif'
    ctx.fillText(side === 'robot' ? 'ROBOT' : 'OPERATOR', 35, 56)
    ctx.fillStyle = 'white'
    ctx.font = 'bold 46px sans-serif'
    ctx.fillText(user, 32, 145, 570)
    ctx.font = '25px monospace'
    ctx.fillText(t.toFixed(2) + ' s    #' + ++frame, 35, 192)
    ctx.fillStyle = '#ffffff35'
    ctx.fillRect(36, 280, 568, 2)
    ctx.beginPath()
    ctx.arc(320 - 282 * Math.cos(t * 1.7), 281, 18, 0, 2 * Math.PI)
    ctx.fillStyle = '#fff'
    ctx.fill()
  }
  draw()
  const timer = window.setInterval(draw, 1000 / 15)
  return {
    video: stream.getVideoTracks()[0]!,
    audio: destination.stream.getAudioTracks()[0]!,
    async tone() {
      await audio.resume()
      const source = audio.createOscillator()
      const level = audio.createGain()
      source.frequency.value = side === 'robot' ? 660 : 440
      const t = audio.currentTime
      level.gain.setValueAtTime(0, t)
      level.gain.linearRampToValueAtTime(.12, t + .01)
      level.gain.setValueAtTime(.12, t + .55)
      level.gain.linearRampToValueAtTime(0, t + .58)
      source.connect(level).connect(destination)
      source.onended = () => { source.disconnect(); level.disconnect() }
      source.start(t)
      source.stop(t + .6)
    },
    close() {
      clearInterval(timer)
      for (const track of [...stream.getTracks(), ...destination.stream.getTracks()]) track.stop()
      return audio.close()
    },
  }
}
