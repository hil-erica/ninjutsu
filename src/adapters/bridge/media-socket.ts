import { makeRecorder, sameTracks, type Capture } from '../../media/capture'
import type { Setup } from '../../config/launch'

type Settings = Pick<Setup, 'mediaUrl' | 'localPort' | 'remotePort' | 'live' | 'streaming' | 'streamVp9'>

function streamRecorder(source: Capture, vp9: boolean) {
  if (!vp9) return makeRecorder(source)
  const audio = source.tracks.some(track => track.kind === 'audio')
  const mimeType = audio ? 'video/webm;codecs=vp9,opus' : 'video/webm;codecs=vp9'
  if (!MediaRecorder.isTypeSupported(mimeType)) throw new Error('VP9 is unavailable')
  return new MediaRecorder(new MediaStream(source.tracks), { mimeType })
}

interface Output {
  source: Capture
  port: number
  socket: WebSocket
  recorder?: MediaRecorder
  preparing?: AbortController
}

// Chrome may seed a new MediaRecorder with the last frame delivered before Start.
// Let a temporary muted player receive the cached frame and then an actual update.
// Fail closed on a frozen camera. Never stop the caller's shared source track.
function waitForVideo(source: Capture, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = new MediaStream(source.tracks.filter(track => track.kind === 'video'))
    let callback = 0
    let first: number | undefined
    const timeout = setTimeout(cancel, 12_000)
    function cleanup() {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      if (callback) video.cancelVideoFrameCallback(callback)
      video.pause()
      video.srcObject = null
    }
    function cancel() { cleanup(); reject(new Error('No fresh video')) }
    function frame(_time: number, metadata: VideoFrameCallbackMetadata) {
      if (first !== undefined && metadata.presentedFrames > first) {
        cleanup()
        resolve()
        return
      }
      first = metadata.presentedFrames
      callback = video.requestVideoFrameCallback(frame)
    }
    signal.addEventListener('abort', cancel, { once: true })
    if (typeof video.requestVideoFrameCallback !== 'function') { cancel(); return }
    callback = video.requestVideoFrameCallback(frame)
    void video.play().catch(cancel)
  })
}

// No application queue. Stop just this WebM stream rather than skipping binary chunks.
export const maxPendingBytes = 4 * 1024 * 1024
export class MediaSockets {
  private outputs = new Map<string, Output>()
  constructor(private settings: Settings, private update: (error?: string, port?: number) => void,
    private connect = (url: string) => new WebSocket(url), private create = streamRecorder,
    private prepare = waitForVideo) {}

  status(key: string) {
    const output = this.outputs.get(key)
    if (output) return { port: output.port, sending: !!output.recorder }
  }

  start(source: Capture) {
    if (!this.settings.live || !this.settings.streaming || !source.video || this.outputs.has(source.key)) return
    const { key } = source
    let port = source.remote ? this.settings.remotePort : this.settings.localPort
    const used = new Set([...this.outputs.values()].map(s => s.port))
    while (used.has(port)) port++
    if (!Number.isInteger(port) || port <= 0 || port > 65535) { this.update('空きポートがありません。'); return }
    try {
      const url = new URL(this.settings.mediaUrl)
      url.port = String(port)
      const socket = this.connect(url.href)
      const output: Output = { source, socket, port }
      this.outputs.set(key, output)
      const current = () => this.outputs.get(key) === output
      const fail = (message: string) => {
        if (!current()) return
        this.stop(key)
        this.update(message, port)
      }
      socket.onclose = socket.onerror = () => fail('配信接続が切れました。')
      socket.onopen = async () => {
        if (!current() || output.recorder || output.preparing) return
        const controller = output.preparing = new AbortController()
        try { await this.prepare(source, controller.signal) }
        catch { fail('新しい映像を確認できず配信を停止しました。'); return }
        if (!current()) return
        output.preparing = undefined
        if (socket.readyState !== 1) { fail('配信接続が切れました。'); return }
        try {
          const recorder = output.recorder = this.create(source, this.settings.streamVp9)
          recorder.onerror = recorder.onstop = () => fail('映像配信が停止しました。')
          recorder.ondataavailable = event => {
            if (!current() || !event.data.size) return
            if (socket.readyState !== 1) { fail('配信接続が切れました。'); return }
            if (socket.bufferedAmount + event.data.size > maxPendingBytes) {
              fail('送信待ちが上限に達したため配信を停止しました。')
              return
            }
            try { socket.send(event.data) } catch { fail('配信データを送信できません。') }
          }
          recorder.start(10)
          this.update()
        } catch { fail(this.settings.streamVp9 ? 'VP9 配信を開始できません。受信器とブラウザの対応を確認してください。' : '配信の開始に失敗しました。') }
      }
    } catch { this.update('配信先への接続に失敗しました。') }
  }

  sync(sources: Capture[]) {
    for (const [key, { source }] of this.outputs) {
      if (sources.some(item => sameTracks(item, source))) continue
      this.stop(key)
      this.update('映像または音声が変わったため、該当する配信を停止しました。')
    }
  }

  stop(key: string) {
    const output = this.outputs.get(key)
    if (!output) return
    this.outputs.delete(key)
    output.preparing?.abort()
    const { recorder, socket } = output
    socket.onclose = socket.onerror = socket.onopen = null
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
    socket.close()
  }

  dispose() { for (const key of this.outputs.keys()) this.stop(key) }
}
