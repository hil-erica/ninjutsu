import { type bindMessage, onLanguage, t } from '../i18n'
import { element, select } from './dom'

// These streams are temporary and never enter a Room, recorder or media socket.
export function bindAudioTest(status: ReturnType<typeof bindMessage>) {
  const mic = element<HTMLButtonElement>('mic_test')
  const speaker = element<HTMLButtonElement>('speaker_test')
  const meter = element<HTMLMeterElement>('mic_bar')
  const level = element('mic_db')
  const clip = element('mic_clip')
  const sound = new Audio()
  let input: MediaStream | undefined
  let context: AudioContext | undefined
  let animation = 0
  let generation = 0
  let testing = false

  onLanguage(() => { mic.textContent = testing ? t('テスト停止') : t('マイクテスト') })

  function stop() {
    generation++
    testing = false
    cancelAnimationFrame(animation)
    sound.pause()
    input?.getTracks().forEach(t => t.stop())
    input = undefined
    void context?.close().catch(() => {})
    context = undefined
    mic.textContent = t('マイクテスト')
    meter.hidden = clip.hidden = true
    level.textContent = ''
  }

  mic.onclick = async () => {
    if (testing) { stop(); return }
    const id = select('mic_list').value
    if (id === 'none') { status('テストするマイクを選択してください。'); return }
    stop()
    testing = true
    const run = generation
    mic.textContent = t('テスト停止')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: {
        deviceId: id === 'default' ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: false,
        channelCount: { ideal: 2, min: 1 }, sampleRate: { ideal: 48000 },
      } })
      if (run !== generation) { stream.getTracks().forEach(t => t.stop()); return }
      input = stream
      context = new AudioContext()
      const analyser = context.createAnalyser()
      context.createMediaStreamSource(stream).connect(analyser)
      const samples = new Float32Array(analyser.fftSize)
      let clipped = -Infinity
      meter.hidden = false
      function measure() {
        analyser.getFloatTimeDomainData(samples)
        let sum = 0
        for (const sample of samples) {
          sum += sample * sample
          if (Math.abs(sample) >= 0.98) clipped = performance.now()
        }
        const rms = Math.sqrt(sum / samples.length)
        meter.value = rms
        level.textContent = Math.round(100 * rms) + '% · ' + (rms ? (20 * Math.log10(rms)).toFixed(1) : '−∞') + ' dBFS'
        clip.hidden = performance.now() - clipped > 500
        animation = requestAnimationFrame(measure)
      }
      measure()
    } catch {
      if (run !== generation) return
      stop()
      status('マイクを取得できません。権限と機器を確認してください。')
    }
  }
  speaker.onclick = async () => {
    stop()
    const run = generation
    sound.src = './sounds/チリン.mp3'
    try {
      const id = select('speaker_list').value || 'default'
      if (typeof sound.setSinkId === 'function') await sound.setSinkId(id)
      else if (id !== 'default') throw new Error('Unavailable output')
      if (run === generation) await sound.play()
    } catch { if (run === generation) status('テスト音を再生できません。出力先を確認してください。') }
  }
  for (const id of ['mic_list', 'speaker_list']) select(id).addEventListener('change', stop)
  for (const id of ['devices_button', 'permissions', 'resume']) element(id).addEventListener('click', stop)
  element('setup').addEventListener('submit', stop)
  element('setupModal').addEventListener('close', stop)
  window.addEventListener('pagehide', stop)
}
