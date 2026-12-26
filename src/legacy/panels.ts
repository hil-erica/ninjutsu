import { JSFrame, type Frame } from 'jsframe.js'
import type { Workspace } from '../app/workspace'
import type { Operation } from '../protocol/v1/operations'
import type { Destination } from '../ui/recipient'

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
  notices: string[]
  toggle: (id: string) => void
  display?: MediaStreamTrack
  share: () => void
  send: (op: Operation) => boolean
}

// Only this adapter knows JSFrame. No credentials or raw session objects cross the panel boundary.
export function bindPanels(current: () => Workspace | undefined) {
  const manager = new JSFrame()
  const frames = new Map<string, { frame: Frame; body?: HTMLElement }>()

  function refresh() {
    const app = current()
    if (!app) {
      for (const { frame, body } of frames.values()) {
        if (!body || body.ownerDocument.defaultView?.frameElement) frame.closeFrame()
      }
      frames.clear()
      return
    }
    const state: PanelState = {
      user: app.settings.user, contacts: [...app.settings.contacts], peers: app.peers,
      choices: app.recipients.map(({ name, generation }) => ({ name, generation })),
      destination: app.destination, choose: id => app.choose(id),
      chat: app.chat.slice(), notices: [
        app.settings.live ? 'SkyWay ｜ ' + app.endpoint.session.state : 'ローカル確認 ｜ 外部サービス未接続',
        ...app.notices,
      ],
      toggle: id => { void app.toggle(id) },
      display: app.media.inputs.get('display')?.track,
      share: () => { if (current() === app) document.getElementById('share-screen')?.click() },
      send: op => app.send(op),
    }
    for (const panel of frames.values()) {
      if (panel.body?.ownerDocument.defaultView?.frameElement) {
        panel.body.dispatchEvent(new CustomEvent('ninjutsu:state', { detail: state }))
      }
    }
  }

  function open(name: keyof typeof panels) {
    const [title, path] = panels[name]
    const old = frames.get(name)
    if (old && (!old.body || old.body.ownerDocument.defaultView?.frameElement)) old.frame.closeFrame()
    const width = Math.min(550, window.innerWidth - 16)
    const height = Math.max(180, Math.min(520, window.innerHeight - 90))
    const frame = manager.create({
      title, url: './' + path, width, height,
      left: Math.max(8, (window.innerWidth - width) / 2), top: 70,
      urlLoaded(panel) {
        const entry = frames.get(name)
        if (!entry || entry.frame !== panel) return
        entry.body = panel.$('body') ?? undefined
        refresh()
      },
    })
    frames.set(name, { frame })
    frame.show()
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const name = button.dataset.panel as keyof typeof panels
    button.onclick = () => open(name)
  }
  return refresh
}
