import type { Workspace } from '../app/workspace'
import type { Sender } from '../control/route'
import { isRecord } from '../protocol/v1/envelope'
import { input } from './dom'

function objects(value: unknown) { return Array.isArray(value) ? value.filter(isRecord) : [] }
function number(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : 0 }
function id(value: unknown) { return typeof value === 'string' || typeof value === 'number' ? String(value) : '' }

export function bindDrawings(surface: HTMLVideoElement | HTMLCanvasElement, trackid: number) {
  const frame = document.createElement('div')
  frame.className = 'frame'
  const canvas = document.createElement('canvas')
  const actions = document.createElement('div')
  actions.className = 'behaviors'
  surface.replaceWith(frame, actions)
  frame.append(surface, canvas)
  const ctx = canvas.getContext('2d')!
  let active: Record<string, unknown> | undefined
  const key = String(trackid)
  function draw() {
    const width = canvas.width = surface.clientWidth
    const height = canvas.height = surface.clientHeight
    if (!active || !width || !height) return
    ctx.font = 'bold 15px sans-serif'
    ctx.lineWidth = 2
    for (const point of objects(active.points)) {
      if (id(point.trackID) !== key) continue
      const x = number(point.xRatio) * width
      const y = number(point.yRatio) * height
      const selected = active.selected && active.currentpoint != null && id(active.currentpoint) === id(point.id)
      ctx.strokeStyle = selected ? '#ff493f' : point.type === 'human' ? '#32ff8b' : '#4bbfff'
      ctx.beginPath()
      if (point.type === 'squareobject') {
        const w = number(point.widthRatio) * width
        const h = number(point.heightRatio) * height
        ctx.rect(x - w / 2, y - h / 2, w, h)
      } else ctx.arc(x, y, Math.max(0, number(point.radiusRatio)) * width / 2, 0, 2 * Math.PI)
      ctx.stroke()
      const label = id(point.label) || id(point.id)
      ctx.strokeStyle = '#000'
      ctx.strokeText(label, x, y)
      ctx.fillStyle = '#fff'
      ctx.fillText(label, x, y)
    }
  }
  const resize = new ResizeObserver(draw)
  resize.observe(surface)
  let enabled = false
  function update(app?: Workspace, sender?: Sender) {
    const data = sender && app?.drawings.get(sender)
    const allowed = input('teleop').checked
    if (active === data && allowed === enabled) return
    active = data
    enabled = allowed
    draw()
    const open = new Set([...actions.querySelectorAll('details[open]')].map(el => el.getAttribute('data-point')))
    actions.replaceChildren()
    if (!app || !sender || !data || !allowed) return
    const menu = (info: Record<string, unknown>, pointid: string) => {
      const list = document.createElement('details')
      list.dataset.point = pointid
      list.open = open.has(pointid)
      const title = document.createElement('summary')
      title.textContent = pointid ? id(info.label) || pointid : '映像全体'
      list.append(title)
      for (const entry of objects(info.behaviorlist)) {
        const behaviordata = id(entry.id)
        if (!behaviordata) continue
        const button = document.createElement('button')
        button.textContent = id(entry.label) || behaviordata
        button.onclick = () => {
          if (!input('teleop').checked || !app.endpoint.session.accepts(sender) || app.drawings.get(sender) !== data) return
          const sent = app.send({ kind: 'behavior', target: { remotepeerid: sender.name, trackid }, pointid, behaviordata })
          if (sent && info.behaviorlistautoclose !== false) list.open = false
        }
        list.append(button)
      }
      if (list.childElementCount > 1) actions.append(list)
    }
    for (const point of objects(data.points)) if (id(point.trackID) === key && id(point.id)) menu(point, id(point.id))
    for (const track of objects(data.tracks)) if (id(track.track) === key) menu(track, '')
  }
  return { update, dispose: () => resize.disconnect() }
}
