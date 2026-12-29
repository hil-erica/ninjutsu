import {fromSnapshot,maxProfileBytes,parseProfile,replaceProfile,savedScopes,snapshot,type Profile,type Scope} from './actionProfile'
import {choices,groups,pages,pageSize,refKey,slotIndex,slotName,type Active} from './wheelModel'
import {button} from './wheelDial'
import './actionProfile.css'

const label=(s:Scope)=>s.robot+' ／ '+s.environment
const count=(p:Profile)=>[p.wheel.filter(Boolean).length,p.favorites.length,p.sets.length]
function describe(p:Profile,active?:Active){
  const page=active?.link.catalog.current
  const items=page&&active?choices(active,page,p.sets):undefined
  const lines:string[]=[]
  const unavailable=new Set<string>()
  function name(item:NonNullable<Profile['wheel'][number]>){
    let text=groups[item.kind]+' · '+item.label
    if(items&&!items.get(refKey(item))?.run){
      unavailable.add(text)
      text+='（現在使用不可）'
    }
    return text
  }
  for(const [tab,title] of pages.entries()){
    lines.push('【'+title+'】')
    for(let i=0;i<pageSize;i++){
      const slot=p.wheel[slotIndex(tab,i)]
      if(slot)lines.push(slotName(i)+'　'+(slot.alias?slot.alias+' → ':'')+name(slot))
    }
  }
  lines.push('【登録済みの動作】',...p.favorites.map(name),'【動作セット】')
  for(const set of p.sets){
    lines.push(set.name)
    for(const step of set.steps)
      lines.push('  '+name(step)+'　×'+step.speed+'　強度 '+Math.round(step.intensity*100)+'%　'+step.delayMs+' ms')
  }
  return {text:lines.join('\n'),unavailable:unavailable.size}
}
function download(p:Profile){
  const data=new Blob([JSON.stringify(p,null,2)+'\n'],{type:'application/json'})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data)
  a.download=('ninjutsu-actions-'+p.robot+'-'+p.environment+'.json').replaceAll(':','_')
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}

