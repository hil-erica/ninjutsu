import type { Workspace } from '../app/workspace'
import { element, input, select } from './dom'
import { renderRecipient } from './recipient'
import { bindPointer } from './pointer'
import { bindDrawings } from './drawings'

export function bindOperation(current: () => Workspace | undefined) {
  const target = select('target')
  const teleop = input('teleop')
  const canvas = element<HTMLCanvasElement>('preview')
  const call = element<HTMLButtonElement>('call')
  const simulate = element<HTMLButtonElement>('simulate-request')
  simulate.onclick = () => current()?.simulateRequest(target.value)
  const drawing = bindDrawings(canvas, 0)
  const sent = element('sent')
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
    ctx.fillText('模擬映像  /  ' + (peer?.name ?? ''), 320, 160, 580)
    ctx.font = '18px sans-serif'
    ctx.fillStyle = '#95e7d0'
    ctx.fillText(!connected ? 'Call で接続' : allowed ? 'クリックして転送を確認' : '映像操作 OFF', 320, 205)
    element('count').textContent = '模擬受信器への転送　' +
      app.peers.map(p => p.name + ' ' + app.count(p.id) + ' 件').join(' ／ ')
  }

  call.onclick = () => { cancel(); void current()?.toggle(target.value) }
  target.onchange = teleop.onchange = () => { cancel(); draw() }
  canvas.addEventListener('contextmenu', event => event.preventDefault())
  const face = select('face')
  face.onchange = () => {
    const value = face.value
    if (value === 'positive' || value === 'negative' || value === 'auto') {
      sent.textContent = current()?.send({ kind: 'face', face: value }) ? '送信済み・実機状態未確認' : '送信していません'
    }
    face.value = ''
  }
  element('speech').onsubmit = event => {
    event.preventDefault()
    const field = input('saytext')
    if (field.value && !field.value.startsWith('debug=') && current()?.send({ kind: 'say', text: field.value })) {
      field.value = ''
      sent.textContent = '送信済み・実機状態未確認'
    } else sent.textContent = '送信していません'
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
    button.onclick = () => {
      const mode = button.dataset.mode === 'manual' ? 'manual' : 'auto'
      sent.textContent = current()?.send({ kind: 'mode', mode }) ? '指示送信済み・実機状態未確認' : '送信未確認'
    }
  }

  return () => {
    const app = current()
    if (active !== app) {
      active = app
      drawing.update()
      cancel()
      teleop.checked = !!app?.settings.teleop
      sent.textContent = input('saytext').value = ''
    }
    element('connected-tools').hidden = !app?.endpoint.session.connections.some(s => app.endpoint.session.accepts(s))
    element('operation').hidden = !app || app.settings.live || !app.peers.length
    if (app) renderRecipient(select('recipient'), {
      choices: app.recipients, destination: app.destination, choose: id => app.choose(id),
    })
    if (!app || app.settings.live) return
    const previous = target.value
    target.replaceChildren(...app.peers.map(p => new Option(p.name, p.id)))
    if (app.peers.some(peer => peer.id === previous)) target.value = previous
    draw()
  }
}
