import {Favorites,type Favorite} from '../protocol/v2/catalog'
import {setsKey,setsPrefix,validTiming,type SetData} from './actionSets'
import {compactLayout,decodeSlots,defaults,keyFor,refKey,ringSize,wheelPrefix,type Layout} from './wheelModel'

const format='ninjutsu.actions'
export const maxProfileBytes=3*1024*1024
export type Scope={robot:string;environment:string}
export type Profile=Scope & {
  format:typeof format;version:1|2;wheel:Layout;favorites:Favorite[];sets:SetData[]
}
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
type Snapshot=Array<string|null>

function check(ok:unknown,message:string):asserts ok {
  if(!ok)throw Error(message)
}
function object(value:unknown,allowed:string[]):asserts value is Record<string,unknown>{
  check(value&&typeof value==='object'&&!Array.isArray(value)&&
    Object.keys(value).every(k=>allowed.includes(k)),'設定の項目が正しくありません。')
}
function token(value:unknown):value is string{
  return typeof value==='string'&&/^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,95}$/.test(value)
}
function text(value:unknown):value is string{
  return typeof value==='string'&&!!value.trim()&&!/[\u0000-\u001f\u007f]/.test(value)
}
function action(value:Record<string,unknown>):Favorite{
  const {kind,label}=value
  check((kind==='motion'||kind==='action')&&text(label)&&[...label].length<=96&&!/[;=/]/.test(label),
    '動作の種類または名前が正しくありません。')
  return {kind,label}
}
function readSets(data:unknown):SetData[]{
  check(Array.isArray(data)&&data.length<=32,'動作セットは32件までです。')
  const names=new Set<string>()
  return data.map(item=>{
    object(item,['name','steps'])
    const {name,steps}=item
    check(text(name)&&name.length<=48&&name.trim()===name&&!names.has(name),'セット名が不正または重複しています。')
    names.add(name)
    check(Array.isArray(steps)&&steps.length>=1&&steps.length<=8,'各セットには1〜8件の動作が必要です。')
    return {name,steps:steps.map((s:unknown)=>{
      object(s,['kind','label','speed','intensity','delayMs'])
      const {speed,intensity,delayMs}=s
      check(typeof speed==='number'&&typeof intensity==='number'&&typeof delayMs==='number','セットの再生設定が不正です。')
      const step={...action(s),speed,intensity,delayMs}
      check(validTiming(step),'速度・強度・開始遅延が範囲外です。')
      return step
    })}
  })
}

// Reconstruct each record from allowed fields. No session, URL, wire ID or command payload travels.
function validate(data:unknown):Profile{
  object(data,['format','version','robot','environment','wheel','favorites','sets'])
  const {robot,environment,wheel,favorites,version}=data
  check(data.format===format&&(version===1||version===2),'影分身の動作設定 JSON（バージョン1・2）を選んでください。')
  check(token(robot)&&token(environment),'機体名または環境名が不正です。')
  check(Array.isArray(wheel)&&wheel.length===ringSize*version,'ホイールの枠数がバージョンと一致しません。')
  for(const s of wheel){
    if(s===null)continue
    object(s,['kind','label','alias'])
    if(s.kind==='motion'||s.kind==='action')action(s)
    check(text(s.label)&&(s.alias===undefined||text(s.alias)),'ホイールの名前が正しくありません。')
  }
  let slots:Layout
  try{slots=decodeSlots(wheel)}catch{throw Error('ホイールの種類または名前の長さが不正です。')}
  check(Array.isArray(favorites)&&favorites.length<=4096,'登録済み動作は4096件までです。')
  const seen=new Set<string>()
  const saved=favorites.map((f:unknown)=>{
    object(f,['kind','label'])
    const entry=action(f),key=refKey(entry)
    check(!seen.has(key),'登録済みの動作が重複しています。')
    seen.add(key)
    return entry
  })
  return {format,version,robot,environment,wheel:slots,favorites:saved,sets:readSets(data.sets)}
}

export function parseProfile(raw:string,scope?:Scope){
  check(new TextEncoder().encode(raw).length<=maxProfileBytes,'3 MiB以下のJSONを選んでください。')
  let data:unknown
  try{data=JSON.parse(raw.replace(/^\uFEFF/,''))}catch{throw Error('JSONを読み取れません。ファイルを確認してください。')}
  const p=validate(data)
  check(!scope||(p.robot===scope.robot&&p.environment===scope.environment),
    '機体または環境が異なります。ファイルの対象は '+p.robot+' ／ '+p.environment+' です。')
  return p
}

function keys({robot,environment}:Scope){
  return [keyFor(robot,environment),Favorites.keyFor(robot,environment),setsKey(robot,environment)]
}

export function savedScopes(storage:Pick<Storage,'length'|'key'>):Scope[]{
  const scopes=new Map<string,Scope>()
  for(let i=0;i<storage.length;i++){
    const k=storage.key(i)
    if(!k)continue
    const prefix=[wheelPrefix,Favorites.prefix,setsPrefix].find(p=>k.startsWith(p))
    if(!prefix)continue
    const suffix=k.slice(prefix.length)
    try{
      const pair:unknown=JSON.parse(suffix)
      if(Array.isArray(pair)&&pair.length===2&&token(pair[0])&&token(pair[1])&&JSON.stringify(pair)===suffix)
        scopes.set(suffix,{robot:pair[0],environment:pair[1]})
    }catch{ /* Ignore unrelated or damaged keys. */ }
  }
  return [...scopes.values()].sort((a,b)=>a.robot.localeCompare(b.robot)||a.environment.localeCompare(b.environment))
}

export function snapshot(storage:Store,scope:Scope):Snapshot{
  return keys(scope).map(k=>storage.getItem(k))
}

export function fromSnapshot({robot,environment}:Scope,[wheel,favorites,sets]:Snapshot):Profile{
  const layout:unknown=wheel==null?defaults():JSON.parse(wheel)
  const version=Array.isArray(layout)&&layout.length===ringSize?1:2
  const profile=validate({format,version,robot,environment,wheel:layout,
    favorites:favorites==null?[]:JSON.parse(favorites),sets:sets==null?[]:JSON.parse(sets)})
  const slots=compactLayout(profile.wheel)
  if(slots.length===ringSize)return {...profile,version:1 as const,wheel:slots}
  return profile
}

// The three existing stores are independent. Shrink first and undo completed writes
// in reverse order if the browser refuses a later write (e.g. quota exceeded).
export function replaceProfile(storage:Store,input:Profile,before:Snapshot){
  const p=validate(input)
  const now=snapshot(storage,p)
  check(now.every((v,i)=>v===before[i]),'確認中に設定が変更されました。ファイルを選び直してください。')
  const names=keys(p)
  const writes=[p.wheel,p.favorites,p.sets].map((value,i)=>{
    const next=JSON.stringify(value),prev=now[i]!
    return {key:names[i]!,prev,next,delta:next.length-(prev?.length??0)}
  }).filter(w=>w.next!==w.prev).sort((a,b)=>a.delta-b.delta)
  const done:typeof writes=[]
  try{
    for(const w of writes){storage.setItem(w.key,w.next);done.push(w)}
  }catch{
    let failed=false
    for(const {key,prev} of done.reverse()){
      try{
        if(prev===null)storage.removeItem(key)
        else storage.setItem(key,prev)
      }catch{failed=true}
    }
    throw Error(failed?'保存後の復元に失敗しました。設定を確認してください。':'保存できませんでした。保存容量とブラウザの設定を確認してください。')
  }
}
