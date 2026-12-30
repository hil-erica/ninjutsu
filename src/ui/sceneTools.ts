import {preferenceKeys,saveSettings,settingsReader} from '../protocol/v2/viewSettings'
import {actionSets} from './actionSets'
import type {Link,V2Client} from '../protocol/v2/client'
import {defaults,limits,preferences,type Settings} from '../protocol/v2/viewModel'

type Active={link:Link;hub:V2Client}
export function sceneTools(host:HTMLElement,current:()=>Active|undefined,redraw:()=>void){
  const options={...defaults}
  const menu=document.createElement('aside')
  menu.className='world-tools'
  menu.hidden=true
  const fields=new Map<keyof Settings,HTMLSelectElement|HTMLInputElement>()
  let keys:ReturnType<typeof preferenceKeys>|undefined
  const readSettings=settingsReader()
  const title=document.createElement('strong')
  title.textContent='空間と視線'
  const dismiss=document.createElement('button')
  dismiss.textContent='完了'
  dismiss.onclick=()=>{menu.hidden=true}
  const head=document.createElement('header')
  head.append(title,dismiss)
  menu.append(head)
  host.append(menu)
  function save(){
    if(keys)saveSettings(keys,options)
    redraw()
  }
  function group(text:string,open=false){
    const d=document.createElement('details'),summary=document.createElement('summary')
    d.open=open;summary.textContent=text;d.append(summary);menu.append(d)
    return d
  }
  function field(section:HTMLElement,name:keyof Settings,label:string,list?:string[][],step=.1){
    const row=document.createElement('label')
    row.append(label)
    const input=list?document.createElement('select'):document.createElement('input')
    if(input instanceof HTMLSelectElement)for(const [v,t] of list!)input.add(new Option(t,v))
    else if(typeof defaults[name]==='boolean')input.type='checkbox'
    else {
      input.type='number'
      const [min,max]=limits[name as keyof typeof limits]
      input.min=String(min);input.max=String(max);input.step=String(step)
    }
    input.onchange=()=>{
      if(input instanceof HTMLInputElement && (input.value===''||!input.checkValidity())){sync();return}
      const v=typeof defaults[name]==='number'?Number(input.value):typeof defaults[name]==='boolean'?
        (input as HTMLInputElement).checked:input.value
      Object.assign(options,preferences(JSON.stringify({...options,[name]:v})))
      sync();save()
    }
    fields.set(name,input);row.append(input);section.append(row)
  }
  const layers=group('表示レイヤー',true)
  for(const [k,label] of [['robots','ロボット'],['objects','仮想物体'],['people','人物'],['labels','名前・ID'],['beam','視線・画角のガイド'],['overlay','受信映像に重ねる']] as const)field(layers,k,label)
  const optics=group('画角・センサー位置',true)
  const readout=document.createElement('small')
  optics.append(readout)
  field(optics,'freeFov','自由視点の垂直画角 (°)')
  field(optics,'axis','センサー画角',[['auto','WorldTracker'],['horizontal','水平'],['vertical','垂直'],['diagonal','対角']])
  field(optics,'angle','指定画角 (°)')
  for(const [k,label] of [['pan','パン'],['tilt','チルト'],['roll','ロール']] as const)field(optics,k,label+' 補正 (°)')
  for(const k of ['dx','dy','dz'] as const)field(optics,k,k[1]!.toUpperCase()+' 補正 (m)',undefined,.01)
  const help=document.createElement('small')
  help.textContent='補正はこのブラウザのセンサー視点・2D投影に反映します。Unityの配信画角はUnityから自動取得します。'
  optics.append(help)
  const gaze=group('視線・動作対象')
  field(gaze,'mode','動かす部位',[['head','目・頭'],['body','目・頭・体'],['action','目・頭・体＋動作対象']])
  field(gaze,'method','指令方式',[['controller','Controller'],['action','Action']])
  field(gaze,'speed','視線速度 (倍)')
  const parts=['腰','背中','胸','首','左鎖骨','左肩','左肘','左手首','左手','左指先','左親指','右鎖骨','右肩','右肘','右手首','右手','右指先','右親指','左股関節','左膝','左足首','左足','右股関節','右膝','右足首','右足','頭','鼻','左目','左耳','右目','右耳']
  field(gaze,'joint','人物の注視点',[['-1','顔（自動）'],...parts.map((label,i)=>[String(i),label])])
  field(gaze,'empty','投影面の空き位置も注視')
  const hint=document.createElement('small')
  hint.textContent='ダブルクリックで動作対象も更新します。対象のない位置は投影距離から算出します。'
  gaze.append(hint)
  const manual=performanceControls(menu,current)
  const actions=group('モーション・アクション')
  const select=document.createElement('select'),search=document.createElement('input')
  search.placeholder='名前で絞り込み'
  select.setAttribute('aria-label','空間で実行する動作')
  const play=document.createElement('button')
  play.textContent='動作を実行'
  play.onclick=()=>{
    const a=current()
    const entry=a?.link.catalog.current?.entries.find(e=>e.entryId===select.value)
    if(entry&&a)a.hub.play(a.link,entry,manual.scale())
  }
  let snapshot=''
  function fill(){
    const entries=current()?.link.catalog.current?.entries??[]
    const text=search.value.toLowerCase()
    select.replaceChildren(...entries.filter(e=>e.availability==='ready'&&e.label.toLowerCase().includes(text))
      .map(e=>new Option((e.kind==='motion'?'M · ':'A · ')+e.label,e.entryId)))
  }
  search.oninput=fill
  actions.append(search,select,play,manual.stop)
  const sets=actionSets(actions,current,()=>select.value,manual.scale)
  const restore=document.createElement('button')
  restore.textContent='設定を初期化'
  restore.onclick=()=>{Object.assign(options,defaults);sync();save()}
  menu.append(restore)
  function sync(){
    for(const [k,input] of fields){
      if(input instanceof HTMLInputElement && input.type==='checkbox')input.checked=Boolean(options[k])
      else input.value=String(options[k])
    }
    fields.get('angle')!.disabled=options.axis==='auto'
  }
  function load(link:Link){
    if(!link.scene)return
    const next=preferenceKeys(link.robot,link.catalog.current?.environment,link.scene.camera?.frame)
    if(keys?.sensor!==next.sensor){
      keys=next
      Object.assign(options,readSettings(keys))
      sync()
    }
    gaze.hidden=!link.commands.includes('scene.world')
    manual.update(link)
    sets(link)
    actions.hidden=!link.catalog.current
    play.disabled=!!link.playback||link.dryRun||!link.control
    if(snapshot!==(link.catalog.current?.catalogId??'')){
      snapshot=link.catalog.current?.catalogId??''
      fill()
    }
  }
  return {menu,options,load,save,readout,toggle(){menu.hidden=!menu.hidden
    if(!menu.hidden)menu.scrollTop=0
    if(!current())menu.hidden=true
  }}
}

