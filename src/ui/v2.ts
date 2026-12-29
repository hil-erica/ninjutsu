import type { Workspace } from '../app/workspace'
import { element } from './dom'
import { sceneViewer } from './scene'
import { catalogUI } from './catalog'

export function bindV2() {
  const panel = document.createElement('section')
  panel.className = 'v2-controls'
  panel.hidden = true
  element('drive-tools').append(panel)
  panel.setAttribute('aria-label', 'v2 操作権とコマンド結果')
  let rendered = ''
  let current: Workspace | undefined

  const viewer = sceneViewer()
  const picker = catalogUI(()=>{ rendered = ''; refresh(current) })
  return refresh
  function refresh(app?: Workspace) {
    const hub = app?.v2
    picker.sync(hub)
    viewer.sync(hub)
    panel.hidden = !hub || !app?.recipients.length
    if (!app || !hub) { rendered=''; current=undefined; return }
    const snapshot = JSON.stringify([app.socketState, app.recipients.map(peer => {
      const l = hub.links.get(peer.generation)
      return [peer.generation, l?.session, l?.control, l?.grant, l?.command, l?.mode, l?.question?.id,
        l?.gestures,l?.modes,l?.commands,l?.ready,l?.dryRun,
        l?.catalog.current?.catalogId,!!l?.catalog.pending,l?.catalog.error,l?.playback?.id]
    })])
    if (app===current && rendered===snapshot) return
    current = app
    rendered = snapshot
    panel.replaceChildren()
    for (const peer of app.recipients) {
      const row = document.createElement('div')
      const l = hub.links.get(peer.generation)
      function button(text: string, fn: () => void) {
        const b = document.createElement('button')
        b.type = 'button'
        b.textContent = text
        b.onclick = fn
        row.append(b)
      }
      if (!hub.robot && !app.settings.robots.has(peer.name)) continue
      panel.append(row)
      row.append('v2 · '+peer.name+' ')
      if (hub.unknown.has(app.settings.robots.get(peer.name) ?? '')) row.append('前回の結果不明 · ')
      if (hub.robot) {
        row.append(hub.robot+' / '+app.socketState+' · '+peer.memberId)
        continue
      }
      if (!l) { button('接続',()=>hub.open(peer)); continue }
      row.append(l.robot+' · '+(l.dryRun?'DRY RUN · ':'')+l.mode+' · '+l.command+' ')
      if (!l.ready) continue
      button('状態更新',()=>hub.refresh(l))
      picker.row(row,hub,l)
      if (l.commands.includes('scene.subscribe') && l.control)
        button('2D・3DViewer',()=>viewer.open(hub,l))
      if (!l.control) {
        if (!l.shared && !l.grant) button('操作権を申請',()=>hub.acquire(l))
        button('切断',()=>{hub.detach(l,'close');refresh(app)})
        continue
      }
      if (l.shared) button('切断',()=>{hub.detach(l,'close');refresh(app)})
      else button('操作権を返却',()=>hub.release(l))
      // The standard Option and drive buttons already handle these four commands.
      if (l.commands.includes('gesture.play')) for (const name of l.gestures) {
        if (name !== 'nod' && name !== 'greeting') button(name,()=>hub.command(l,'gesture.play',{name}))
      }
      if (l.commands.includes('operation.mode.set') && l.modes.includes('semi-auto')) {
        button('半自動',()=>hub.command(l,'operation.mode.set',{mode:'semi-auto'}))
      }
      if (l.commands.includes('gaze.clear')) button('選択解除',()=>hub.command(l,'gaze.clear',{}))
      const q = l.question
      if (q) {
        row.append(q.label)
        for (const o of q.options) button(o.label,()=>hub.command(l,'dialog.answer',{choice:o.id},q.id))
        button('取消',()=>hub.command(l,'dialog.cancel',{},q.id))
      }
    }
  }
}