// Setup also works before joining a room. In the catalogue, pin the destination
// to the live page and reject pending file reads if the session has changed.
export function actionProfileDialog(changed:(scope:Scope)=>void,active?:Active){
  const page=active?.link.catalog.current
  const fixed=active&&page?{robot:active.link.robot,environment:page.environment}:undefined
  const dialog=document.createElement('dialog')
  dialog.className='action-profile'
  dialog.setAttribute('aria-label','動作設定のJSON')
  const title=document.createElement('h2')
  title.textContent='動作設定のJSON'
  const note=document.createElement('p')
  note.textContent='1ファイルに1つの機体・環境を保存します。接続先や認証情報は含みません。'
  const row=document.createElement('section')
  const select=document.createElement('select')
  select.setAttribute('aria-label','動作設定の機体と環境')
  const target=document.createElement('strong')
  const table=document.createElement('table')
  const input=document.createElement('input')
  input.type='file';input.accept='.json,application/json'
  input.setAttribute('aria-label','インポートする動作設定のJSON')
  input.hidden=true
  const message=document.createElement('p')
  message.setAttribute('role','status')
  const details=document.createElement('details')
  const summary=document.createElement('summary'),contents=document.createElement('pre')
  details.append(summary,contents)
  const footer=document.createElement('section')
  let revision=0
  let scopes:Scope[]=[]
  let pending:{profile:Profile;before:ReturnType<typeof snapshot>}|undefined
  const selected=()=>pending?.profile??scopes[select.selectedIndex]
  function say(text:string,error=false){
    message.textContent=text
    message.classList.toggle('profile-error',error)
  }
  function valid(){
    return dialog.open&&(!active||(active.link.ready&&active.link.catalog.current===page&&
      active.hub.links.get(active.link.peer.generation)===active.link))
  }
  const save=button('エクスポート',()=>{
    const scope=selected()
    if(!scope||!valid())return
    try{download(fromSnapshot(scope,snapshot(localStorage,scope)))}
    catch{say('保存済みの動作設定を読み出せません。',true)}
  })
  const choose=button('インポート',()=>input.click())
  const close=button('閉じる',()=>dialog.close())
  const cancel=button('キャンセル',()=>reset(pending?.profile))
  const apply=button('この環境に取り込む',()=>{
    if(!pending||!valid())return
    const {profile,before}=pending
    try{replaceProfile(localStorage,profile,before)}
    catch(e){apply.disabled=true;say(e instanceof Error?e.message:'保存できませんでした。',true);return}
    changed(profile)
    reset(profile)
    say(label(profile)+' に取り込みました。')
  })
  apply.className='profile-apply'
  function show(scope?:Scope){
    const file=pending?.profile
    const before=pending?.before
    target.textContent=scope?label(scope):''
    target.hidden=!scope||(!fixed&&!file)
    select.hidden=!!fixed||!!file||!scopes.length
    row.hidden=select.hidden&&target.hidden
    save.disabled=!scope
    choose.hidden=close.hidden=!!file
    cancel.hidden=apply.hidden=!file
    apply.disabled=!file
    details.hidden=table.hidden=!scope
    details.open=false
    save.textContent=file?'現在の設定をエクスポート':'エクスポート'
    if(!scope){say('保存済みの環境はありません。移行元で書き出したJSONを選んでください。');return}
    const exists=before?.some(v=>v!==null)
    let current:Profile|undefined
    try{current=fromSnapshot(scope,before??snapshot(localStorage,scope))}
    catch{save.disabled=true}
    if(!file&&!current){say('現在の設定を読み取れません。',true);details.hidden=table.hidden=true;return}
    save.disabled=!current||!!file&&!exists
    table.replaceChildren()
    const old=current?count(current):[],next=file?count(file):[]
    const head=table.insertRow()
    for(const title of ['内容',file&&!exists?'初期配置':'現在',...(file?['取込後']:[])]){
      const th=document.createElement('th');th.textContent=title;head.append(th)
    }
    for(const [i,name] of ['ホイールの割り当て','登録済みの動作','動作セット'].entries()){
      const tr=table.insertRow()
      tr.insertCell().textContent=name
      tr.insertCell().textContent=String(old[i]??'—')
      if(file)tr.insertCell().textContent=String(next[i])
    }
    const preview=describe(file??current!,active)
    summary.textContent=file?'取り込む内容を確認':'保存内容を確認'
    contents.textContent=preview.text
    apply.textContent=exists?'この環境を上書き':'この環境に取り込む'
    const warn=preview.unavailable?' 現在使用できない項目が'+preview.unavailable+'件あります。':''
    say((file?(exists?'この機体・環境の3項目をすべて置き換えます。':'この機体・環境に保存します。')+
      '動作は実行されません。':'JSONを選ぶと、取り込み前に内容を確認できます。')+warn)
  }
  function reset(prefer?:Scope){
    ++revision
    pending=undefined
    try{scopes=fixed?[fixed]:savedScopes(localStorage)}
    catch{scopes=[]}
    select.replaceChildren(...scopes.map(s=>new Option(label(s))))
    if(prefer&&scopes.length)select.selectedIndex=Math.max(0,scopes.findIndex(s=>label(s)===label(prefer)))
    show(selected())
  }
  input.onchange=async()=>{
    const file=input.files?.[0]
    input.value=''
    if(!file)return
    const id=++revision
    try{
      if(file.size>maxProfileBytes)throw Error('3 MiB以下のJSONを選んでください。')
      const raw=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
      if(id!==revision||!valid())return
      const profile=parseProfile(raw,fixed)
      pending={profile,before:snapshot(localStorage,profile)}
      show(profile)
    }catch(e){
      if(id!==revision||!valid())return
      reset()
      say(e instanceof Error?e.message:'JSONを読み取れませんでした。',true)
    }
  }
  select.onchange=()=>{++revision;show(selected())}
  row.append(select,target)
  footer.append(save,choose,cancel,apply,close)
  dialog.append(title,note,row,table,details,message,input,footer)
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog)
  reset()
  dialog.showModal()
  return {dialog,valid}
}
