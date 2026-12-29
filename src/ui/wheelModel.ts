import type {Link,V2Client} from '../protocol/v2/client'
import {Favorites,type Page,type Kind} from '../protocol/v2/catalog'
import {manualPresets,readActionSets,resolveSteps} from './actionSets'

export type Active = {hub:V2Client;link:Link}
export const pages = ['会話','案内','表情','カスタム']
export const directions = ['上','右上','右','右下','下','左下','左','左上']
// Stored ring-major. The first 32 positions are exactly the four original pages.
export const ringSize=directions.length*pages.length
export const pageSize=directions.length*2
export const slotIndex=(page:number,i:number)=>
  page*directions.length+i%directions.length+(i>=directions.length?ringSize:0)
export const slotName=(i:number)=>(i<directions.length?'内周 ':'外周 ')+directions[i%directions.length]
export const shortcut=(i:number)=>(i<directions.length?'':'⇧')+(i%directions.length+1)
export type Ref = {kind:Kind|'preset'|'set'|'face';label:string}
export type Slot = Ref & {alias?:string}
export type Layout = (Slot|null)[]
export type Choice = Ref & {title:string; run?:()=>boolean}
const faces = [
  ['fullsmile','笑顔'],['eye-open','開眼'],['eye-halfclose','半目'],['eye-close','閉眼'],['MoodBasedFACS','感情連動'],
] as const
export const groups = {motion:'モーション',action:'アクション',face:'表情',preset:'プリセット',set:'保存セット'}
export const wheelPrefix='ninjutsu.wheel.v1.'
export const keyFor = (robot:string,env:string)=>wheelPrefix+JSON.stringify([robot,env])
export const refKey = (r:Ref)=>r.kind+':'+r.label
const motion = (label:string,alias:string):Slot=>({kind:'motion',label,alias})
const action = (label:string,alias:string):Slot=>({kind:'action',label,alias})
const face = (label:string):Slot=>({kind:'face',label})
const preset = (label:string):Slot=>({kind:'preset',label})
export function defaults():Layout {
  const nod=motion('nod','うなずく'),base=action('bothhand_base','基本姿勢')
  return [
    nod,face('fullsmile'),preset('右手を上げる'),preset('右手を下ろす'),
    base,preset('お辞儀'),action('handsup','両手を上げる'),preset('左手を上げる'),
    nod,preset('右側に手を出す'),preset('右指差し'),preset('右手を差し出す'),
    base,preset('左手を差し出す'),preset('左指差し'),preset('左側に手を出す'),
    nod,face('fullsmile'),face('eye-open'),face('eye-halfclose'),
    base,face('eye-close'),face('MoodBasedFACS'),null,
    ...Array(directions.length+ringSize).fill(null),
  ]
}

// Preserve the original 32-slot format when no outer slots are assigned.
export function compactLayout(slots:Layout):Layout {
  return slots.slice(ringSize).some(Boolean)?slots:slots.slice(0,ringSize)
}
export function resetPage(slots:Layout,page:number){
  const initial=defaults()
  for(let i=0;i<pageSize;i++){
    const j=slotIndex(page,i)
    slots[j]=initial[j]!
  }
}

// Never persist wire IDs, permissions, executable commands or a serialized catalogue.
export function decodeSlots(data:unknown):Layout {
  if(!Array.isArray(data)||(data.length!==ringSize&&data.length!==2*ringSize))throw Error('Invalid layout')
  return data.map(s=>{
    if(s===null)return null
    if(!s||typeof s.kind!=='string'||!Object.hasOwn(groups,s.kind)||
      typeof s.label!=='string'||!s.label||[...s.label].length>96||
      (s.alias!==undefined&&(typeof s.alias!=='string'||s.alias.length>18)))throw Error('Invalid slot')
    return {kind:s.kind,label:s.label,...(s.alias?{alias:s.alias}:{})}
  })
}
export function decodeLayout(text:string|null):Layout {
  if(text===null)return defaults()
  const slots=decodeSlots(JSON.parse(text))
  if(slots.length===ringSize)slots.push(...Array(ringSize).fill(null))
  return slots
}
export function loadLayout(key:string){
  try{return {slots:decodeLayout(localStorage.getItem(key)),warning:''}}
  catch{return {slots:Array<Slot|null>(2*ringSize).fill(null),warning:'割り当てを読み込めません。編集で初期配置に戻せます。'}}
}
export const sectorAngle=2*Math.PI/directions.length
export const halfSector=sectorAngle/2-.012
export function direction(dx:number,dy:number){
  const position=Math.atan2(dx,-dy)/sectorAngle
  const index=Math.round(position)
  if(Math.abs(position-index)*sectorAngle>halfSector)return -1
  return (index+directions.length)%directions.length
}
// SVG coordinates, relative to the centre. Leave the gap between rings neutral.
export const dialSize=480
export const radii=[{inside:72,outside:155},{inside:161,outside:236}] as const
export function hitSlot(dx:number,dy:number){
  const r=Math.hypot(dx,dy)
  const ring=radii.findIndex(({inside,outside})=>r>=inside&&r<=outside)
  const dir=direction(dx,dy)
  return ring<0||dir<0?-1:dir+ring*directions.length
}
export function canSend({hub,link:l}:Active,page:Page){
  return !hub.robot&&hub.links.get(l.peer.generation)===l&&l.catalog.current===page&&
    !!l.ready&&!!l.control&&!l.dryRun&&!l.playback&&Date.now()<Math.min(l.until,l.expires)
}
export function choices({hub,link:l}:Active,page:Page,saved=readActionSets(l.robot,page.environment)){
  const map=new Map<string,Choice>()
  function add(c:Choice){map.set(refKey(c),c)}
  const play=l.commands.includes('catalog.play')
  for(const e of page.entries){
    const ready=play&&e.availability==='ready'
    add({kind:e.kind,label:e.label,title:e.label,run:ready?()=>hub.play(l,e):undefined})
  }
  for(const [label,title] of faces){
    add({kind:'face',label,title,run:l.commands.includes('face.play')?
      ()=>hub.command(l,'face.play',{face:label,speed:1,intensity:1}):undefined})
  }
  for(const kind of ['preset','set'] as const){
    const data=kind==='preset'?manualPresets(page):saved
    for(const s of data){
      const payload=resolveSteps(page,s.steps)
      const ready=play&&payload&&l.commands.includes('catalog.combine')
      add({kind,label:s.name,title:s.name,run:ready?()=>hub.command(l,'catalog.play',payload):undefined})
    }
  }
  return map
}
export function favoriteKeys(robot:string,env:string){
  return new Set(new Favorites(robot,env).items.map(refKey))
}
