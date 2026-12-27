import { bindV2 } from './v2'
import { bindMessage, t } from '../i18n'
import type { Workspace } from '../app/workspace'
import { element, input, select } from './dom'
import { renderRecipient } from './recipient'
import { bindPointer } from './pointer'
import { renderCommandStatus } from './command-status'
import { bindDrawings } from './drawings'

export function bindOperation(current: () => Workspace | undefined) {
  const renderV2 = bindV2()
  const target = select('target')
  const teleop = input('teleop')
  teleop.addEventListener('change', () => element('control-toggle').classList.toggle('enabled', teleop.checked))
  const canvas = element<HTMLCanvasElement>('preview')
  const call = element<HTMLButtonElement>('call')
  const simulate = element<HTMLButtonElement>('simulate-request')
  simulate.onclick = () => current()?.simulateRequest(target.value)
  const drawing = bindDrawings(canvas, 0)
  const sent = bindMessage(element('sent'))
  const ctx = canvas.getContext('2d')!
  let active: Workspace | undefined
  const { reset: cancel } = bindPointer(canvas, () => {
    const app = current()
    const peer = app?.endpoint.session.connections.find(s => s.memberId === target.value)
    if (!peer || !app) return
    return {
      remotepeerid: peer.name, trackid: 0, hand: select('hand').value,
      current: () => current() === app && target.value === peer.memberId && teleop.checked && app.endpoint.session.accepts(peer),
      send: op => { app.send(op) },
    }
  })

  function draw() {
    const app = current()
    if (!app || app.settings.live) return
    const peer = app.peers.find(p => p.id === target.value)
    const connected = peer?.state === 'connected'
    const allowed = connected && teleop.checked
    simulate.disabled = !connected
    drawing.update(app, app.recipients.find(s => s.memberId === target.value))
    call.textContent = connected ? 'Close' : 'Call'
    call.disabled = !peer?.unique || peer.state === 'pending'
    canvas.classList.toggle('enabled', allowed)
    ctx.fillStyle = '#142d43'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.lineWidth = 1
    ctx.strokeStyle = '#284559'
    for (let x = 0; x <= canvas.width; x += 40) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke()
    }
    for (let y = 0; y <= canvas.height; y += 40) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke()
    }
    ctx.textAlign = 'center'
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 25px sans-serif'
    ctx.fillText(t('模擬映像') + '  /  ' + (peer?.name ?? ''), 320, 160, 580)
    ctx.font = '18px sans-serif'
    ctx.fillStyle = '#95e7d0'
    ctx.fillText(!connected ? t('Call で接続') : allowed ? t('クリックして転送を確認') : t('映像操作 OFF'), 320, 205)
    simulate.hidden = app.settings.paired
    canvas.hidden = app.settings.paired && app.settings.user === 'robot'
    element('count').hidden = app.settings.paired
    element('count').textContent = t('模擬受信器への転送') + '　' +
      app.peers.map(p => p.name + ' ' + t('{n} 件', { n: app.count(p.id) })).join(' ／ ')
  }

  call.onclick = () => { cancel(); void current()?.toggle(target.value) }
  target.onchange = teleop.onchange = () => { cancel(); draw() }
  canvas.addEventListener('contextmenu', event => event.preventDefault())
  const face = select('face')
  face.onchange = () => {
    const value = face.value
    if (value === 'positive' || value === 'negative' || value === 'auto') {
      sent(current()?.send({ kind: 'face', face: value }) ? '送信済み・実機状態未確認' : '送信していません')
    }
    face.value = ''
  }
  const speech = element<HTMLFormElement>('speech')
  const field = element<HTMLTextAreaElement>('saytext')
  field.onkeydown = event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!event.repeat) speech.requestSubmit()
  }
  speech.onsubmit = event => {
    event.preventDefault()
    if (field.value.startsWith('debug=')) {
      current()?.debug(field.value.slice(6))
      field.value = ''
    } else if (field.value && current()?.send({ kind: 'say', text: field.value })) {
      field.value = ''
      sent('送信済み・実機状態未確認')
    } else sent('送信していません')
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    button.onclick = () => {
      const mode = button.dataset.mode === 'manual' ? 'manual' : 'auto'
      sent(current()?.send({ kind: 'mode', mode }) ? '指示送信済み・実機状態未確認' : '送信未確認')
    }
  }

  return () => {
    const app = current()
    if (active !== app) {
      active = app
      drawing.update()
      cancel()
      teleop.checked = !!app?.settings.teleop
      sent()
      field.value = ''
    }
    const recipients = app?.recipients ?? []
    renderV2(app)
    const peers = app?.choices.filter(p => app.destination === 'main' || app.destination === String(p.generation))
    const link = peers?.length === 1 ? app?.v2?.links.get(peers[0]!.generation) : undefined
    speech.hidden = !!app?.v2 && (!link?.control || !link.commands.includes('speech.say'))
    face.disabled = !!app?.v2 && (!link?.control || !link.commands.includes('emotion.set'))
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      b.disabled = !!app?.v2 && (!link?.control || !link.modes.includes(b.dataset.mode!))
    }
    renderCommandStatus(app?.commandStatus ?? [])
    element('operation').hidden = !app || app.settings.live || !app.peers.length
    element('control-toggle').classList.toggle('enabled', teleop.checked)
    element('drive-tools').hidden = !recipients.length
    element('connected-tools').hidden = !app
    if (app) for (const id of ['recipient', 'drive-recipient']) {
      renderRecipient(select(id), { live: app.settings.live, choices: app.choices, destination: app.destination, choose: id => app.choose(id) })
    }
    if (!app || app.settings.live) return
    const previous = target.value
    target.replaceChildren(...app.peers.map(p => new Option(p.name, p.id)))
    if (app.peers.some(peer => peer.id === previous)) target.value = previous
    draw()
  }
}
