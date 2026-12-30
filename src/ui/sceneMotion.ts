import {Quaternion} from 'three'
import {same,type Item,type Scene,type Vec} from '../protocol/v2/scene'

const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const near=(a:number[],b:number[])=>Math.hypot(a[0]!-b[0]!,a[1]!-b[1]!,a[2]!-b[2]!)<1.25
const key=(item:Item)=>item.target.kind+':'+item.target.id
const qa=new Quaternion(),qb=new Quaternion()
function rotate(a:number[],b:number[],out:number[],i:number,t:number){
  qa.fromArray(a,i).normalize().slerp(qb.fromArray(b,i).normalize(),t).toArray(out,i)
}

// A focus packet replaces just one Item. Leave the other timelines running.
// The output is private to WebGL. Hit commands still use the latest live IDs.
function transition(from:Item,to:Item){
  const point=to.point.slice() as Vec,bones=to.bones.slice()
  const out={...to,point,bones}
  const previous=new Map<number,number>()
  for(let i=0;i<from.bones.length;i+=4)previous.set(from.bones[i]!,i)
  const indices:number[]=[]
  for(let i=0;i<bones.length;i+=4){
    const j=previous.get(bones[i]!)
    if(j!==undefined)indices.push(i,j)
  }
  if(to.visual)out.visual={...to.visual,rotation:[...to.visual.rotation]}
  return {out,step(t:number){
    for(let k=0;k<3;k++)point[k]=mix(from.point[k]!,to.point[k]!,t)
    for(let i=0;i<indices.length;i+=2){
      const p=indices[i]!,q=indices[i+1]!
      for(let k=1;k<=3;k++)bones[p+k]=mix(from.bones[q+k]!,to.bones[p+k]!,t)
    }
    if(from.visual&&to.visual&&out.visual)
      rotate(from.visual.rotation,to.visual.rotation,out.visual.rotation,0,t)
  }}
}

type Track={source:Item;out:Item;start:number;duration:number;step?:(t:number)=>void}
export class SceneMotion {
  private tracks=new Map<string,Track>()
  private jobs:((now:number)=>boolean)[]=[]
  private scene?:Scene
  private last=0
  private robotStart=0
  reset(){
    this.tracks.clear()
    this.jobs=[]
    this.scene=undefined
    this.last=this.robotStart=0
  }
  get moving(){return this.jobs.length>0}
  sample(now:number){
    for(let i=this.jobs.length-1;i>=0;i--)if(!this.jobs[i]!(now))this.jobs.splice(i,1)
    return this.scene
  }
  push(s:Scene,now:number){
    if(this.scene && (this.scene.frame!==s.frame || this.scene.revision>=s.revision || now-this.last>250))this.reset()
    const prior=this.sample(now)
    const next=new Map<string,Track>()
    this.jobs=[]
    const items=s.items.map(item=>{
      const id=key(item),old=this.tracks.get(id)
      let track:Track={source:item,out:item,start:now,duration:0}
      if(old?.source===item)track=old
      else if(old && same(old.source.target,item.target) && now-old.start<250 && near(old.out.point,item.point)){
        track={source:item,start:now,duration:Math.min(110,Math.max(25,now-old.start)),...transition(old.out,item)}
      }
      next.set(id,track)
      if(track.step)this.jobs.push(time=>{
        const t=Math.min(1,Math.max(0,(time-track.start)/track.duration))
        track.step!(t)
        if(t===1)track.step=undefined
        return t<1
      })
      return track.out
    })
    this.tracks=next
    const duration=Math.min(100,Math.max(25,now-this.robotStart))
    const robots=s.robots?.map(robot=>{
      const old=prior?.robots?.find(r=>r.id===robot.id)
      if(!old)return robot
      const parts=new Map(old.parts.map(p=>[p.name,p.pose]))
      return {...robot,parts:robot.parts.map(part=>{
        const a=parts.get(part.name),b=part.pose
        if(!a||!near(a,b))return part
        const pose=b.slice()
        this.jobs.push(time=>{
          const t=Math.min(1,Math.max(0,(time-now)/duration))
          for(let i=0;i<3;i++)pose[i]=mix(a[i]!,b[i]!,t)
          rotate(a,b,pose,3,t)
          return t<1
        })
        return {...part,pose}
      })}
    })
    this.robotStart=this.last=now
    this.scene={...s,items,robots}
    return this.sample(now)!
  }
}
