import { test, expect } from '@playwright/test'
import { build } from 'vite'
import type { MediaSockets } from '../../src/adapters/bridge/media-socket'

test('T13 | Chrome streams fresh WebM through an intercepted socket and stops on OFF', async ({ page, context, baseURL }) => {
  // Exercise the adapter in Chrome without exposing a test bridge or bypassing Ready in the application.
  const bundle = await build({ configFile: false, logLevel: 'silent', publicDir: false, build: {
    write: false, lib: { entry: 'src/adapters/bridge/media-socket.ts', formats: ['iife'], name: 'bridge' },
  } })
  const output = Array.isArray(bundle) ? bundle[0] : bundle
  if (!output || !('output' in output)) throw new Error('No browser test bundle')
  const chunks: Buffer[] = []
  const unexpected: string[] = []
  await context.route('**/*', route => {
    if (route.request().url().startsWith(baseURL!)) return route.continue()
    unexpected.push('unexpected request')
    return route.abort()
  })
  await context.routeWebSocket(/.*/, socket => {
    if (socket.url() !== 'ws://127.0.0.1:8100/') { unexpected.push('unexpected socket'); return socket.close() }
    socket.onMessage(message => {
      if (typeof message === 'string') unexpected.push('unexpected text')
      else chunks.push(message)
    })
  })
  await page.goto('kagebunshin.html')
  await page.addScriptTag({ content: output.output[0]!.code })
  const sender = await page.evaluateHandle(() => {
    const { MediaSockets } = (window as unknown as { bridge: { MediaSockets: typeof import('../../src/adapters/bridge/media-socket').MediaSockets } }).bridge
    const errors: string[] = []
    const media: MediaSockets = new MediaSockets({
      live: true, streaming: true, streamVp9: false, mediaUrl: 'ws://127.0.0.1', localPort: 8100, remotePort: 8200,
    }, message => { if (message) errors.push(message) })
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const stream = canvas.captureStream(25)
    let blue = false
    const timer = setInterval(() => {
      ctx.fillStyle = blue ? 'blue' : 'red'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
    }, 40)
    return {
      start() {
        blue = true
        ctx.fillStyle = 'blue'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        media.start({ file: 'test_0.webm', tracks: stream.getTracks(), remote: false, key: 'cam', video: true })
      },
      stop() { media.stop('cam'); return errors },
      cleanup() { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); media.dispose() },
    }
  })
  const waitFrames = () => page.evaluate(() => new Promise<void>(resolve => {
    let count = 0
    function frame() { if (++count >= 18) resolve(); else requestAnimationFrame(frame) }
    frame()
  }))
  await waitFrames()
  expect(chunks).toHaveLength(0)
  await sender.evaluate(s => s.start())
  await expect.poll(() => chunks.length).toBeGreaterThan(5)
  expect(await sender.evaluate(s => s.stop())).toEqual([])
  await waitFrames()
  const count = chunks.length
  await waitFrames()
  expect(chunks.length).toBe(count)
  await sender.evaluate(s => s.cleanup())
  const bytes = Buffer.concat(chunks)
  expect([...bytes.subarray(0, 4)]).toEqual([26, 69, 223, 163])
  const first = await page.evaluate(async data => {
    const video = document.createElement('video')
    video.muted = true
    video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'video/webm' }))
    await video.play()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(video, 0, 0)
    const [r, , b] = ctx.getImageData(10, 10, 1, 1).data
    URL.revokeObjectURL(video.src)
    return { red: r!, blue: b! }
  }, bytes.toString('base64'))
  expect(first.blue, JSON.stringify(first)).toBeGreaterThan(180)
  expect(first.red).toBeLessThan(60)
  expect(unexpected).toEqual([])
})
