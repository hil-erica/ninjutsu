import { makeRecorder, sameTracks, type Capture } from '../../media/capture'
import { mediaProtocol, encode, decode, fresh } from '../../protocol/v2/wire'
import type { Setup } from '../../config/launch'

type Settings = Pick<Setup, 'mediaUrl' | 'localPort' | 'remotePort' | 'live' | 'streaming' | 'streamVp9'> &
  Partial<Pick<Setup, 'robotId' | 'mediaProtocol' | 'cameraIds'>>

function streamRecorder(source: Capture, vp9: boolean, explicit = false) {
  if (!vp9 && !explicit) return makeRecorder(source)
  const audio = source.tracks.some(track => track.kind === 'audio')
  const mimeType = 'video/webm;codecs=' + (vp9 ? 'vp9' : 'vp8') + (audio ? ',opus' : '')
  if (!MediaRecorder.isTypeSupported(mimeType)) throw new Error('WebM codec unavailable')
  return new MediaRecorder(new MediaStream(source.tracks), { mimeType })
}

interface Output {
  source: Capture
  port: number
  socket?: WebSocket
  timer?: ReturnType<typeof setTimeout>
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
    private connect = (url: string, protocol?: string) => new WebSocket(url, protocol), private create = streamRecorder,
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
    const v2 = this.settings.mediaProtocol === 'v2'
    const robot = this.settings.robotId
    const trackId = source.trackId
    const cameraId = trackId === undefined ? undefined : source.remote
      ? 'operator_' + trackId : this.settings.cameraIds?.[trackId]
    if (v2) {
      if (!robot || !cameraId || !source.publicationId || trackId === undefined ||
          used.has(port + trackId)) { this.update('映像の送信先を特定できません。'); return }
      port += trackId
    } else while (used.has(port)) port++
    if (!Number.isInteger(port) || port <= 0 || port > 65535) { this.update('空きポートがありません。'); return }
    try {
      const url = new URL(this.settings.mediaUrl)
      url.port = String(port)
      const output: Output = { source, port }
      if (v2) {
        if (url.protocol !== 'wss:') throw new Error('v2 requires WSS')
        url.pathname = '/v2/media'
      }
      this.outputs.set(key, output)
      const current = () => this.outputs.get(key) === output
      const fail = (message: string) => {
        if (!current()) return
        this.stop(key)
        this.update(message, port)
      }
      const prepare = async () => {
        const controller = output.preparing = new AbortController()
        try { await this.prepare(source, controller.signal) }
        catch { fail('新しい映像を確認できず配信を停止しました。'); return false }
        output.preparing = undefined
        return current()
      }
      const open = () => {
        if (!current()) return
        let socket: WebSocket
        try { socket = output.socket = this.connect(url.href, v2 ? mediaProtocol : undefined) }
        catch { fail('配信先への接続に失敗しました。'); return }
        socket.onclose = socket.onerror = () => fail('配信接続が切れました。')
        if (v2) output.timer = setTimeout(() => fail('映像の開始応答がありません。'), 6000)
        socket.onopen = async () => {
          if (!current() || output.recorder || output.preparing) return
          if (!v2 && !(await prepare())) return
          if (socket.readyState !== 1) { fail('配信接続が切れました。'); return }
          try {
            const vp9 = this.settings.streamVp9
            const audio = source.tracks.some(t => t.kind === 'audio')
            const recorder = this.create(source, vp9, v2)
            let maxChunk = maxPendingBytes
            const begin = () => {
              clearTimeout(output.timer)
              output.recorder = recorder
              recorder.start(10)
              this.update()
            }
            recorder.onerror = recorder.onstop = () => fail('映像配信が停止しました。')
            recorder.ondataavailable = event => {
              if (!current() || !event.data.size) return
              if (socket.readyState !== 1) { fail('配信接続が切れました。'); return }
              if (event.data.size > maxChunk || socket.bufferedAmount + event.data.size > maxPendingBytes) {
                fail('送信待ちが上限に達したため配信を停止しました。')
                return
              }
              try { socket.send(event.data) } catch { fail('配信データを送信できません。') }
            }
            if (!v2) return begin()
            if (socket.protocol !== mediaProtocol || !robot) throw new Error('media protocol mismatch')
            const {width,height,frameRate} = source.tracks.find(t=>t.kind==='video')!.getSettings()
            const id = crypto.randomUUID(), streamId = crypto.randomUUID()
            socket.onmessage = event => {
              if (!current()) return
              const p = typeof event.data === 'string' && decode(event.data)
              if (!p || p.type !== 'media.ready' || !fresh(p) || p.from !== robot || p.to !== 'bridge' ||
                  p.seq !== 1 || p.replyTo !== id || p.sessionId !== streamId ||
                  p.payload.streamId !== streamId || output.recorder) {
                fail('映像の開始応答が一致しません。')
                return
              }
              maxChunk = Number(p.payload.maxChunkBytes)
              try { begin() } catch { fail('配信の開始に失敗しました。') }
            }
            clearTimeout(output.timer)
            output.timer = setTimeout(() => fail('映像の開始応答がありません。'), 3000)
            socket.send(encode({v:2,id,type:'media.open',from:'bridge',to:robot,seq:1,
              sessionId:streamId,timestamp:Date.now(),ttlMs:3000,payload:{cameraId,streamId,
                role:source.remote?'operator_camera':'robot_camera',publicationId:source.publicationId,
                trackId,container:'webm',codec:vp9?'vp9':'vp8',audio:audio?'opus':'none',
                width,height,fps:frameRate}}))
          } catch { fail(this.settings.streamVp9 ? 'VP9 配信を開始できません。受信器とブラウザの対応を確認してください。' : '配信の開始に失敗しました。') }
        }
      }
      if (v2) void prepare().then(ok => { if (ok) open() })
      else open()
    } catch { this.update('配信先への接続に失敗しました。') }
  }

  sync(sources: Capture[]) {
    for (const [key, { source }] of this.outputs) {
      if (sources.some(item => sameTracks(item, source) && item.publicationId === source.publicationId && item.trackId === source.trackId)) continue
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
    clearTimeout(output.timer)
    if (!socket) return
    socket.onmessage = socket.onclose = socket.onerror = socket.onopen = null
    if (recorder) {
      recorder.ondataavailable = recorder.onstop = recorder.onerror = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
    socket.close()
  }

  dispose() { for (const key of this.outputs.keys()) this.stop(key) }
}
