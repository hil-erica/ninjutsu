import type { Stream, Target } from './wire'
export type Vec = [number,number,number]
export interface Visual {
  name:string; shape:'CUBE'|'SPHERE'|'CYLINDER'; rotation:[number,number,number,number]
  scale:Vec; color:[number,number,number,number]; look:boolean; pointing:boolean
}
export interface RobotPose {id:string; parts:{name:string;pose:number[]}[]}
export type Item = {target:Exclude<Target,{kind:'image'}>; point:Vec; bones:number[]; visual?:Visual}
export type Camera = {frame:string;size:[number,number];k:[number,number,number,number];tf:number[];estimated:boolean}
export type View = {publicationId:string;size:[number,number];matrix:number[];stamp:number}
export type Scene = {revision:number;baseRevision?:number;objectRevision?:number;frame:string;sampledAt:number;items:Item[];robots?:RobotPose[];camera:Camera|null;view:View|null;until:number}
export type Project = (p:Vec)=>Vec|undefined
export function same(a:Item['target'],b?:Item['target']|null) {
  return a.kind===b?.kind && a.id===b.id && (a.kind==='object' || (b.kind==='human' && a.trackEpoch===b.trackEpoch))
}
function row(m:number[],i:number,p:Vec) {
  return m[i]!*p[0]+m[i+1]!*p[1]+m[i+2]!*p[2]+m[i+3]!
}
export function pinhole(cam:Camera):Project {
  const {tf,size:[w,h],k:[fx,fy,cx,cy]}=cam
  return p=>{
    const z=row(tf,8,p)
    if (z<=.01 || Math.min(w,h,fx,fy)<=0) return
    return [(fx*row(tf,0,p)/z+cx)/w,(fy*row(tf,4,p)/z+cy)/h,z]
  }
}
export function unity(view:View):Project {
  const m=view.matrix
  return p=>{
    const w=row(m,12,p)
    if(w<=.01 || Math.abs(row(m,8,p))>w) return
    return [row(m,0,p)/w,row(m,4,p)/w,w]
  }
}
export function matchVideo(v:View|null, pub:string,w:number,h:number,at:number) {
  return v && v.publicationId===pub && w>0 && h>0 && Math.abs(v.stamp-at)<250 &&
    Math.abs(w/h-v.size[0]/v.size[1])<.006
}
// One camera binding is explicit: the confirmed v2 stream's cameraId must
// equal the calibrated optical frame. Never project a virtual replay K on video.
export function cameraView(s:Scene,streams:Stream[],pub:string,w:number,h:number,at:number,hasCaptureTime:boolean) {
  if(s.view)return matchVideo(s.view,pub,w,h,at)?s.view:undefined
  const c=s.camera
  if(!c || c.estimated || !hasCaptureTime || Math.abs(s.sampledAt-at)>100 || !w || !h ||
     Math.abs(w/h-c.size[0]/c.size[1])>=.006 || !streams.some(t=>t.confirmed &&
       t.cameraId===c.frame && t.publicationId===pub && t.trackId===0 &&
       t.width===w && t.height===h))return
  return cameraMatrix(c,pub,s.sampledAt)
}
export function cameraMatrix(c:Camera,pub='sensor',stamp=0):View {
  const [fx,fy,cx,cy]=c.k, [width,height]=c.size
  const depth=c.tf.slice(8,12)
  const row=(i:number,f:number,p:number,size:number)=>depth.map((z,j)=>(f*c.tf[i+j]!+p*z)/size)
  const clip=[...depth]
  clip[3]=clip[3]!-.04
  return {publicationId:pub,size:c.size,stamp,
    matrix:[...row(0,fx,cx,width),...row(4,fy,cy,height),...clip,...depth]}
}

export type Spot={x:number;y:number;z:number;r:number;item:Item;end?:Vec;box?:[number,number]}
export function pick(spots:Spot[],x:number,y:number) {
  let top:Item|undefined,depth=Infinity
  for(const p of spots){
    const dx=x-p.x,dy=y-p.y
    const u=p.end?p.end[0]-p.x:0,v=p.end?p.end[1]-p.y:0
    const t=Math.min(1,Math.max(0,(dx*u+dy*v)/(u*u+v*v||1)))
    if(p.box?Math.abs(dx)>p.box[0]||Math.abs(dy)>p.box[1]:(dx-u*t)**2+(dy-v*t)**2>p.r*p.r)continue
    const z=p.z+(p.end?p.end[2]-p.z:0)*t
    if(z<depth){depth=z;top=p.item}
  }
  return top
}
