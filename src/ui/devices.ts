import { restoreCameras } from '../config/devices'
import type { Preferences } from '../config/preferences'
import { element, select } from './dom'

function audioOptions(id: string, devices: MediaDeviceInfo[], saved: string) {
  const list = select(id)
  const options = devices.map((d, i) => new Option(d.label || 'Device ' + (i + 1), d.deviceId))
  if (!options.length) options.push(new Option('既定の機器', 'default'))
  if (id === 'mic_list') options.push(new Option('音声を送らない', 'none'))
  list.replaceChildren(...options)
  const match = options.find(option => option.text === saved || option.value === saved)
  if (match) match.selected = true
}

export function bindDevices(initial: Preferences) {
  const button = element<HTMLButtonElement>('devices_button')
  const status = element('device-status')
  const list = element('local_cameras')
  let cameras: ReturnType<typeof restoreCameras> | undefined
  audioOptions('mic_list', [], initial.mic)
  audioOptions('speaker_list', [], initial.speaker)
  function selection() {
    function label(id: string, saved: string) {
      const field = select(id)
      if (field.value === 'none') return 'none'
      return cameras ? field.selectedOptions[0]?.label ?? '' : saved
    }
    return {
      cameras: cameras ? cameras.filter(c => c.checked) : initial.cameras,
      mic: label('mic_list', initial.mic),
      speaker: label('speaker_list', initial.speaker),
    }
  }
  function render() {
    list.replaceChildren()
    cameras?.forEach((camera, index) => {
      const row = document.createElement('div')
      row.className = 'camera'
      const label = document.createElement('label')
      label.className = 'check'
      const toggle = document.createElement('input')
      toggle.type = 'checkbox'
      toggle.checked = camera.checked
      toggle.addEventListener('change', () => { camera.checked = toggle.checked })
      label.append(toggle, camera.label)
      const move = document.createElement('button')
      move.type = 'button'
      move.textContent = '↑ 上へ'
      move.disabled = index === 0
      move.addEventListener('click', () => {
        if (!cameras || !index) return
        cameras.splice(index, 1)
        cameras.splice(index - 1, 0, camera)
        render()
      })
      row.append(label, move)
      list.append(row)
    })
  }
  const permissions = element<HTMLButtonElement>('permissions')
  async function enumerate(requestPermission: boolean) {
    permissions.disabled = button.disabled = true
    try {
      if (requestPermission) {
        // Explicit permission check only. Never hold these temporary streams during Ready.
        for (const kind of ['audio', 'video']) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ [kind]: true })
            stream.getTracks().forEach(track => track.stop())
          } catch { /* A camera-only or audio-only configuration is valid. */ }
        }
      }
      const devices = await navigator.mediaDevices.enumerateDevices()
      const saved = selection()
      const ofKind = (kind: MediaDeviceKind) => devices.filter(d => d.kind === kind)
      audioOptions('mic_list', ofKind('audioinput'), saved.mic)
      audioOptions('speaker_list', ofKind('audiooutput'), saved.speaker)
      cameras = restoreCameras(ofKind('videoinput').map((device, i) => ({
        label: device.label || 'Camera ' + (i + 1), videoid: device.deviceId,
      })), saved.cameras)
      render()
      status.textContent = 'カメラ ' + cameras.length + ' 台。ブラウザで公開されている機器だけを表示します。'
    } catch {
      status.textContent = '機器一覧を取得できません。ブラウザの権限と接続先を確認してください。'
    } finally {
      permissions.disabled = button.disabled = false
    }
  }
  button.onclick = () => { void enumerate(false) }
  permissions.onclick = () => { void enumerate(true) }
  return selection
}
