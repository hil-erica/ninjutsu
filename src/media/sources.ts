import type { Setup } from '../config/launch'
import type { Source } from '../protocol/v1/metadata'
import { createTestInput } from './test-input'

// Each live member publishes one control stream, regardless of peer count.
// A muted microphone retains its publication. "No audio" frees that slot.
export function initialPublications(settings: Omit<Setup, 'appId' | 'apiKey'>) {
  if (settings.unityWindowId) return 2 // control and a single video track
  const cameras = settings.testMedia ? 1 : settings.useDevices ? settings.cameras?.length ?? 0 : 0
  const mic = settings.testMedia || settings.useDevices && settings.micId !== 'none'
  return 1 + cameras + Number(mic)
}

export class UnityCaptureError extends Error {}

export class PublicationLimitError extends Error {
  constructor(readonly count: number, readonly limit: number) {
    super('Publication limit exceeded')
  }
}

export interface InputTrack {
  key: string
  source: Source
  track: MediaStreamTrack
  enabled: boolean
  previewIndex?: number
}

// A provider may swap an audio track without consuming another publication slot.
export type Release = (() => Promise<void>) & {
  publicationId?: string
  replaceAudio?: (track: MediaStreamTrack) => void
  setEnabled?: (enabled: boolean) => Promise<void>
}

export interface Publisher {
  publish(input: InputTrack): Promise<Release>
}

export class MediaSources {
  readonly inputs = new Map<string, InputTrack>()
  private context?: AudioContext
  private processed?: MediaStream
  private recordingSource?: MediaStreamAudioSourceNode
  private testInput?: ReturnType<typeof createTestInput>
  private gain?: GainNode
  private delay?: DelayNode
  private publisher?: Publisher
  publicationId(key: string) { return this.releases.get(key)?.publicationId }
  private releases = new Map<string, Release>()
  private queue = Promise.resolve()
  private disposed = false

  constructor(private settings: Omit<Setup, 'appId' | 'apiKey'>, private change: () => void,
    private failure: () => void, readonly publicationLimit?: number) {}

  get publicationCount() {
    return 1 + [...this.inputs.values()].filter(input => input.enabled || input.key === 'mic').length
  }

  private checkLimit(count: number) {
    if (this.publicationLimit !== undefined && count > this.publicationLimit) {
      throw new PublicationLimitError(count, this.publicationLimit)
    }
  }

  private add(key: string, source: Source, track: MediaStreamTrack, enabled = true) {
    if (this.disposed) { track.stop(); return }
    track.enabled = enabled
    const previewIndex = source.kind === 'camera' && this.settings.useDevices
      ? this.settings.cameras?.[source.track]?.previewIndex : undefined
    const input = { key, source, track, enabled, previewIndex }
    this.inputs.set(key, input)
    track.addEventListener('ended', () => {
      if (this.inputs.get(key) !== input) return
      void (key === 'display' ? this.stopShare() : this.remove(key)).catch(() => { /* reported by sync */ })
    }, { once: true })
  }

  // This camera is a window source, not a second screen-share publication.
  async openUnityWindow(devices: Pick<MediaDevices, 'getDisplayMedia'>, ended: () => void) {
    const id = this.settings.unityWindowId
    if (!id || this.settings.debugSide !== 'robot' || this.settings.controlProtocol !== 'v2' ||
        this.disposed || this.inputs.size) throw new UnityCaptureError()
    this.checkLimit(2)
    const options = {
      video: { displaySurface: 'window', frameRate: { ideal: 30, max: 30 } },
      audio: false, monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude',
    }
    let stream: MediaStream
    try { stream = await devices.getDisplayMedia(options) }
    catch { throw new UnityCaptureError() }
    const track = stream.getVideoTracks()[0]
    // Chromium on Windows returns window:<HWND>:<sub-id>. Reject tabs, monitors,
    // a different window with the same title, and unknown label formats before joining.
    if (this.disposed || this.inputs.size || stream.getTracks().length !== 1 || !track ||
        track.readyState !== 'live' || track.getSettings().displaySurface !== 'window' ||
        !/^window:[1-9][0-9]*:[0-9]+$/.test(track.label) || track.label.split(':')[1] !== id) {
      stream.getTracks().forEach(t => t.stop())
      throw new UnityCaptureError()
    }
    track.addEventListener('ended', () => { if (!this.disposed) ended() }, { once: true })
    this.add('camera-0', { kind: 'camera', track: 0 }, track)
    this.change()
  }

  openTest() {
    const { debugSide, user, micOn } = this.settings
    if (!debugSide || this.disposed) return
    this.checkLimit(initialPublications(this.settings))
    const input = this.testInput = createTestInput(user, debugSide)
    this.add('mic', { kind: 'audio' }, input.audio, micOn)
    this.add('camera-0', { kind: 'camera', track: 0 }, input.video)
    this.change()
  }

  async testTone() {
    if (this.inputs.get('mic')?.enabled) await this.testInput?.tone()
  }

