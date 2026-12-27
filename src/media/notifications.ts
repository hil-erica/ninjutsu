import { jsonObject } from '../protocol/v1/envelope'

const sounds = new Map([
  ['newtype', 'ひらめく1'], ['info', 'チリン'], ['warning', '間抜け1'],
  ['queued', '警告音2'], ['request', '決定、ボタン押下39'], ['answer', '決定、ボタン押下22'], ['cancel', 'キャンセル4'],
])

export class Notifications {
  private active = new Map<string, HTMLAudioElement>()
  private fade?: ReturnType<typeof setInterval>

  constructor(private speakerId = 'default') {}

  receive(body: string) {
    if (!/^(?:sound|bgm)=/.test(body)) return
    const data = jsonObject(body.slice(body.indexOf('=') + 1))
    if (!data) return
    const volume = typeof data.soundVolume === 'number' && data.soundVolume >= 0 && data.soundVolume <= 1
      ? data.soundVolume : body.startsWith('bgm=') ? 0.7 : 1
    if (body.startsWith('sound=') && typeof data.soundType === 'string') {
      this.play(data.soundType, volume > 0 ? 10 ** ((volume - 1) * 2) : 0)
    } else if (body.startsWith('bgm=')) {
      clearInterval(this.fade)
      const audio = this.active.get('bgm') ?? new Audio('./sounds/VSQSE_0601_cafe_01.mp3')
      this.active.set('bgm', audio)
      if (data.use === false) { audio.pause(); audio.currentTime = 0; return }
      audio.loop = true
      const start = audio.paused ? 0 : audio.volume
      const target = volume > 0 ? 10 ** ((volume - 1) * 2) : 0
      audio.volume = start
      void audio.play().catch(() => {})
      const began = performance.now()
      this.fade = setInterval(() => {
        const progress = Math.min(1, (performance.now() - began) / 1000)
        audio.volume = start * (1 - progress) + target * progress
        if (progress === 1) clearInterval(this.fade)
      }, 50)
    }
  }

  play(kind: string, volume = 1) {
    const file = sounds.get(kind)
    if (!file) return
    const audio = this.active.get(kind) ?? new Audio('./sounds/' + file + '.mp3')
    this.active.set(kind, audio)
    audio.volume = volume
    audio.currentTime = 0
    const start = () => {
      if (this.active.get(kind) === audio) void audio.play().catch(() => {})
    }
    if (this.speakerId && this.speakerId !== 'default' && typeof audio.setSinkId === 'function' && audio.sinkId !== this.speakerId) {
      void audio.setSinkId(this.speakerId).then(start, start)
    } else start()
  }

  dispose() {
    clearInterval(this.fade)
    for (const audio of this.active.values()) audio.pause()
    this.active.clear()
  }
}
