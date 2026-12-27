import type { Workspace } from '../app/workspace'
import { bindMicrophone } from './microphone'
import { element } from './dom'
import { bindToolWindow } from './tool-window'

// Audio playback and transmission belong to their tracks. Only the debug
// level meters need an analyser, and only while the controls are visible.
export function bindAudioPanel(current: () => Workspace | undefined) {
  const microphone = bindMicrophone(current)
  const trigger = element('audio-toggle')
  const dialog = element('audio-panel')
  const tracks = element('audio-tracks')
  const meters = new Map<HTMLMeterElement, { input: MediaStreamAudioSourceNode; analyser: AnalyserNode }>()
  const samples = new Float32Array(512)
  let context: AudioContext | undefined
  let timer: number | undefined

  function measure() {
    for (const [meter, { analyser }] of meters) {
      analyser.getFloatTimeDomainData(samples)
      let peak = 0
      for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
      meter.value = Math.min(1, peak * 5)
    }
  }

  function refresh() {
    microphone()
    trigger.hidden = !tracks.childElementCount
    if (trigger.hidden && !dialog.hidden) { show(false); return }
    if (dialog.hidden && !context) return
    for (const [meter, { input }] of meters) {
      if (!dialog.hidden && meter.isConnected) continue
      input.disconnect()
      meter.value = 0
      meters.delete(meter)
    }
    if (!dialog.hidden) {
      for (const meter of tracks.querySelectorAll('meter')) {
        if (meters.has(meter)) continue
        const stream = meter.closest('article')?.querySelector('audio')?.srcObject
        if (!(stream instanceof MediaStream) || !stream.getAudioTracks().length) continue
        context ??= new AudioContext()
        const input = context.createMediaStreamSource(stream)
        const analyser = context.createAnalyser()
        analyser.fftSize = samples.length
        input.connect(analyser)
        meters.set(meter, { input, analyser })
      }
    }
    if (meters.size) timer ??= window.setInterval(measure, 80)
    else if (context) {
      clearInterval(timer)
      timer = undefined
      void context.close().catch(() => {})
      context = undefined
    }
  }
  const show = bindToolWindow(trigger, dialog, open => {
    refresh()
    if (open) microphone(true)
    if (open) void context?.resume().catch(() => {})
  })
  return refresh
}
