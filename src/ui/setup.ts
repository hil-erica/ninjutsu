import { parseContacts, validUrl, type Setup } from '../config/launch'
import { isResolution } from '../config/preferences'
import { bindDevices } from './devices'
import { bindAudioTest } from './audio-test'
import { element, input, select } from './dom'

export function bindSetup(initial: Setup, onReady: (setup: Setup) => Promise<void>) {
  const modal = element<HTMLDialogElement>('setupModal')
  const form = element<HTMLFormElement>('setup')
  const settings = element<HTMLDetailsElement>('settingModal')
  const feedback = element('feedback')
  const devices = bindDevices(initial)
  bindAudioTest()
  input('myuserid').value = initial.user
  input('myroomid').value = initial.room
  input('remoteuserid').value = initial.contacts.join(';')
  input('appId').value = initial.appId
  input('apiKey').value = initial.apiKey
  select('webrtc_topology').value = initial.topology
  select('camera_resolution').value = initial.resolution
  input('micdelayinput').value = String(initial.delay)
  input('teleopemodecheckbox').checked = initial.teleop
  input('answerRequestBehavorSelect').checked = initial.answer
  input('mutecheckbox').checked = initial.micOn
  input('wsockautoconnect').checked = initial.autoConnect
  input('streaming2local').checked = initial.streaming
  input('stream-vp9').checked = initial.streamVp9
  input('socket_url').value = initial.controlUrl
  input('mediastream_socket_url').value = initial.mediaUrl
  input('externalweb_url').value = initial.externalUrl
  input('local_mediastream_socket_port').value = String(initial.localPort)
  input('remote_mediastream_socket_port').value = String(initial.remotePort)
  input('show-key').onchange = () => {
    for (const id of ['appId', 'apiKey']) input(id).type = input('show-key').checked ? 'text' : 'password'
  }
  function validateUrl(id: string) {
    const field = input(id)
    const external = id === 'externalweb_url'
    const valid = validUrl(field.value, external ? ['https:', 'http:'] : ['ws:', 'wss:'])
    field.setCustomValidity(valid || (external && !field.value) ? '' : 'URL の形式を確認してください。')
    return valid
  }
  for (const id of ['socket_url', 'mediastream_socket_url', 'externalweb_url']) {
    input(id).oninput = () => validateUrl(id)
  }
  element('open_externalweb').onclick = () => {
    if (validateUrl('externalweb_url')) window.open(input('externalweb_url').value, '_blank', 'noopener,noreferrer')
    else feedback.textContent = '外部画面の URL を確認してください。'
  }
  form.addEventListener('invalid', event => {
    if (event.target instanceof Node && settings.contains(event.target)) settings.open = true
  }, true)
  const start = element<HTMLButtonElement>('step_button')
  const resume = element<HTMLButtonElement>('resume')
  resume.onclick = () => { if (!start.disabled) modal.close() }
  const mode = select('connection-mode')
  const notice = element('notice')
  const previewNotice = notice.textContent
  mode.value = initial.live ? 'skyway' : 'local'
  function updateNotice() {
    notice.textContent = mode.value === 'skyway'
      ? 'Ready で実際の Room に参加します。自動接続が ON の場合は制御 WebSocket も開始します。試験用の接続先を確認してください。'
      : previewNotice
  }
  mode.onchange = updateNotice
  updateNotice()
  form.onsubmit = async event => {
    event.preventDefault()
    if (start.disabled) return
    const live = mode.value === 'skyway'
    if (live && (!input('appId').value.trim() || !input('apiKey').value.trim())) {
      feedback.textContent = 'SkyWay 接続には Application ID と API Key が必要です。'
      return
    }
    const topology = select('webrtc_topology').value
    const resolution = select('camera_resolution').value
    if ((topology !== 'sfu' && topology !== 'p2p') || !isResolution(resolution)) return
    const user = input('myuserid').value.trim()
    const room = input('myroomid').value.trim()
    const selected = devices()
    if (!user || !room || user === '*') {
      feedback.textContent = 'User ID と Room ID を入力してください。User ID の * は全員宛ての予約値です。'
      return
    }
    if (topology === 'p2p' && (selected.cameras?.length ?? 0) > 3) {
      feedback.textContent = 'P2P ではカメラを 3 台までにしてください。'
      return
    }
    const setup: Setup = {
      ...selected, live, topology, resolution, user, room, contacts: parseContacts(input('remoteuserid').value),
      useDevices: input('use-devices').checked,
      micId: select('mic_list').value || 'default', speakerId: select('speaker_list').value || 'default',
      echo: input('echocancelselector').checked, noise: input('noisesuppressionchkbox').checked,
      autoGain: input('autogainchkbox').checked, gain: input('micvolumeslider').valueAsNumber,
      appId: input('appId').value, apiKey: input('apiKey').value, delay: input('micdelayinput').valueAsNumber,
      teleop: input('teleopemodecheckbox').checked, micOn: input('mutecheckbox').checked,
      answer: input('answerRequestBehavorSelect').checked, autoConnect: input('wsockautoconnect').checked,
      streaming: input('streaming2local').checked, streamVp9: input('stream-vp9').checked,
      controlUrl: input('socket_url').value,
      mediaUrl: input('mediastream_socket_url').value, externalUrl: input('externalweb_url').value,
      localPort: input('local_mediastream_socket_port').valueAsNumber,
      remotePort: input('remote_mediastream_socket_port').valueAsNumber,
    }
    input('show-key').checked = false
    input('apiKey').type = input('appId').type = 'password'
    start.disabled = true
    feedback.textContent = live ? '入室中…' : ''
    try {
      await onReady(setup)
      modal.close()
    } catch {
      resume.hidden = true
      start.textContent = 'Ready'
      feedback.textContent = '開始できませんでした。機器の選択・権限、認証情報と通信環境を確認してください。'
    } finally { start.disabled = false }
  }
  function open(showSettings = false, editing = false) {
    resume.hidden = !editing
    start.textContent = editing ? '退出して再接続' : 'Ready'
    feedback.textContent = editing ? '再接続すると現在の通話と配信を終了します。' : ''
    settings.open = showSettings
    modal.showModal()
    if (showSettings) settings.scrollIntoView({ block: 'end' })
    else input('myuserid').focus()
  }
  element('edit').onclick = () => open(false, true)
  element('settings').onclick = () => open(true, true)
  modal.addEventListener('cancel', event => event.preventDefault())
  modal.close()
  open()
  return open
}
