import { noticeText, onLanguage, t } from '../i18n'
import { bindToolWindow } from '../ui/tool-window'
import { element } from '../ui/dom'
import type { Workspace } from '../app/workspace'
import type { Operation } from '../protocol/v1/operations'
import type { Destination } from '../ui/recipient'

const dateTime = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const panels = {
  contact: ['Contact / Chat', 'usercontact.html'],
  option: ['Option', 'option.html'],
  information: ['Information', 'information.html'],
  share: ['Screen sharing', 'sharingscreen.html'],
} as const

export interface PanelState extends Destination {
  user: string
  contacts: string[]
  peers: Workspace['peers']
  chat: string[]
  status: string
  notices: string[]
  toggle: (id: string) => void
  display?: MediaStreamTrack
  share: () => void
  send: (op: Operation) => boolean
}

// Lazily load the original helper pages in the same windows as native tools.
// No credentials or raw session objects cross the panel boundary.
export function bindPanels(current: () => Workspace | undefined, share: () => Promise<void>) {
  const frames = new Map<HTMLIFrameElement, (open: boolean) => void>()
  let openChat: () => void

  function refresh() {
    const app = current()
    if (!app) {
      for (const [frame, show] of frames) {
        show(false)
        frame.remove()
      }
      frames.clear()
      return
    }
    app.onChat = openChat
    if (!frames.size) return
    const status = app.settings.live ? app.label + ' ｜ ' + app.endpoint.session.state : t('ローカル確認 ｜ 外部サービス未接続')
    const state: PanelState = {
      user: app.settings.user, contacts: [...app.settings.contacts], peers: app.peers,
      live: app.settings.live, choices: app.choices.map(({ name, generation }) => ({ name, generation })),
      destination: app.destination, choose: id => app.choose(id),
      chat: app.chat.slice(), status, notices: [
        dateTime.format(app.phaseSince) + ' · ' + status,
        ...app.notices.map(({ at, message }) => dateTime.format(at) + ' · ' + noticeText(message)),
      ],
      toggle: id => { void app.toggle(id) },
      display: app.media.inputs.get('display')?.track,
      share: () => { if (current() === app) void share() },
      send: op => app.send(op),
    }
    for (const frame of frames.keys()) {
      if (frame.parentElement?.hidden) continue
      frame.contentDocument?.body?.dispatchEvent(new CustomEvent('ninjutsu:state', { detail: state }))
    }
  }

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const name = button.dataset.panel as keyof typeof panels
    const [title, path] = panels[name]
    const panel = document.createElement('section')
    panel.id = name + '-panel'
    panel.hidden = true
    panel.className = 'frame-panel'
    element('stage').append(panel)
    const frame = document.createElement('iframe')
    frame.src = './' + path
    let chatPending = false
    function selectChat() {
      const tab = frame.contentDocument?.getElementById('chattab-tab')
      if (tab && chatPending) { tab.click(); chatPending = false }
    }
    onLanguage(() => { frame.title = t(title) })
    frame.onload = () => {
      if (!frames.has(frame)) return
      selectChat()
      frame.contentDocument?.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !event.defaultPrevented) show(false)
      })
      refresh()
    }
    const show = bindToolWindow(button, panel, open => {
      if (open) {
        if (frame.isConnected) { refresh(); return }
        frames.set(frame, show)
        panel.append(frame)
      } else if (name !== 'contact' && name !== 'option') {
        // Contact drafts and custom buttons live only for the current session.
        // Release hidden video previews and stateless panels immediately.
        frames.delete(frame)
        frame.remove()
      }
    })
    if (name === 'contact') openChat = () => {
      chatPending = true
      show(true)
      selectChat()
    }
  }
  return refresh
}
