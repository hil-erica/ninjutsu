import { viewport } from '../protocol/v2/intent'
import { label as translate, t } from '../i18n'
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
  actions.className = 'behaviors track-actions'
  const labels = document.createElement('div')
  labels.className = 'behaviors point-actions'
  surface.replaceWith(frame, actions)
  frame.append(surface, canvas, labels)
  canvas.width = canvas.height = 0
  let active: Record<string, unknown> | undefined
  let simulated = false
  const display = (text: unknown) => simulated ? translate(id(text)) : id(text)
  const key = String(trackid)
  function draw() {
    // Avoid a full-resolution backing store on every idle camera.
    const points = objects(active?.points).filter(point => id(point.trackID) === key)
    if (!active || !points.length) {
      if (canvas.width || canvas.height) canvas.width = canvas.height = 0
      return
    }
    const width = surface.clientWidth, height = surface.clientHeight
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    if (!width || !height) return
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, width, height)
    ctx.lineWidth = 2
    for (const point of points) {
      const x = number(point.xRatio) * width
      const y = number(point.yRatio) * height
      const selected = active.selected && active.currentpoint != null && id(active.currentpoint) === id(point.id)
      ctx.strokeStyle = selected ? '#ff493f' : point.type === 'human' ? '#32ff8b' : '#4bbfff'
      ctx.beginPath()
      if (point.type === 'squareobject') {
        const w = number(point.widthRatio) * width
        const h = number(point.heightRatio) * height
        ctx.rect(x - w / 2, y - h / 2, w, h)
      } else if (point.type === 'ellipse') ctx.ellipse(x,y,number(point.widthRatio)*width/2,number(point.heightRatio)*height/2,0,0,2*Math.PI)
      else ctx.arc(x, y, Math.max(0, number(point.radiusRatio)) * width / 2, 0, 2 * Math.PI)
      ctx.stroke()
    }
  }
  const resize = new ResizeObserver(draw)
  resize.observe(surface)
  let enabled = false
  let language = ''
  let previousSender: Sender | undefined
  let signature = ''
  function position(node: HTMLElement, point: Record<string, unknown>) {
    const x = Math.min(1, Math.max(0, number(point.xRatio)))
    const y = Math.min(1, Math.max(0, number(point.yRatio)))
    // Grow towards the centre and keep the pointing target itself unobstructed.
    node.style.left = node.style.right = node.style.top = node.style.bottom = ''
    node.style[x > .5 ? 'right' : 'left'] = 'calc(' + ((x > .5 ? 1 - x : x) * 100) + '% + 4px)'
    if (y > .5) node.style.bottom = (1 - y) * 100 + '%'
    else node.style.top = 'max(var(--label-inset, 0px), ' + y * 100 + '%)'
  }
  function update(app?: Workspace, sender?: Sender, publication?: string) {
    let data = sender && app?.drawings.get(sender)
    let identity = ''
    if (app?.v2 && sender) {
      const l = app.v2.links.get(sender.generation)
      const stream = l?.streams.find(s=>s.confirmed && s.publicationId === publication && s.trackId === trackid)
      const overlay = stream && l?.overlays.get(stream.streamId)
      const w = surface.clientWidth, h = surface.clientHeight
      if (stream && overlay && overlay.until > Date.now() && w && h) {
        identity = JSON.stringify([stream.streamId,overlay.regions.map(r=>r.target)])
        const box = viewport(w,h,stream.width,stream.height)
        data = {points:overlay.regions.map(p=>({
          id:p.id,label:p.label,trackID:trackid,type:p.shape==='rect'?'squareobject':'ellipse',
          xRatio:(p.x*box.w+box.left)/w,yRatio:(p.y*box.h+box.top)/h,
          widthRatio:p.width*box.w/w,heightRatio:p.height*box.h/h,
          behaviorlist:p.actions.map(id=>({id,label:id})),behaviorlistautoclose:true,
        }))}
      }
    }
    const allowed = input('teleop').checked
    const lang = document.documentElement.lang
    if (active === data && allowed === enabled && language === lang) return
    language = lang
    simulated = !!app && !app.settings.live && !app.settings.paired
    active = data
    enabled = allowed
    draw()
    const points = objects(data?.points).filter(p => id(p.trackID) === key && (id(p.label) || id(p.id)))
    const tracks = objects(data?.tracks).filter(track => id(track.track) === key)
    const describe = (item: Record<string, unknown>) => [
      id(item.id), id(item.label), item.behaviorlistautoclose,
      objects(item.behaviorlist).map(entry => [id(entry.id), id(entry.label)]),
    ]
    const next = JSON.stringify([lang, allowed, identity, points.map(describe), tracks.map(describe)])
    // Position packets can arrive between pointerdown and click. Preserve the
    // exact buttons and their keyboard focus unless the available actions change.
    if (sender && previousSender === sender && next === signature) {
      points.forEach((point, index) => position(labels.children[index] as HTMLElement, point))
      return
    }
    previousSender = sender
    signature = next
    actions.replaceChildren()
    labels.replaceChildren()
    if (!app || !sender || !data) return
    const menu = (info: Record<string, unknown>, pointid: string) => {
      const list = document.createElement('details')
      list.dataset.point = pointid
      const title = document.createElement('summary')
      title.textContent = pointid ? display(info.label) || pointid : t('映像全体')
      list.append(title)
      if (!allowed) return
      for (const entry of objects(info.behaviorlist)) {
        const behaviordata = id(entry.id)
        if (!behaviordata) continue
        const button = document.createElement('button')
        button.textContent = display(entry.label) || behaviordata
        button.onclick = () => {
          if (!list.isConnected || !input('teleop').checked || !app.endpoint.session.accepts(sender) || (!app.v2 && app.drawings.get(sender) !== active)) return
          const sent = app.send({ kind: 'behavior', target: { remotepeerid: sender.name, trackid }, pointid, behaviordata },publication)
          if (sent && info.behaviorlistautoclose !== false) list.open = false
        }
        list.append(button)
      }
      if (list.childElementCount > 1) return list
    }
    for (const point of points) {
      const pointid = id(point.id)
      const label = display(point.label) || pointid
      const list = pointid ? menu(point, pointid) : undefined
      const node = list ?? document.createElement('span')
      if (!list) node.textContent = label
      node.title = label
      position(node, point)
      labels.append(node)
    }
    if (allowed) for (const track of tracks) {
      const list = menu(track, '')
      if (list) actions.append(list)
    }
  }
  return { update, dispose: () => resize.disconnect() }
}
