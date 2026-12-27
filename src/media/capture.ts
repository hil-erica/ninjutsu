import type { Source } from '../protocol/v1/metadata'
import type { Sender } from '../control/route'

export interface Feed {
  key: string
  source: Source
  track: MediaStreamTrack
  sender?: Sender
  enabled?: boolean
  previewIndex?: number
}
export interface Capture {
  publicationId?: string
  trackId?: number
  key: string
  remote: boolean
  file: string
  tracks: MediaStreamTrack[]
  video: boolean
}

// Each normal camera gets the audio of its own publisher. Screen audio is never a microphone.
export function captureSources(feeds: Feed[], user: string, localAudio: () => MediaStreamTrack | undefined) {
  const sources: Capture[] = []
  const current = feeds.filter(f => f.enabled !== false && f.track.readyState !== 'ended')
  const hasVideo = new Set<Sender | undefined>()
  for (const { key, sender, track, source, previewIndex } of current) {
    if (source.kind !== 'camera') continue
    hasVideo.add(sender)
    const audio = sender ? current.find(f => f.sender === sender && f.source.kind === 'audio')?.track
      : current.some(f => !f.sender && f.source.kind === 'audio') ? localAudio() : undefined
    const number = sender ? source.track : previewIndex ?? source.track
    sources.push({ key, remote: !!sender, file: (sender?.name ?? user) + '_' + number + '.webm',
      tracks: audio ? [track, audio] : [track], video: true })
  }
  for (const { key, sender, track, source } of current) {
    if (source.kind !== 'audio' || hasVideo.has(sender)) continue
    const sound = sender ? track : localAudio()
    if (sound) sources.push({ key, remote: !!sender, file: (sender?.name ?? user) + '_audioonly_0.webm',
      tracks: [sound], video: false })
  }
  return sources
}

export function sameTracks(a: Capture, b?: Capture) {
  return !!b && a.key === b.key && a.tracks.length === b.tracks.length && a.tracks.every((t, i) => t === b.tracks[i])
}

export const makeRecorder = (source: Capture) => new MediaRecorder(new MediaStream(source.tracks))

export interface Recording { file: string; blob: Blob }

interface Segment { source: Capture; recorder: MediaRecorder }
export class RecordingBatch {
  private active = new Map<string, Segment>()
  private segments: Promise<Recording | undefined>[] = []
  private names = new Map<string, number>()
  private stopped = false

  constructor(private warn: (name: string) => void, private create = makeRecorder) {}

  sync(sources: Capture[]) {
    if (this.stopped) return
    for (const segment of this.active.values()) {
      if (!sources.some(s => sameTracks(segment.source, s))) this.end(segment)
    }
    for (const source of sources) {
      if (this.active.has(source.key)) continue
      const count = (this.names.get(source.file) ?? 0) + 1
      this.names.set(source.file, count)
      const file = count === 1 ? source.file : source.file.slice(0, -5) + '_' + count + '.webm'
      try {
        const recorder = this.create(source)
        const chunks: Blob[] = []
        const { promise, resolve } = Promise.withResolvers<Recording | undefined>()
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
        recorder.onerror = () => this.warn(file)
        // The last dataavailable is asynchronous even after state becomes inactive.
        recorder.onstop = () => {
          if (!chunks.length) this.warn(file)
          resolve(chunks.length ? { file, blob: new Blob(chunks, { type: recorder.mimeType || chunks[0]!.type }) } : undefined)
          chunks.length = 0
        }
        recorder.start(1000)
        this.segments.push(promise)
        this.active.set(source.key, { source, recorder })
      } catch { this.warn(file) }
    }
  }

  private end({ source, recorder }: Segment) {
    this.active.delete(source.key)
    if (recorder.state !== 'inactive') recorder.stop()
  }

  async finish() {
    this.stopped = true
    for (const segment of this.active.values()) this.end(segment)
    return (await Promise.all(this.segments)).filter(s => s !== undefined)
  }
}
