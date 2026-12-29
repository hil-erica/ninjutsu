import type {Link,V2Client} from '../protocol/v2/client'
import type {Favorite,Page} from '../protocol/v2/catalog'

export type Step=Favorite & {speed:number;intensity:number;delayMs:number}
export type SetData={name:string;steps:Step[]}
type Active={link:Link;hub:V2Client}

// Settings used by the FPPAction teleoperation profile. Only offer a set
// when all its parts are available in this environment's current catalogue.
export function manualPresets(page:Page){
  const presets:SetData[]=[]
  function add(name:string,...labels:string[]){
    const steps:Step[]=[]
    for(const [i,label] of labels.entries()){
      const item=page.entries.find(e=>e.availability==='ready'&&e.label===label)
      if(!item)return
      steps.push({kind:item.kind,label,delayMs:name==='両手をお腹の前'&&i===1?500:0,speed:1,intensity:1})
    }
    presets.push({name,steps})
  }
  add('両手を下ろす','righthandbaseposition','lefthandbaseposition')
  add('両手をお腹の前','stomach-handgather-righthand','stomach-handgather-lefthand')
  add('うなずき','nod')
  add('お辞儀','greeting')
  for(const [side,s] of [['左','left'],['右','right']] as const){
    add(side+'手を下ろす',s+'handbaseposition')
    add(side+'手をお腹の前','stomach-handgather-'+s+'hand')
    add(side+'手を上げる','byeup_'+s+'_hand_action_object')
    add(side+'手を差し出す',s+'_hand_palmup2action_object')
    add(side+'握手',s+'_hand_palmside2action_object')
    add(side+'指差し',s+'_hand_pointing2action_object')
    add(side+'側に手を出す','this_'+s+'side')
  }
  return presets
}

export function validTiming(s:Step){
  return Number.isInteger(s.delayMs)&&s.delayMs>=0&&s.delayMs<=10000&&
    Number.isFinite(s.speed)&&s.speed>=.1&&s.speed<=3&&
    Number.isFinite(s.intensity)&&s.intensity>=0&&s.intensity<=1
}

export function resolveSteps(page:Page,steps:Step[]){
  if(!steps.length||steps.length>8)return
  const refs=[]
  for(const s of steps){
    const item=page.entries.find(e=>e.kind===s.kind && e.label===s.label && e.availability==='ready')
    if(!item || !validTiming(s))return
    refs.push({entryId:item.entryId,kind:item.kind,speed:s.speed,intensity:s.intensity,delayMs:s.delayMs})
  }
  return {catalogId:page.catalogId,...refs[0]!,additional:refs.slice(1)}
}

export const setsPrefix='ninjutsu.combinations.v1.'
export function setsKey(robot:string,env:string){return setsPrefix+JSON.stringify([robot,env])}
const imported=new Map<string,number>()
export function refreshActionSets(robot:string,env:string){
  const key=setsKey(robot,env)
  imported.set(key,(imported.get(key)??0)+1)
}
export function readActionSets(robot:string,env:string):SetData[]{
  try{
    const data=JSON.parse(localStorage.getItem(setsKey(robot,env))??'[]')
    if(Array.isArray(data))return data.slice(0,32).filter(s=>typeof s?.name==='string'&&
      Array.isArray(s.steps)&&s.steps.length<=8&&s.steps.every((v:Step)=>typeof v?.label==='string'))
  }catch{}
  return []
}

