import { bindMessage, onLanguage, t } from '../i18n'
import { parseContacts, validUrl, type Setup } from '../config/launch'
import { isResolution } from '../config/preferences'
import { initialPublications, UnityCaptureError } from '../media/sources'
import type { ActiveCamera } from '../media/camera-preview'
import { echoSelector } from './microphone'
import { bindDevices } from './devices'
import { bindAudioTest } from './audio-test'
import { element, input, select } from './dom'
import type { LiveProvider } from '../session/transport'
import { bindToolWindow } from './tool-window'

export type LiveSettings = Pick<Setup, 'answer' | 'autoConnect' | 'controlUrl' | 'mediaUrl' | 'externalUrl' |
  'streaming' | 'localPort' | 'remotePort' | 'streamVp9'>

export function bindSetup(
  initial: Setup, provider: LiveProvider, activeCamera: ActiveCamera,
  apply: (settings: LiveSettings) => void, onReady: (setup: Setup, previews?: Map<string, MediaStreamTrack>, key?: string) => Promise<void>,
) {
  const modal = element<HTMLDialogElement>('setupModal')
  const form = element<HTMLFormElement>('setup')
  const settings = element<HTMLDetailsElement>('settingModal')
  const feedback = bindMessage(element('feedback'))
  const deviceStatus = bindMessage(element('device-status'))
  deviceStatus('機器一覧を取得すると、この PC 内でカメラをプレビューします。')
  const devices = bindDevices(initial, deviceStatus, activeCamera, updateReady)
  bindAudioTest(deviceStatus)
  const echo = echoSelector('echocancelselector')
  input('myuserid').value = initial.user
  input('myroomid').value = initial.room
  input('remoteuserid').value = initial.contacts.join(';')
  input('appId').value = initial.appId
  input('apiKey').value = initial.apiKey
  select('webrtc_topology').value = initial.topology
  input('allow-turn').checked = initial.allowTurn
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
    field.setCustomValidity(valid || (external && !field.value) ? '' : t('URL の形式を確認してください。'))
    return valid
  }
  for (const id of ['socket_url', 'mediastream_socket_url', 'externalweb_url']) {
    input(id).oninput = () => validateUrl(id)
  }
  const external = element('external-panel')
  const trigger = element('open_externalweb')
  onLanguage(() => {
    trigger.setAttribute('aria-label', t('外部画面'))
    const frame = external.querySelector('iframe')
    if (frame) frame.title = t('外部画面')
  })
  const showExternal = bindToolWindow(trigger, external, visible => {
    if (!visible) external.querySelector('iframe')?.remove()
  })
  trigger.onclick = () => {
    if (!validateUrl('externalweb_url')) { feedback('外部画面の URL を確認してください。'); return }
    showExternal(false)
    if (resume.hidden) modal.append(external)
    else { resume.click(); element('stage').append(external) }
    const frame = document.createElement('iframe')
    frame.title = t('外部画面')
    frame.referrerPolicy = 'no-referrer'
    frame.sandbox.add('allow-scripts', 'allow-forms', 'allow-same-origin')
    frame.src = input('externalweb_url').value
    external.append(frame)
    showExternal(true)
  }
  form.addEventListener('invalid', event => {
    if (event.target instanceof Node && settings.contains(event.target)) settings.open = true
  }, true)
  const start = element<HTMLButtonElement>('step_button')
  const resume = element<HTMLButtonElement>('resume')
  resume.onclick = () => {
    if (busy) return
    devices.stop()
    modal.close()
  }
  const mode = select('connection-mode')
  const notice = element('notice')
  const liveMode = new Option('', provider.id)
  mode.add(liveMode)
  const lanMode = new Option('', 'lan')
  if (!initial.debugSide || initial.lan) mode.add(lanMode)
  input('lan-server').value = location.host
  if (initial.debugSide && initial.lan) mode.disabled = true
  if (provider.auth === 'none') {
    for (const id of ['appId', 'apiKey', 'show-key']) input(id).closest('label')!.hidden = true
  }
  element('test-provider').textContent = provider.label
  const pairMode = new Option('', 'pair')
  if (initial.paired) mode.add(pairMode)
  mode.value = initial.lan ? 'lan' : initial.live ? provider.id : initial.paired ? 'pair' : 'local'
  const testMedia = input('test-media')
  const physical = input('use-devices')
  let settingsOnly = false
  let busy = false
  let generation = 0
  const controls = form.querySelector<HTMLElement>('.sheet-body')!
  const normalLive = () => mode.value === provider.id && !initial.debugSide
  function updateReady() {
    element('device-choice').hidden = normalLive()
    start.disabled = busy || (!settingsOnly && normalLive() && (!devices.listed || devices.loading))
  }
  testMedia.checked = initial.testMedia
  physical.onchange = () => {
    if (physical.checked) {
      testMedia.checked = false
      devices.preview()
    } else devices.stop()
  }
  testMedia.onchange = () => {
    if (!testMedia.checked) return
    physical.checked = false
    devices.stop()
  }
  const service = provider.label
  function updateNotice() {
    updateReady()
    const lan = mode.value === 'lan'
    lanMode.text = t('LAN 直接接続')
    for (const id of ['appId', 'apiKey', 'show-key', 'allow-turn', 'webrtc_topology']) {
      element(id).closest('label')!.hidden = lan || provider.auth === 'none'
    }
    input('lan-key').closest('label')!.hidden = !lan || !!initial.debugSide
    input('lan-server').closest('label')!.hidden = !lan
    if (settingsOnly) {
      element('setupModalLabel').textContent = t('Settings')
      start.textContent = t('通話を維持して適用')
      return
    }
    liveMode.text = t('{service} 接続', { service })
    pairMode.text = t('2画面デバッグ')
    const debug = mode.value === provider.id && initial.debugSide
    element('test-media-row').hidden = !debug || !!initial.unityWindowId
    if (initial.unityWindowId) {
      mode.disabled = true
      element('device-settings').hidden = true
      element('setupModalLabel').textContent = 'MiracleHuman ｜ ' + (lan ? lanMode.text : provider.label)
      notice.textContent = t('Ready で MiracleHuman のウィンドウだけを映像として配信します。カメラ・マイク・システム音声は使用しません。')
      return
    }
    if (debug) {
      const role = debug === 'operator' ? t('操作者') : t('ロボット')
      element('setupModalLabel').textContent = role + ' ｜ ' + provider.label
      notice.textContent = t('両側で Ready を押すと、実際の {service} に入室し、操作者から初回の Call を行います。', { service }) +
        t('テスト映像・音声と実機器は切り替えられます。受信音声は最初ミュートです。') +
        (input('wsockautoconnect').checked ? ' ' + t('制御 WebSocket 自動接続 ON。') : '')
      return
    }
    element('setupModalLabel').textContent = t('Setup')
    notice.textContent = lan ? t('LAN 内で映像・音声と操作を直接送受信します。Room Key は設定された場合のみ入力します。')
      : mode.value === 'pair'
      ? t('同じ PC のもう一方の画面と操作データを交換します。{service}・制御 WebSocket は未接続です。', { service })
      : mode.value === provider.id
      ? t('Ready で実際の Room に参加します。自動接続が ON の場合は制御 WebSocket も開始します。試験用の接続先を確認してください。')
      : t('Remote user ID を指定して模擬端末と接続できます。外部には送信しません。')
  }
  mode.onchange = updateNotice
  input('wsockautoconnect').onchange = updateNotice
  onLanguage(() => {
    updateNotice()
    if (!resume.hidden && !settingsOnly) start.textContent = t('退出して再接続')
    for (const id of ['socket_url', 'mediastream_socket_url', 'externalweb_url']) {
      if (input(id).validity.customError) validateUrl(id)
    }
  })
  function liveSettings(): LiveSettings {
    return {
      answer: input('answerRequestBehavorSelect').checked, autoConnect: input('wsockautoconnect').checked,
      streaming: input('streaming2local').checked, streamVp9: input('stream-vp9').checked,
      controlUrl: input('socket_url').value, mediaUrl: input('mediastream_socket_url').value,
      externalUrl: input('externalweb_url').value,
      localPort: input('local_mediastream_socket_port').valueAsNumber,
      remotePort: input('remote_mediastream_socket_port').valueAsNumber,
    }
  }
  for (const id of ['wsockautoconnect', 'answerRequestBehavorSelect']) {
    input(id).addEventListener('change', () => {
      if (settingsOnly && form.checkValidity()) apply(liveSettings())
    })
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (start.disabled) return
    if (settingsOnly) { apply(liveSettings()); modal.close(); return }
    const lan = mode.value === 'lan'
    const live = lan || mode.value === provider.id
    if (!lan && live && provider.auth === 'app-key' && (!input('appId').value.trim() || !input('apiKey').value.trim())) {
      feedback('{service} 接続には Application ID と API Key が必要です。', { service })
      return
    }
    const topology = lan ? 'p2p' : select('webrtc_topology').value
    const resolution = select('camera_resolution').value
    if ((topology !== 'sfu' && topology !== 'p2p') || !isResolution(resolution)) return
    const user = input('myuserid').value.trim()
    const room = input('myroomid').value.trim()
    const useDevices = !initial.unityWindowId && (normalLive() || physical.checked)
    if (useDevices && devices.loading) {
      feedback('機器一覧の取得が完了してから Ready を押してください。')
      return
    }
    const debugSide = live && (!lan || initial.lan) ? initial.debugSide : undefined
    const contacts = parseContacts(input('remoteuserid').value)
    if (debugSide && !lan && (contacts.length !== 1 || contacts[0] === user || contacts[0] === '*')) {
      feedback('2画面の User ID は別々にし、相手の ID を 1 つ指定してください。')
      return
    }
    if (!user || !room || user === '*') {
      feedback('User ID と Room ID を入力してください。User ID の * は全員宛ての予約値です。')
      return
    }
    const run = generation
    controls.inert = busy = true
    updateReady()
    const take = useDevices ? await devices.waitForPreviews() : undefined
    if (run !== generation || !modal.open) return
    const selected = devices.selection()
    const setup: Setup = {
      lan, controlProtocol: lan ? 'v2' : initial.controlProtocol, mediaProtocol: lan ? 'v2' : initial.mediaProtocol,
      robotId: initial.robotId, robots: initial.robots, operators: initial.operators,
      cameraIds: initial.cameraIds, invalidProtocol: initial.invalidProtocol,
      ...selected, live, paired: mode.value === 'pair', topology, resolution, user, room, contacts,
      debugSide, unityWindowId: initial.unityWindowId,
      testMedia: !initial.unityWindowId && !!debugSide && testMedia.checked && !physical.checked,
      useDevices, allowTurn: input('allow-turn').checked,
      micId: select('mic_list').value || 'default', speakerId: select('speaker_list').value || 'default',
      echo: echo.read(), noise: input('noisesuppressionchkbox').checked,
      autoGain: input('autogainchkbox').checked, gain: input('micvolumeslider').valueAsNumber,
      appId: lan ? '' : input('appId').value, apiKey: lan ? '' : input('apiKey').value, delay: input('micdelayinput').valueAsNumber,
      teleop: input('teleopemodecheckbox').checked, micOn: input('mutecheckbox').checked,
      ...liveSettings(),
    }
    if (lan) {
      setup.allowTurn = false
      setup.robots = new Map()
      if (!initial.debugSide) {
        setup.robotId = ''
        setup.streaming = setup.autoConnect = false
        setup.teleop = true
      }
    }
    const limit = lan ? undefined : provider.publicationLimit
    const count = initialPublications(setup)
    if (live && limit !== undefined && count > limit) {
      controls.inert = busy = false
      updateReady()
      feedback('送信は制御データを含めて最大 {limit} 本です。現在の選択は {count} 本です。', { limit, count })
      return
    }
    input('show-key').checked = false
    input('apiKey').type = input('appId').type = 'password'
    const previews = take?.()
    devices.stop()
    showExternal(false)
    element('stage').append(external)
    feedback(live ? '入室中…' : undefined)
    try {
      await onReady(setup, previews, lan ? input('lan-key').value : undefined)
      input('lan-key').value = ''
      if (run === generation) modal.close()
    } catch (error) {
      if (run !== generation) return
      resume.hidden = true
      start.textContent = 'Ready'
      if (lan && error instanceof Error && /^LAN_[A-Z_]+$/.test(error.message)) feedback('LAN に接続できません（{code}）', {code: error.message})
      else if (error instanceof UnityCaptureError) feedback('MiracleHuman のウィンドウを確認できません。配布版を表示してランチャーから再起動してください。')
      else feedback('開始できませんでした。機器の選択・権限、認証情報と通信環境を確認してください。')
    } finally {
      previews?.forEach(track => track.stop())
      controls.inert = busy = false
      updateReady()
    }
  }
  function open(showSettings = false, editing = false) {
    generation++
    controls.inert = busy = false
    settingsOnly = showSettings
    if (!editing) devices.stop()
    mode.hidden = notice.hidden = element('identity-settings').hidden = element('device-settings').hidden = settingsOnly
    resume.hidden = !editing
    start.textContent = editing ? t('退出して再接続') : 'Ready'
    feedback(editing && !settingsOnly ? '再接続すると現在の通話と配信を終了します。' : undefined)
    updateNotice()
    settings.open = showSettings
    modal.showModal()
    if (editing && !settingsOnly) devices.showActive()
    if (showSettings) settings.scrollIntoView({ block: 'end' })
    else input('myuserid').focus()
  }
  element('settings').onclick = () => open(true, true)
  modal.addEventListener('cancel', event => event.preventDefault())
  modal.close()
  open()
  return { open, feedback, closeExternal: () => showExternal(false) }
}
