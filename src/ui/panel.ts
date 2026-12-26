import 'bootstrap/dist/css/bootstrap.min.css'
import 'bootstrap/js/dist/tab'
import './panel.css'
import type { PanelState } from '../legacy/panels'
import { readButtons } from '../protocol/v1/buttons'
import { renderRecipient } from './recipient'
import { element, input, select } from './dom'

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
  const rows: Array<{ field: HTMLInputElement; refresh: () => void }> = []
  function addContact(value = '') {
    const row = document.createElement('div')
    row.className = 'input-group mb-2'
    const field = document.createElement('input')
    field.className = 'form-control'
    field.setAttribute('aria-label', 'Remote user ID')
    field.value = value
    const call = document.createElement('button')
    call.className = 'btn btn-outline-primary'
    const status = document.createElement('span')
    status.className = 'input-group-text'
    const option = new Option(value, value)
    const refresh = () => {
      option.text = option.value = field.value.trim()
      const peer = state?.peers.find(p => p.name === option.value)
      option.disabled = option.hidden = !option.value
      const connected = peer && peer.state !== 'closed' && peer.state !== 'failed'
      call.textContent = connected ? 'Close' : 'Call'
      field.readOnly = !!connected
      call.disabled = !peer?.unique && !connected
      status.textContent = !peer ? '未入室' : !peer.unique ? '同名' : ({
        closed: '待機', connected: '接続中', partial: '一部成功', pending: '購読中', failed: '失敗',
      })[peer.state]
      call.onclick = () => { if (peer) state?.toggle(peer.id) }
    }
    field.oninput = refresh
    select('tochatselect').add(option)
    rows.push({ field, refresh })
    row.append(field, status, call)
    element('accessible_list').append(row)
    refresh()
  }
  element('adduser').onclick = () => addContact()
  document.body.addEventListener('ninjutsu:state', event => {
    const first = !state
    state = (event as CustomEvent<PanelState>).detail
    element('myuserid').textContent = 'User ID · ' + state.user
    if (first) state.contacts.forEach(name => addContact(name))
    for (const peer of state.peers) {
      if (!rows.some(r => r.field.value.trim() === peer.name)) addContact(peer.name)
    }
    rows.forEach(row => row.refresh())
    showLines(element('chatresult'), state.chat)
  })
  element('chatinputbutton').onclick = () => {
    const field = input('chatinputtext')
    if (!field.value) return
    const list = select('tochatselect')
    const recipient = list.selectedIndex > 0 ? list.value : undefined
    if (state?.send({ kind: 'chat', text: field.value, recipient })) field.value = ''
    else element('chatresult').textContent = '未接続のため送信していません。'
  }
  input('chatinputtext').onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) element('chatinputbutton').click()
  }
} else {
  document.body.addEventListener('ninjutsu:state', event => {
    state = (event as CustomEvent<PanelState>).detail
    const log = document.getElementById('information-console')
    if (log) showLines(log, state.notices)
    const share = document.querySelector<HTMLButtonElement>('#getDisplayMediaBotton')
    if (share) {
      share.disabled = false
      share.textContent = state.display ? '共有停止' : '画面を共有'
      share.onclick = () => state?.share()
      const video = element<HTMLVideoElement>('main')
      const track = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
      if (state.display !== track) video.srcObject = state.display ? new MediaStream([state.display]) : null
      element('errorMsg').textContent = state.notices[0] ?? ''
    }
    if (document.getElementById('recipient')) renderRecipient(select('recipient'), state)
  })
}

if (document.getElementById('optionalcommands')) {
  const area = element('optionalbuttons')
  const status = document.createElement('p')
  area.after(status)
  function render(files: unknown[]) {
    const buttons = readButtons(files)
    area.replaceChildren(...buttons.map(button => {
      const node = document.createElement('button')
      node.className = 'btn btn-outline-primary btn-sm'
      node.textContent = button.label
      node.onclick = () => {
        status.textContent = state?.send({ kind: 'optional', button }) ? '送信済み・実機状態未確認' : '送信していません'
      }
      return node
    }))
    status.textContent = ''
  }
  void Promise.all(['kagebunshin_optionbuttons.json', 'kagebunshin_optionbuttons_gaze.json']
    .map(async file => (await fetch('./docs/' + file)).json()))
    .then(render).catch(() => { status.textContent = 'ボタン定義を読み込めません。' })
  input('optionalcommandfile').onchange = async () => {
    const files = [...(input('optionalcommandfile').files ?? [])]
    if (!files.length) return
    try { render(await Promise.all(files.map(async file => JSON.parse(await file.text())))) }
    catch { status.textContent = 'ボタン定義を確認してください。元の設定を維持します。' }
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-gesture]')) {
    button.onclick = () => { state?.send({ kind: 'gesture', gesture: button.dataset.gesture! }) }
  }
  input('attractiveness-input').onchange = () => {
    state?.send({ kind: 'interest', value: input('attractiveness-input').valueAsNumber / 10 })
  }
  element('emotionpics').onclick = event => {
    const { left, top, width, height } = element('emotionpics').getBoundingClientRect()
    state?.send({ kind: 'emotion', arousal: 1 - (event.clientY - top) / height * 2, valence: (event.clientX - left) / width * 2 - 1 })
  }
}
