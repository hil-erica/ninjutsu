import type { Item, Vec } from './scene'

// Kinect joint IDs. Radii are in metres and are shared by both picking paths.
const parts = [
  [0,1,.126],[1,2,.14],[2,3,.095],[5,12,.082],[18,22,.086],
  [5,6,.059],[6,7,.049],[7,8,.052],[12,13,.059],[13,14,.049],[14,15,.052],
  [18,19,.082],[19,20,.062],[20,21,.055],[22,23,.082],[23,24,.062],[24,25,.055],
] as const

export interface Capsule { a:Vec; b:Vec; radius:number }
export function capsules(item:Item):Capsule[] {
  if(item.target.kind!=='human')return []
  const joints=new Map<number,Vec>()
  const b=item.bones
  for(let i=0;i+3<b.length;i+=4)joints.set(b[i]!,[b[i+1]!,b[i+2]!,b[i+3]!])
  const out:Capsule[]=[]
  for(const [u,v,radius] of parts){
    const a=joints.get(u), b=joints.get(v)
    if(a && b && Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]) < .95) out.push({a,b,radius})
  }
  const head=joints.get(26)??item.point
  const neck=joints.get(3)
  if(neck && Math.hypot(head[0]-neck[0],head[1]-neck[1],head[2]-neck[2])<.45)
    out.push({a:neck,b:head,radius:.068})
  out.push({a:head,b:[head[0],head[1],head[2]+.055],radius:.107})
  return out
}
