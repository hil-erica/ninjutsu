import {same,type Scene,type Item} from './scene'

type WireItem=Item & {packedBones?:string}
export type ScenePayload=Omit<Scene,'until'|'items'> & {items:WireItem[]}

function unpack(item:WireItem):Item|undefined{
  if(item.packedBones===undefined)return item
  const {packedBones,...out}=item
  if(item.target.kind!=='human'||item.bones.length||item.visual||packedBones.length>300)return
  let bytes:string
  try{bytes=atob(packedBones)}catch{return}
  if(!bytes.length||bytes.length%7||bytes.length>224)return
  const data=new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer)
  let mask=0
  const bones:number[]=[]
  for(let i=0;i<bytes.length;i+=7){
    const id=data.getUint8(i)
    if(id>31||(mask&(1<<id)))return
    mask|=1<<id
    bones.push(id)
    for(let k=0;k<3;k++){
      const value=Math.round(item.point[k]!*1000)+data.getInt16(i+1+k*2,true)
      if(Math.abs(value)>1e9)return
      bones.push(value/1000)
    }
  }
  return {...out,bones}
}

// A missed full snapshot must never result in a mixed identity, extended
// freshness or reappearance of a target. The next full frame repairs the gap.
export function sceneFrame(previous:Scene|undefined,wire:ScenePayload,until:number,now:number){
  const old=previous && previous.frame===wire.frame && previous.until>now?previous:undefined
  if(until<=now||wire.revision<=(old?.revision??0))return
  const items:Item[]=[]
  for(const raw of wire.items){
    const item=unpack(raw)
    if(!item)return
    items.push(item)
  }
  if(wire.baseRevision!==undefined){
    if(!old || wire.baseRevision!==(old.baseRevision??old.revision) || items.length>1 ||
       wire.objectRevision!==undefined||wire.view||wire.camera)return
    const focus=items[0]
    if(focus && (focus.target.kind!=='human'||focus.visual))return
    const next:Scene={...old,revision:wire.revision,baseRevision:wire.baseRevision,
      robots:wire.robots??old.robots,items:old.items.map(item=>focus&&same(item.target,focus.target)?focus:item)}
    return next
  }
  let objectRevision=wire.objectRevision
  if(objectRevision!==undefined&&objectRevision!==wire.revision){
    if(objectRevision>wire.revision||items.some(i=>i.visual))return
    if(old?.objectRevision===objectRevision)items.unshift(...old.items.filter(i=>i.visual))
    else objectRevision=undefined // Complete object list is repeated periodically.
  }
  if(items.length>64)return
  return {...wire,items,until,objectRevision} as Scene
}
