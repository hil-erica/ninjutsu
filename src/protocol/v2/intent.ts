import type { Operation, Point } from '../v1/operations'
import type { Link } from './client'
import type { Region, Target } from './wire'

export function viewport(width:number, height:number, videoWidth:number, videoHeight:number) {
  const scale = Math.min(width/videoWidth,height/videoHeight)
  const w = videoWidth*scale, h = videoHeight*scale
  return {w,h,left:(width-w)/2,top:(height-h)/2}
}

function inside(o: Region, x:number,y:number) {
  if (o.width <= 0 || o.height <= 0) return false
  const dx = Math.abs(x-o.x)*2/o.width, dy = Math.abs(y-o.y)*2/o.height
  return o.shape === 'rect' ? Math.max(dx,dy) <= 1 : dx*dx + dy*dy <= 1
}

function resolve(link: Link, point: Point, publication?:string): Target | undefined {
  const stream = link.streams.find(s => s.confirmed && s.publicationId === publication &&
    s.trackId === point.trackid)
  if (!stream) return
  const {w,h,left,top} = viewport(point.width,point.height,stream.width,stream.height)
  const x = (point.x-left)/w, y = (point.y-top)/h
  if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return
  const overlay = link.overlays.get(stream.streamId)
  if (!overlay || overlay.until <= Date.now()) return
  const selected = overlay.regions.find(o=>inside(o,x,y))
  if (selected?.target.kind === 'human') return selected.target
  return {kind:'image', cameraId:stream.cameraId, streamId:stream.streamId,x,y}
}

export function intent(l:Link, op:Operation, publication?:string):
    {type:string;payload:Record<string,unknown>} | undefined {
  switch (op.kind) {
    case 'gesture': {
      const name = op.gesture === 'nodding' ? 'nod' : op.gesture
      if (l.gestures.includes(name)) return {type:'gesture.play',payload:{name}}
      return
    }
    case 'mode':
      if (l.modes.includes(op.mode)) return {type:'operation.mode.set',payload:{mode:op.mode}}
      return
    case 'click': case 'double': case 'drag': {
      const target = resolve(l,op.point,publication)
      if (!target) return
      if (op.kind === 'click') return {type:'gaze.select',payload:{target}}
      if (op.kind === 'double') return {type:'hand.point',payload:{target,hand:op.hand}}
      if (l.drag) return {type:'hand.drag.update',payload:{dragId:l.drag,target}}
      l.drag = crypto.randomUUID()
      return {type:'hand.drag.start',payload:{dragId:l.drag,hand:op.hand,target}}
    }
    case 'dragEnd': {
      const dragId = l.drag
      l.drag = undefined
      if (dragId) return {type:'hand.drag.end',payload:{dragId}}
      return
    }
    case 'analog': {
      let dragId = l.analog.get(op.side)
      if (op.phase === 'Start') {
        dragId = crypto.randomUUID()
        l.analog.set(op.side,dragId)
        return {type:'hand.analog.start',payload:{dragId,side:op.side,hand:op.hand,x:op.position[0],y:op.position[1]}}
      }
      if (!dragId) return
      if (op.phase === 'Move') return {type:'hand.analog.update',payload:{dragId,x:op.position[0],y:op.position[1]}}
      l.analog.delete(op.side)
      return {type:'hand.analog.end',payload:{dragId}}
    }
    case 'behavior': {
      const s = l.streams.find(s=>s.trackId===op.target.trackid && s.confirmed && s.publicationId===publication)
      if (!s) return
      const overlay = l.overlays.get(s.streamId)
      if (!overlay || overlay.until <= Date.now()) return
      const item = overlay.regions.find(r=>r.id===op.pointid && r.actions.includes(op.behaviordata))
      if (item) return {type:'behavior.execute',payload:{actionId:op.behaviordata,target:item.target}}
      return
    }
    case 'say': return {type:'speech.say',payload:{text:op.text}}
    case 'face':
      if (op.face === 'auto') return
      return {type:'emotion.set',payload:{valence:op.face==='positive'?.5:-.2,
        arousal:op.face==='positive'?.5:-.3,dominance:0,durationMs:500}}
    case 'emotion': return {type:'emotion.set',payload:{valence:op.valence,arousal:op.arousal,dominance:0,durationMs:500}}
    case 'interest': return {type:'interest.set',payload:{value:op.value,durationMs:500}}
    default: return
  }
}
