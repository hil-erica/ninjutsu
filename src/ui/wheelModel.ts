import type {Link,V2Client} from '../protocol/v2/client'
import {Favorites,type Page,type Kind} from '../protocol/v2/catalog'
import {manualPresets,readActionSets,resolveSteps} from './actionSets'

export type Active = {hub:V2Client;link:Link}
export const pages = ['会話','案内','表情','カスタム']
export const directions = ['上','右上','右','右下','下','左下','左','左上']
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
    ...Array(8).fill(null),
  ]
}

// Never persist wire IDs, permissions, executable commands or a serialized catalogue.
export function decodeLayout(text:string|null):Layout {
  if(text===null)return defaults()
  const data:unknown=JSON.parse(text)
  if(!Array.isArray(data)||data.length!==32)throw Error('Invalid layout')
  return data.map(s=>{
    if(s===null)return null
    if(!s||typeof s.kind!=='string'||!Object.hasOwn(groups,s.kind)||
      typeof s.label!=='string'||!s.label||[...s.label].length>96||
      (s.alias!==undefined&&(typeof s.alias!=='string'||s.alias.length>18)))throw Error('Invalid slot')
    return {kind:s.kind,label:s.label,...(s.alias?{alias:s.alias}:{})}
  })
}
export function loadLayout(key:string){
  try{return {slots:decodeLayout(localStorage.getItem(key)),warning:''}}
  catch{return {slots:Array<Slot|null>(32).fill(null),warning:'割り当てを読み込めません。編集で初期配置に戻せます。'}}
}
export function direction(dx:number,dy:number){
  return (Math.round(Math.atan2(dx,-dy)*4/Math.PI)+8)%8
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