export function actionSets(host:HTMLElement,current:()=>Active|undefined,selected:()=>string,
    scales:()=>{speed:number;intensity:number}){
  const wrap=document.createElement('section')
  wrap.className='action-sets'
  const list=document.createElement('ol'),info=document.createElement('small')
  const name=document.createElement('input'),saved=document.createElement('select')
  name.placeholder='セット名';name.maxLength=48
  saved.setAttribute('aria-label','保存した動作セット')
  const row=document.createElement('label'),delay=document.createElement('input')
  delay.type='number';delay.min='0';delay.max='10000';delay.step='1';delay.value='0'
  row.append('開始遅延 (ms)',delay)
  let sets:SetData[]=[],steps:Step[]=[],key='',revision='',presets:SetData[]=[]
  let loadedVersion=0
  const preset=document.createElement('select')
  preset.setAttribute('aria-label','手動操作プリセット')
  preset.onchange=()=>{
    const data=presets[preset.selectedIndex-1]
    if(!data)return
    name.value=data.name
    saved.selectedIndex=0
    steps=data.steps.map(s=>({...s,...scales()}))
    refresh()
  }
  function button(text:string,handler:()=>void){
    const b=document.createElement('button')
    b.textContent=text;b.type='button';b.onclick=handler
    return b
  }
  function refresh(){
    list.replaceChildren(...steps.map((s,i)=>{
      const li=document.createElement('li')
      li.append(s.label+' · '+s.delayMs+' ms · ×'+s.speed+' · '+Math.round(s.intensity*100)+'%',
        button('外す',()=>{steps.splice(i,1);refresh()}))
      return li
    }))
    info.textContent=''
    add.disabled=steps.length>=8
    save.disabled=!steps.length
  }
  function options(){
    saved.replaceChildren(new Option('新しい動作セット',''),...sets.map((s,i)=>new Option(s.name,String(i))))
  }
  function persist(next:SetData[]){
    try{localStorage.setItem(key,JSON.stringify(next))}
    catch{info.textContent='保存できませんでした';return false}
    sets=next;options();return true
  }
  saved.onchange=()=>{
    preset.selectedIndex=0
    const data=sets[saved.selectedIndex-1]
    name.value=data?.name??''
    steps=data?[...data.steps]:[]
    refresh()
  }
  const add=button('セットに追加',()=>{
    const item=current()?.link.catalog.current?.entries.find(e=>e.entryId===selected())
    if(!item){info.textContent='該当する動作がありません';return}
    if(!delay.value||!delay.reportValidity()||steps.length>=8)return
    steps.push({label:item.label,kind:item.kind,delayMs:+delay.value,...scales()})
    refresh()
  })
  const save=button('セットを保存',()=>{
    const label=name.value.trim()
    if(!label){info.textContent='セット名を入力してください';return}
    const next=sets.filter(s=>s.name!==label)
    if(next.length>=32){info.textContent='保存できるセットは32件です';return}
    if(persist([...next,{name:label,steps:[...steps]}])){
      saved.selectedIndex=sets.length
      info.textContent='保存しました'
    }
  })
  const remove=button('保存を解除',()=>{
    const index=saved.selectedIndex-1
    if(index>=0 && persist(sets.filter((_,i)=>i!==index)))info.textContent='保存を解除しました'
  })
  const run=button('セットを実行',()=>{
    const a=current(),p=a?.link.catalog.current
    if(!a||!p)return
    const params=resolveSteps(p,steps)
    if(!params){info.textContent='実行できない動作が含まれています';return}
    info.textContent=a.hub.command(a.link,'catalog.play',params)?'送信しました':'送信できませんでした'
  })
  wrap.append(preset,saved,row,add,list,run,name,save,remove,info)
  host.append(wrap)
  return (link:Link)=>{
    wrap.hidden=!link.commands.includes('catalog.combine')
    const p=link.catalog.current
    if(!p||wrap.hidden)return
    const next=setsKey(link.robot,p.environment)
    if(revision!==p.catalogId){
      revision=p.catalogId;presets=manualPresets(p)
      preset.replaceChildren(new Option('手動操作プリセット',''),...presets.map(s=>new Option(s.name,s.name)))
      preset.hidden=!presets.length
    }
    const version=imported.get(next)??0
    if(key!==next||loadedVersion!==version){
      key=next;loadedVersion=version;steps=[];name.value='';preset.selectedIndex=0
      sets=readActionSets(link.robot,p.environment)
      options();refresh()
    }
    run.disabled=!steps.length||!!link.playback||link.dryRun||!link.control
  }
}
