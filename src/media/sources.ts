import type { Setup } from '../config/launch'
import type { Source } from '../protocol/v1/metadata'

export interface InputTrack {
  key: string
  source: Source
  track: MediaStreamTrack
  enabled: boolean
  previewIndex?: number
}

export interface Publisher {
  publish(input: InputTrack): Promise<() => Promise<void>>
}

export class MediaSources {
  readonly inputs = new Map<string, InputTrack>()
  private context?: AudioContext
  private processed?: MediaStream
  private gain?: GainNode
  private delay?: DelayNode
  private publisher?: Publisher
  private releases = new Map<string, () => Promise<void>>()
  private queue = Promise.resolve()
  private disposed = false

  constructor(private settings: Setup, private change: () => void, private failure: () => void) {}

  private add(key: string, source: Source, track: MediaStreamTrack, enabled = true) {
    if (this.disposed) { track.stop(); return }
    track.enabled = enabled
    const previewIndex = source.kind === 'camera' ? this.settings.cameras?.[source.track]?.previewIndex : undefined
    const input = { key, source, track, enabled, previewIndex }
    this.inputs.set(key, input)
    track.addEventListener('ended', () => {
      if (this.inputs.get(key) !== input) return
      void (key === 'display' ? this.stopShare() : this.remove(key)).catch(() => { /* reported by sync */ })
    }, { once: true })
  }

  async open(devices: Pick<MediaDevices, 'getUserMedia'>) {
    const { micId, micOn, cameras, resolution, echo, noise, autoGain } = this.settings
    try {
      if (micId !== 'none') {
        const audio = await devices.getUserMedia({ audio: {
          deviceId: micId === 'default' ? undefined : { exact: micId },
          channelCount: { ideal: 2, min: 1 }, sampleRate: { ideal: 48000 },
          echoCancellation: echo, noiseSuppression: noise, autoGainControl: autoGain,
        } })
        const track = audio.getAudioTracks()[0]
        if (!track) throw new Error('No audio track')
        this.add('mic', { kind: 'audio' }, track, micOn)
      }
      const height = Number(resolution)
      for (const [index, camera] of (cameras ?? []).entries()) {
        if (this.disposed) break
        const video = await devices.getUserMedia({ video: {
          deviceId: camera.videoid ? { exact: camera.videoid } : undefined,
          width: { min: 640, ideal: height * 16 / 9 }, height: { min: 360, ideal: height },
          aspectRatio: { ideal: 16 / 9 },
        } })
        const track = video.getVideoTracks()[0]
        if (!track) throw new Error('No camera track')
        this.add('camera-' + index, { kind: 'camera', track: index }, track)
      }
      this.change()
    } catch (error) {
      await this.dispose()
      throw error
    }
  }

  // Keep delay and volume local. The network publication uses a clone of the original track.
  recordingAudio() {
    const mic = this.inputs.get('mic')
    if (!mic) return
    if (!this.processed) {
      const context = this.context = new AudioContext()
      const input = context.createMediaStreamSource(new MediaStream([mic.track]))
      const delay = this.delay = context.createDelay(1)
      const gain = this.gain = context.createGain()
      const output = context.createMediaStreamDestination()
      input.connect(delay).connect(gain).connect(output)
      this.processed = output.stream
      this.adjust(this.settings.gain, this.settings.delay)
    }
    return this.processed.getAudioTracks()[0]
  }

  adjust(volume: number, seconds: number) {
    this.settings.gain = volume
    this.settings.delay = seconds
    if (this.gain) this.gain.gain.value = this.inputs.get('mic')?.enabled ? volume : 0
    if (this.delay) this.delay.delayTime.value = seconds
  }

  private sync() {
    const reconcile = async () => {
      const failures: unknown[] = []
      for (const [key, release] of this.releases) {
        if (!this.publisher || !this.inputs.get(key)?.enabled) {
          try { await release() } catch (error) { failures.push(error) }
          this.releases.delete(key)
        }
      }
      if (failures.length) throw new AggregateError(failures, 'Could not unpublish')
      if (!this.publisher) return
      for (const [key, input] of this.inputs) {
        if (!this.publisher || !input.enabled || this.releases.has(key)) continue
        const release = await this.publisher.publish(input)
        this.releases.set(key, release)
      }
    }
    const task = this.queue.then(reconcile)
    this.queue = task.catch(this.failure)
    return task
  }

  async attach(publisher: Publisher) {
    this.publisher = publisher
    await this.sync()
  }

  async detach() {
    this.publisher = undefined
    try { await this.sync() }
    finally { this.releases.clear() }
  }

  async enable(key: string, enabled: boolean) {
    const input = this.inputs.get(key)
    if (!input) return
    input.enabled = input.track.enabled = enabled
    this.adjust(this.settings.gain, this.settings.delay)
    this.change()
    await this.sync()
  }

  private async remove(key: string) {
    this.inputs.get(key)?.track.stop()
    this.inputs.delete(key)
    this.change()
    await this.sync()
  }

  async share(devices: Pick<MediaDevices, 'getDisplayMedia'>) {
    if (this.inputs.has('display') || this.disposed) return
    const stream = await devices.getDisplayMedia({ video: true, audio: true })
    const video = stream.getVideoTracks()[0]
    if (!video || this.disposed || this.inputs.has('display')) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    this.add('display', { kind: 'share_display' }, video)
    const audio = stream.getAudioTracks()[0]
    if (audio) this.add('display-audio', { kind: 'share_audio' }, audio)
    try { await this.sync(); this.change() }
    catch (error) { await this.stopShare(); throw error }
  }

  async stopShare() {
    await Promise.all([this.remove('display'), this.remove('display-audio')])
  }

  async dispose() {
    this.disposed = true
    for (const input of this.inputs.values()) input.track.stop()
    this.inputs.clear()
    this.processed?.getTracks().forEach(track => track.stop())
    await Promise.allSettled([this.context?.close(), this.detach()])
  }
}