  private async microphone(devices: Pick<MediaDevices, 'getUserMedia'>, micId: string, echo: Setup['echo']) {
    const audio = await devices.getUserMedia({ audio: {
      deviceId: micId === 'default' ? undefined : { exact: micId },
      channelCount: { ideal: 2, min: 1 }, sampleRate: { ideal: 48000 },
      echoCancellation: !!echo, ...(typeof echo === 'string' ? { echoCancellationType: echo } : {}),
      noiseSuppression: this.settings.noise, autoGainControl: this.settings.autoGain,
    } })
    const track = audio.getAudioTracks()[0]
    if (!track) throw new Error('No audio track')
    return track
  }

  async changeMicrophone(devices: Pick<MediaDevices, 'getUserMedia'>, micId: string, echo: Setup['echo']) {
    const old = this.inputs.get('mic')
    const publisher = this.publisher
    if (!old || this.testInput || !micId || micId === 'none' || this.disposed) throw new Error('No live microphone')
    // Never hold up muting, unpublishing or leaving while the permission prompt is open.
    const track = await this.microphone(devices, micId, echo)
    let source: MediaStreamAudioSourceNode | undefined
    try {
      await this.queue
      if (this.disposed || this.inputs.get('mic') !== old || this.publisher !== publisher || track.readyState === 'ended') {
        throw new Error('Stale microphone change')
      }
      track.enabled = old.enabled
      if (this.context && this.delay) {
        source = this.context.createMediaStreamSource(new MediaStream([track]))
      }
      const release = this.releases.get('mic')
      if (publisher) {
        if (!release?.replaceAudio) throw new Error('Cannot replace audio')
        release.replaceAudio(track)
      }
    } catch (error) {
      source?.disconnect()
      track.stop()
      throw error
    }
    if (source && this.delay) {
      this.recordingSource?.disconnect()
      source.connect(this.delay)
      this.recordingSource = source
    }
    this.add('mic', old.source, track, old.enabled)
    this.settings.micId = micId
    this.settings.echo = echo
    old.track.stop()
    this.change()
  }

  async open(devices: Pick<MediaDevices, 'getUserMedia'>, previews?: Map<string, MediaStreamTrack>) {
    const { micId, micOn, cameras, resolution, echo } = this.settings
    this.checkLimit(1 + (cameras?.length ?? 0) + Number(micId !== 'none'))
    try {
      if (micId !== 'none') this.add('mic', { kind: 'audio' }, await this.microphone(devices, micId, echo), micOn)
      const height = Number(resolution)
      for (const [index, camera] of (cameras ?? []).entries()) {
        if (this.disposed) break
        const preview = previews?.get(camera.videoid)
        if (preview?.readyState === 'live') {
          this.add('camera-' + index, { kind: 'camera', track: index }, preview)
          previews!.delete(camera.videoid)
          continue
        }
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
      const input = this.recordingSource = context.createMediaStreamSource(new MediaStream([mic.track]))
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
        const input = this.inputs.get(key)
        if (!this.publisher || !input || (!input.enabled && key !== 'mic')) {
          try { await release() } catch (error) { failures.push(error) }
          this.releases.delete(key)
        }
      }
      if (failures.length) throw new AggregateError(failures, 'Could not unpublish')
      if (!this.publisher) return
      for (const [key, input] of this.inputs) {
        if (!this.publisher || (!input.enabled && key !== 'mic') || this.releases.has(key)) continue
        const release = await this.publisher.publish(input)
        this.releases.set(key, release)
        if (key === 'mic' && !input.enabled) await release.setEnabled?.(false)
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
    if (key === 'mic') {
      if (input.enabled === enabled) return
      if (!enabled) input.enabled = input.track.enabled = false
      const task = this.queue.then(async () => {
        if (this.disposed || input !== this.inputs.get(key)) return
        await this.releases.get(key)?.setEnabled?.(enabled)
        input.enabled = input.track.enabled = enabled
      })
      this.queue = task.catch(this.failure)
      try { await task }
      finally {
        this.settings.micOn = input.enabled
        this.adjust(this.settings.gain, this.settings.delay)
        this.change()
      }
      return
    }
    if (enabled && !input.enabled) this.checkLimit(this.publicationCount + 1)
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
    this.checkLimit(this.publicationCount + 1)
    const stream = await devices.getDisplayMedia({ video: true, audio: true })
    const video = stream.getVideoTracks()[0]
    if (!video || this.disposed || this.inputs.has('display')) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    const audio = stream.getAudioTracks()[0]
    // The picker decides whether shared audio is present. Admit both tracks
    // together or release the entire new capture without touching the call.
    try { this.checkLimit(this.publicationCount + 1 + Number(!!audio)) }
    catch (error) { stream.getTracks().forEach(track => track.stop()); throw error }
    this.add('display', { kind: 'share_display' }, video)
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
    await Promise.allSettled([this.context?.close(), this.testInput?.close(), this.detach()])
    this.testInput = undefined
  }
}
