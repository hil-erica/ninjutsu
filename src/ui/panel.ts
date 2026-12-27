import { bindLanguage, bindMessage, onLanguage, t } from '../i18n'
import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap/js/dist/tab'
import './panel.css'
import type { PanelState } from '../legacy/panels'
import { readButtons } from '../protocol/v1/buttons'
import { renderRecipient } from './recipient'
import { element, input, select } from './dom'

bindLanguage()
if (document.getElementById('sharedscreen_video')) window.opener?.postMessage('ninjutsu:display', location.origin)

let state: PanelState | undefined
function showLines(container: HTMLElement, lines: string[]) {
  container.replaceChildren(...lines.map(line => {
    const p = document.createElement('p')
    p.textContent = line
    return p
  }))
}

if (document.getElementById('contacttab')) {
  const removed = new Set<string>()
  const chatTarget = select('tochatselect')
  const prompt = new Option('', '')
  prompt.disabled = prompt.hidden = true
  chatTarget.add(prompt)
  const rows: Array<{ field: HTMLInputElement; refresh: () => void }> = []
  function addContact(value = '') {
    const row = document.createElement('div')
    row.className = 'input-group mb-2'
    const field = document.createElement('input')
    field.className = 'form-control'
    field.value = value
    const call = document.createElement('button')
    call.className = 'btn btn-outline-primary'
    const remove = document.createElement('button')
    remove.className = 'btn btn-outline-secondary'
    const status = document.createElement('span')
    status.className = 'input-group-text'
    const option = new Option(value, value)
    const refresh = () => {
      field.setAttribute('aria-label', t('Remote user ID'))
      const name = field.value.trim()
      if (option.selected && option.value !== name) prompt.selected = true
      option.text = option.value = name
      const peer = state?.peers.find(p => p.name === option.value)
      option.disabled = option.hidden = !option.value || option.value === '*'
      const connected = peer && peer.state !== 'closed' && peer.state !== 'failed'
      call.textContent = connected ? 'Close' : 'Call'
      field.readOnly = !!connected
      remove.hidden = !!connected
      remove.textContent = t('削除')
      call.disabled = !peer?.unique && !connected
      status.textContent = !peer ? t('未入室') : !peer.unique ? t('同名') : ({
        closed: t('待機'), connected: t('接続中'), partial: t('一部成功'), pending: t('購読中'), failed: t('失敗'),
      })[peer.state]
      call.onclick = () => { if (peer) state?.toggle(peer.id) }
    }
    field.oninput = refresh
    chatTarget.add(option)
    const contact = { field, refresh }
    rows.push(contact)
    remove.onclick = () => {
      if (field.readOnly) return
      if (option.value) removed.add(option.value)
      if (option.selected) prompt.selected = true
      option.remove()
      rows.splice(rows.indexOf(contact), 1)
      row.remove()
    }
    row.append(field, status, call, remove)
    element('accessible_list').append(row)
    refresh()
  }
  function updateContacts() {
    prompt.text = t('送信先を選択')
    if (state) element('myuserid').textContent = t('User ID') + ' · ' + state.user
    rows.forEach(row => row.refresh())
  }
  onLanguage(updateContacts)
  element('adduser').onclick = () => addContact()
  document.body.addEventListener('ninjutsu:state', event => {
    const first = !state
    state = (event as CustomEvent<PanelState>).detail
    if (first) state.contacts.forEach(name => addContact(name))
    for (const peer of state.peers) {
      if (peer.state !== 'closed' && peer.state !== 'failed') removed.delete(peer.name)
      if (!removed.has(peer.name) && !rows.some(r => r.field.value.trim() === peer.name)) addContact(peer.name)
    }
    updateContacts()
    showLines(element('chatresult'), state.chat)
  })
  element('chatinputbutton').onclick = () => {
    const field = input('chatinputtext')
    if (!field.value) return
    if (!chatTarget.value || chatTarget.selectedOptions[0]?.disabled) {
      element('chatresult').textContent = t('送信先を選んでください。')
      return
    }
    const recipient = chatTarget.selectedIndex > 0 ? chatTarget.value : undefined
    if (state?.send({ kind: 'chat', text: field.value, recipient })) field.value = ''
    else element('chatresult').textContent = t('未接続のため送信していません。')
  }
  input('chatinputtext').onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) element('chatinputbutton').click()
  }
} else {
  function refresh() {
    if (!state) return
    const log = document.getElementById('information-console')
    if (log) showLines(log, state.notices)
    const share = document.querySelector<HTMLButtonElement>('#getDisplayMediaBotton')
    if (share) {
      share.disabled = false
      share.textContent = state.display ? t('共有停止') : t('画面を共有')
      share.onclick = () => state?.share()
      const video = element<HTMLVideoElement>('main')
      const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
      if (state.display !== track) video.srcObject = state.display ? new MediaStream([state.display]) : null
      element('errorMsg').textContent = state.status
    }
    if (document.getElementById('recipient')) renderRecipient(select('recipient'), state)
  }
  onLanguage(refresh)
  document.body.addEventListener('ninjutsu:state', event => {
    state = (event as CustomEvent<PanelState>).detail
    refresh()
  })
}

if (document.getElementById('optionalcommands')) {
  const area = element('optionalbuttons')
  const status = document.createElement('p')
  area.after(status)
  const message = bindMessage(status)
  let buttons: ReturnType<typeof readButtons> = []
  function render() {
    area.replaceChildren(...buttons.map(button => {
      const node = document.createElement('button')
      node.className = 'btn btn-outline-primary btn-sm'
      node.textContent = button.label
      node.onclick = () => {
        message(state?.send({ kind: 'optional', button }) ? '送信済み・実機状態未確認' : '送信していません')
      }
      return node
    }))
  }
  function load(files: unknown[]) {
    buttons = readButtons(files)
    message()
    render()
  }
  input('optionalcommandfile').onchange = async () => {
    const files = [...(input('optionalcommandfile').files ?? [])]
    if (!files.length) return
    try { load(await Promise.all(files.map(async file => JSON.parse(await file.text())))) }
    catch { message('ボタン定義を確認してください。元の設定を維持します。') }
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-gesture]')) {
    let timer: number | undefined
    button.onclick = () => {
      if (!state?.send({ kind: 'gesture', gesture: button.dataset.gesture! })) return
      clearTimeout(timer)
      button.classList.add('sent')
      timer = window.setTimeout(() => button.classList.remove('sent'), 1000)
    }
  }
  input('attractiveness-input').onchange = () => {
    state?.send({ kind: 'interest', value: input('attractiveness-input').valueAsNumber / 10 })
  }
  element('emotionpics').onclick = event => {
    const { left, top, width, height } = element('emotionpics').getBoundingClientRect()
    const x = (event.clientX - left) / width, y = (event.clientY - top) / height
    if (!state?.send({ kind: 'emotion', arousal: 1 - y * 2, valence: x * 2 - 1 })) return
    const point = element('emotion-point')
    point.style.left = 100 * x + '%'
    point.style.top = 100 * y + '%'
    point.hidden = false
  }
}