export function performanceControls(host:HTMLElement,current:()=>Active|undefined){
  const box=document.createElement('details'),summary=document.createElement('summary')
  summary.textContent='表情・感情・再生設定'
  box.className='manual-performance'
  box.append(summary)
  const params=document.createElement('section')
  function slider(label:string,min:number,max:number,value:number,step:number){
    const row=document.createElement('label')
    const input=document.createElement('input'),out=document.createElement('span')
    input.type='range'
    input.min=String(min);input.max=String(max);input.step=String(step)
    function refresh(){out.textContent=Number(input.value).toFixed(2)}
    input.value=String(value);refresh()
    input.setAttribute('aria-label',label)
    input.oninput=refresh
    row.append(label,input,out)
    params.append(row)
    return input
  }
  const speed=slider('再生速度',.1,3,1,.1),intensity=slider('強度',0,1,1,.05)
  const scale=()=>({speed:+speed.value,intensity:+intensity.value})
  const face=document.createElement('select')
  face.setAttribute('aria-label','表情')
  for(const [key,label] of [['MoodBasedFACS','感情連動'],['fullsmile','笑顔'],['eye-open','開眼'],['eye-halfclose','半目'],['eye-close','閉眼']])
    face.add(new Option(label,key))
  const row=document.createElement('section')
  const buttons:HTMLButtonElement[]=[]
  function command(label:string,kind:string,body:()=>Record<string,unknown>){
    const b=document.createElement('button');b.textContent=label
    b.dataset.kind=kind
    b.onclick=()=>{
      const active=current()
      if(active)active.hub.command(active.link,kind,body())
    }
    buttons.push(b)
    return b
  }
  row.append(face,command('表情を再生','face.play',()=>({face:face.value,...scale()})))
  const v=slider('快・不快',-1,1,0,.05),a=slider('覚醒度',-1,1,0,.05),d=slider('支配性',-1,1,0,.05)
  const interest=slider('関心度',0,1,.3,.05),duration=slider('遷移時間 (秒)',0,5,.5,.1)
  const ms=()=>Math.round(+duration.value*1000)
  row.append(command('感情を適用','emotion.set',()=>({valence:+v.value,arousal:+a.value,dominance:+d.value,durationMs:ms()})),
    command('関心度を適用','interest.set',()=>({value:+interest.value,durationMs:ms()})))
  const stop=command('動作を停止','motion.stop',()=>({}))
  box.append(params,row)
  host.append(box)
  return {stop,scale,update(link:Link){
    box.hidden=!link.commands.includes('face.play')
    for(const b of buttons){
      b.hidden=!link.commands.includes(b.dataset.kind!)
      b.disabled=link.dryRun||!link.control
    }
  }}
}
