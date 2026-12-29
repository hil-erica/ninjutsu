import {bindWheel} from './actionWheel'
import {sceneTools} from './sceneTools'
import {control,defaults,displayName,enabled,field,pointAt,preferences,selectable,sensor,type Settings} from '../protocol/v2/viewModel'
import type { V2Client, Link } from '../protocol/v2/client'
import { capsules } from '../protocol/v2/body'
import { cameraMatrix, cameraView, pick, pinhole, same, unity, type Vec, type Project, type Spot, type Item, type Scene } from '../protocol/v2/scene'

function active(link?:Link) {
  const s=link?.scene
  return link?.control && s && Math.min(s.until,link.until,link.expires)>Date.now() ? s : undefined
}
function choose(hub:V2Client,link:Link,item:Item,o:Settings,action=false) {
  if(active(link)?.items.some(p=>same(p.target,item.target)&&selectable(p)))
    hub.command(link,'gaze.select',{target:item.target,...(link.commands.includes('scene.world')?control(o,item,action):{})})
}
function aim(hub:V2Client,link:Link,position:Vec|undefined,o:Settings,action=false) {
  if(position&&o.empty&&active(link)&&link.commands.includes('scene.world'))
    hub.command(link,'gaze.select',{target:{kind:'object',id:'scene_cursor'},position,...control(o,undefined,action)})
}
function at(el:HTMLElement,e:MouseEvent):[number,number] {
  const box=el.getBoundingClientRect()
  return [e.clientX-box.left,e.clientY-box.top]
}

function paint(el:HTMLCanvasElement,link:Link,s:Scene,project:Project,o:Settings=defaults) {
  const w=el.clientWidth,h=el.clientHeight,dpr=Math.min(2,window.devicePixelRatio)
  const ctx=el.getContext('2d')!
  el.width=Math.round(w*dpr); el.height=Math.round(h*dpr)
  ctx.scale(dpr,dpr)
  ctx.font='600 13px system-ui'
  ctx.textAlign='center'
  ctx.lineCap='round'
  function point(p:Vec):Vec|undefined {
    const v=project(p)
    if (v && v.every(Number.isFinite)) return [w*v[0], h*v[1], v[2]]
  }
  const spots:Spot[]=[],tags:(()=>void)[]=[]
  if(o.robots)for(const robot of s.robots??[]){
    for(const part of robot.parts){
      const pos=point(part.pose.slice(0,3) as Vec)
      if(!pos)continue
      const r=Math.min(30,Math.max(2,Math.abs(w*part.pose[7]!/(2*pos[2]))))
      ctx.fillStyle='#7fc5f7ae'
      ctx.beginPath();ctx.arc(pos[0],pos[1],r,0,Math.PI*2);ctx.fill()
      if(o.labels&&part.name==='Head'){ctx.fillStyle='#91d9ff';ctx.fillText(robot.id,pos[0],pos[1]-24)}
    }
  }
  const people=s.items.filter(p=>enabled(p,o)).map(item=>({item,p:point(item.point)}))
    .sort((a,b)=>(b.p?.[2]??0)-(a.p?.[2]??0))
  for (const {item,p} of people) {
    if(!p || p[0]<0 || p[0]>w || p[1]<0 || p[1]>h) continue
    const [x,y,z]=p, selected=same(item.target,link.selected)
    const ink=selected?'#ffba48':'#5af3d0'
    const human=item.target.kind==='human'
    const label=displayName(item)
    // Use the same metre-scale limb volumes as the 3D ray picker. A small
    // screen-space floor keeps distant hands and feet selectable.
    const limbs=capsules(item)
    for(const limb of limbs){
      const a=point(limb.a),b=point(limb.b)
      if(!a || !b)continue
      const r=limb.radius
      let radius=0
      for(let k=0;k<3;k++){
        const edge:Vec=[...limb.a]
        edge[k]=edge[k]!+r
        const e=point(edge)
        if(e)radius=Math.max(radius,Math.hypot(a[0]-e[0],a[1]-e[1]))
      }
      const px=Math.min(Math.min(w,h)*.14,Math.max(3,radius))
      spots.push({x:a[0],y:a[1],z:a[2],r:Math.max(8,px),end:b,item})
      ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1])
      ctx.lineWidth=2*px;ctx.strokeStyle=ink+(selected?'68':'38');ctx.stroke()
      ctx.lineWidth=selected?4.5:3.5;ctx.strokeStyle='#142638af';ctx.stroke()
      ctx.lineWidth=selected?2.7:1.8;ctx.strokeStyle=ink;ctx.stroke()
    }
    ctx.lineWidth=2
    ctx.strokeStyle=ink
    ctx.beginPath()
    if(human)ctx.arc(x,y,selected?12:9,0,Math.PI*2)
    else ctx.rect(x-8,y-8,16,16)
    ctx.stroke();ctx.fillStyle=ink+'50';ctx.fill()
    if(item.visual){
      const visual=item.visual
      const [red,green,blue,opacity]=visual.color
      ctx.strokeStyle=selected?'#ffba48':'#a5d9ff'
      ctx.fillStyle='rgba('+[red*255,green*255,blue*255,opacity*.48].join(',')+')'
      const [qx,qy,qz,qw]=visual.rotation
      const vertices:Vec[]=[]
      for(let i=0;i<8;i++){
        const [u,v,t]=visual.scale.map((d,j)=>d*((i&(1<<j))?.5:-.5)) as Vec
        const a=2*(qy*t-qz*v),b=2*(qz*u-qx*t),c=2*(qx*v-qy*u)
        const pt=point([item.point[0]+u+qw*a+qy*c-qz*b,item.point[1]+v+qw*b+qz*a-qx*c,item.point[2]+t+qw*c+qx*b-qy*a])
        if(pt)vertices.push(pt)
      }
      if(vertices.length===8){
        const rx=Math.max(...vertices.map(pt=>Math.abs(pt[0]-x))),ry=Math.max(...vertices.map(pt=>Math.abs(pt[1]-y)))
        ctx.beginPath()
        if(visual.shape==='CUBE')ctx.rect(x-rx,y-ry,rx*2,ry*2)
        else ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2)
        ctx.fill();ctx.stroke()
        if(selectable(item))spots.push({x,y,z,r:Math.min(rx,ry),item,box:[rx,ry]})
      }
      if(!selectable(item))continue
    }
    spots.push({x,y,z,r:16,item})
    if(!o.labels)continue
    const size=Math.min(w,ctx.measureText(label).width+14)
    const cx=Math.max(size/2,Math.min(w-size/2,x)),cy=y<34?y+23:y-23
    // Labels are drawn last. A click on the full visible tag takes priority
    // over nearer limbs that happen to project to the same pixels.
    tags.push(()=>{
      ctx.fillStyle=selected?'#fac266':'#102635e8'
      ctx.fillRect(cx-size/2,cy-10,size,20)
      ctx.fillStyle=selected?'#172d3e':'#e1fff7'
      ctx.fillText(label,cx,cy+4)
      spots.push({x:cx,y:cy,z:-1+z*1e-6,r:13,item,box:[size/2,10]})
    })
  }
  for(const label of tags)label()
  return spots
}

type Viewer=ReturnType<typeof import('./scene3d').createViewer>
type Source=()=>import('./scene3d').Feed|undefined
const feeds=new WeakMap<V2Client,Map<number,Source>>()

export function sceneViewer() {
  const dialog=document.createElement('dialog')
  dialog.className='scene-viewer'
  dialog.setAttribute('aria-label','視線対象')
  const canvas=document.createElement('canvas'),stage=document.createElement('section')
  stage.className='scene-stage'
  canvas.className='scene-planar'
  const bar=document.createElement('div'),status=document.createElement('output')
  const tools=document.createElement('footer')
  const select=document.createElement('select')
  select.setAttribute('aria-label','視線対象を選択')
  let current:{hub:V2Client;link:Link}|undefined,viewer:Viewer|undefined
  let mode:'2D'|'3D'='3D',spots:Spot[]=[],pending=false,failed=false
  let locked=false,sensorLock=false,follow=false
  const toolsPanel=sceneTools(dialog,()=>current,draw)
  const o=toolsPanel.options
  const getActive=()=>dialog.open?current:undefined
  bindWheel(stage,getActive,true)
  bindWheel(canvas,getActive)
  const source=()=>current && feeds.get(current.hub)?.get(current.link.peer.generation)?.()
  function chooseCurrent(item:Item,action=false){
    if(current && dialog.open && (!locked || mode==='2D' || source()))choose(current.hub,current.link,item,o,action)
  }
  function button(text:string,fn:()=>void,container:HTMLElement=bar){
    const b=document.createElement('button')
    b.type='button';b.textContent=text;b.onclick=fn;container.append(b)
    return b
  }
  const three=button('3DViewer',()=>{mode='3D';draw()})
  const two=button('2D 投影',()=>{mode='2D';draw()})
  bar.append(select)
  button('選択解除',()=>{if(current)current.hub.command(current.link,'gaze.clear',{})})
  const followButton=button('選択を追う',()=>{follow=!follow;viewer?.follow(follow);draw()})
  button('空間設定・操作',()=>toolsPanel.toggle())
  button('閉じる',()=>dialog.close())
  const video=button('映像投影',()=>{o.video=!o.video;if(!o.video)locked=false;sensorLock=false;toolsPanel.save()},tools)
  const align=button('映像視点',()=>{locked=!locked;sensorLock=false;o.video=true;toolsPanel.save()},tools)
  const sensorButton=button('センサー視点',()=>{sensorLock=!sensorLock;locked=false;draw()},tools)
  const distance=document.createElement('input'),metres=document.createElement('span')
  distance.type='range';distance.min='0.1';distance.max='16';distance.step='.05';distance.value='8'
  distance.setAttribute('aria-label','投影距離（メートル）')
  distance.oninput=()=>{o.distance=+distance.value;toolsPanel.save()}
  const distanceLabel=document.createElement('label')
  distanceLabel.append('投影距離',distance,metres)
  tools.append(distanceLabel)
  button('視点を戻す',()=>{locked=sensorLock=follow=false;viewer?.follow(false);viewer?.reset();draw()},tools)
  dialog.append(bar,stage,canvas,tools,status)
  document.body.append(dialog)
  const items=new Map<string,Item>()
  select.onchange=()=>{
    const target=items.get(select.value)
    if(target)chooseCurrent(target)
  }
  async function init(){
    if(pending || failed || viewer)return
    pending=true
    try{
      const module=await import('./scene3d')
      if(dialog.open && current)viewer=module.createViewer(stage,source,chooseCurrent,(p,a)=>{
        if(current&&dialog.open)aim(current.hub,current.link,p,o,a)
      })
    }catch{
      failed=true
      mode='2D'
    }finally{pending=false;draw()}
  }
  function draw(){
    if(!dialog.open || !current)return
    const {link}=current,raw=active(link)
    toolsPanel.load(link)
    const s=raw && {...raw,camera:raw.camera&&sensor(raw.camera,o),items:raw.items.filter(p=>enabled(p,o))}
    distance.value=String(o.distance)
    if(!s?.camera)sensorLock=false
    const f=s?.camera&&field(s.camera)
    const optics=f?'水平 '+f[0]!.toFixed(1)+'° / 垂直 '+f[1]!.toFixed(1)+'°':'未受信'
    const model=o.axis!=='auto'?'手動':s?.camera?.estimated?'WorldTracker 推定':'WorldTracker'
    toolsPanel.readout.textContent=model+' · '+optics
    followButton.setAttribute('aria-pressed',String(follow))
    followButton.disabled=mode==='2D'||locked||sensorLock
    const flat=mode==='2D'
    spots=[]
    stage.hidden=tools.hidden=flat
    canvas.hidden=!flat
    two.setAttribute('aria-pressed',String(flat))
    three.setAttribute('aria-pressed',String(!flat))
    three.disabled=failed
    if(flat || !s)viewer?.hide()
    if(!s || (flat&&!s.camera)){
      canvas.getContext('2d')!.clearRect(0,0,canvas.width,canvas.height)
      items.clear()
      select.replaceChildren()
      select.disabled=true
      status.textContent=s?'カメラ情報・TF待ち':'シーン受信待ち'
      return
    }
    let targets=s.items.filter(selectable),info=''
    if(flat && s.camera){
      const cam=s.camera
      canvas.style.setProperty('--aspect',String(cam.size[0]/cam.size[1]))
      spots=paint(canvas,link,s,pinhole(cam),o)
      const visible=new Set(spots.map(p=>p.item))
      targets=targets.filter(item=>visible.has(item))
      info=(failed?'3D利用不可 · ':'')+cam.frame+' · '+model+' · '+optics+' · '+o.distance+' m'
    }else{
      if(!viewer)void init()
      const live=!!source()
      if(!live)locked=false
      const show=o.video&&!sensorLock
      video.setAttribute('aria-pressed',String(show))
      sensorButton.disabled=!s.camera
      sensorButton.setAttribute('aria-pressed',String(sensorLock))
      align.setAttribute('aria-pressed',String(locked))
      align.disabled=!live
      distance.disabled=false
      metres.textContent=String(+distance.value)+' m'
      viewer?.update(s,link.selected,show,locked,+distance.value,o,sensorLock)
      info=!viewer?'3D読込中':show&&!live?'映像・同期情報待ち':locked?'映像視点 · 配信元':sensorLock?'センサー視点 · '+optics:'自由視点 · 垂直 '+o.freeFov+'°'
    }
    const ids=targets.map(p=>JSON.stringify(p.target))
    if(ids.join()!==[...items.keys()].join()){
      items.clear();select.replaceChildren(new Option('視線対象',''))
      targets.forEach((item,i)=>{
        items.set(ids[i]!,item)
        select.add(new Option(displayName(item),ids[i]))
      })
    }
    select.disabled=!targets.length
    const idx=targets.findIndex(p=>same(p.target,link.selected))
    if(select!==document.activeElement)select.value=ids[idx]??''
    const chosen=targets.find(item=>same(item.target,link.selected))
    const name=chosen?.visual?.name??(link.selected?.id==='scene_cursor'?'指定位置':link.selected?.id)
    const counts=(o.robots?s.robots?.length??0:0)+'台 · 人物 '+s.items.filter(p=>p.target.kind==='human').length+'人 · 物体 '+s.items.filter(p=>p.target.kind==='object').length+'件'
    status.textContent=info+'　ロボット '+counts+'　'+(link.selected?'選択 '+name+'　':'')+link.command
  }
  let down:{x:number;y:number;item?:Item}|undefined
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return
    canvas.setPointerCapture(e.pointerId)
    down={x:e.clientX,y:e.clientY,item:pick(spots,...at(canvas,e))}
  }
  canvas.onpointerup=e=>{
    const hit=pick(spots,...at(canvas,e))
    if(down?.item && Math.hypot(e.clientX-down.x,e.clientY-down.y)<5 && hit && same(hit.target,down.item.target))chooseCurrent(hit)
    if(down&&!down.item&&!hit&&current&&Math.hypot(e.clientX-down.x,e.clientY-down.y)<5){
      const c=active(current.link)?.camera
      const [x,y]=at(canvas,e)
      if(c)aim(current.hub,current.link,pointAt(cameraMatrix(sensor(c,o)),x/canvas.clientWidth,y/canvas.clientHeight,o.distance),o)
    }
    down=undefined
  }
  canvas.ondblclick=e=>{
    const hit=pick(spots,...at(canvas,e))
    if(hit)chooseCurrent(hit,true)
  }
  canvas.onpointercancel=()=>{down=undefined}
  dialog.onclose=()=>{
    viewer?.dispose()
    viewer=current=down=undefined
    spots=[];items.clear();select.replaceChildren();canvas.width=1
    locked=sensorLock=follow=failed=false;toolsPanel.menu.hidden=true;stage.style.removeProperty('--aspect')
  }
  new ResizeObserver(()=>{if(mode==='2D')draw()}).observe(canvas)
  return {
    open(hub:V2Client,link:Link){current={hub,link};dialog.showModal();draw()},
    sync(hub?:V2Client){
      if(!current)return
      if(hub!==current.hub || hub.links.get(current.link.peer.generation)!==current.link || !current.link.control)
        dialog.close()
      else draw()
    }
  }
}

export function videoScene(video:HTMLVideoElement,hub:V2Client,generation:number,pub:string,enabled:()=>boolean){
  const canvas=document.createElement('canvas')
  canvas.className='scene-overlay';canvas.hidden=true
  video.parentElement!.append(canvas)
  let frame=0,atTime=0,timed=false,spots:Spot[]=[],link:Link|undefined
  let start:{target:Item;x:number;y:number}|undefined
  function valid(){
    const s=active(link)
    if(!link || !s || hub.links.get(generation)!==link || !enabled() ||
      Date.now()-frame>=400 || video.paused || video.ended || video.readyState<2)return
    const view=cameraView(s,link.streams,pub,video.videoWidth,video.videoHeight,atTime,timed)
    if(view)return {scene:s,view:!s.view && s.camera ? cameraMatrix(sensor(s.camera,prefs),pub,view.stamp):view}
  }
  let prefs={...defaults},lastPref='',serial=0
  const registry=feeds.get(hub)??new Map<number,Source>()
  feeds.set(hub,registry)
  const source:Source=()=>{
    const s=valid()
    if(s)return {video,view:s.view,serial}
  }
  registry.set(generation,source)
  function update(){
    const next=hub.links.get(generation)
    if(link!==next)start=undefined
    link=next
    const s=valid()
    if(!s)start=undefined
    const key=link?'ninjutsu.world.v1.'+JSON.stringify([link.robot,link.catalog.current?.environment??'',link.scene?.camera?.frame??'']):''
    try{
      const raw=localStorage.getItem(key)??''
      if(raw!==lastPref){lastPref=raw;prefs=preferences(raw)}
    }catch{}
    canvas.hidden=!s||!prefs.overlay
    spots=s && link && prefs.overlay?paint(canvas,link,s.scene,unity(s.view),prefs):[]
  }
  function onFrame(_time:number,meta:VideoFrameCallbackMetadata){
    serial++
    frame=Date.now()
    const capture=(meta as {captureTime?:number}).captureTime
    timed=capture!==undefined
    atTime=capture===undefined?frame:performance.timeOrigin+capture
    if(canvas.hidden&&prefs.overlay)update()
    handle=video.requestVideoFrameCallback(onFrame)
  }
  let handle=video.requestVideoFrameCallback(onFrame)
  const timeout=setInterval(()=>{if(!canvas.hidden&&!valid())update()},100)
  function hit(e:PointerEvent){
    const frame=valid()
    if(!frame||!prefs.overlay)return
    const [x,y]=at(video,e)
    const item=pick(spots,x,y)
    if(item)return item
    if(!prefs.empty||!link?.commands.includes('scene.world'))return
    const point=pointAt(frame.view,x/video.clientWidth,y/video.clientHeight,prefs.distance)
    if(point)return {target:{kind:'object',id:'scene_cursor'},point,bones:[]} as Item
  }
  function press(e:PointerEvent){
    const item=hit(e)
    if(!item||e.button!==0||!e.isPrimary)return
    e.stopImmediatePropagation()
    start={target:item,x:e.clientX,y:e.clientY}
    video.setPointerCapture(e.pointerId)
  }
  let clicked=0,previous:Item|undefined
  function release(e:PointerEvent){
    if(!start || !e.isPrimary)return
    e.stopImmediatePropagation()
    const end=hit(e)
    if(link && end && same(start.target.target,end.target) && Math.hypot(e.clientX-start.x,e.clientY-start.y)<6){
      const time=performance.now()
      const action=time-clicked<300 && same(end.target,previous?.target)
      if(end.target.id==='scene_cursor')aim(hub,link,end.point,prefs,action)
      else choose(hub,link,end,prefs,action)
      clicked=time;previous=end
    }
    start=undefined
  }
  const cancel=()=>{start=undefined}
  video.addEventListener('pointerdown',press,true)
  video.addEventListener('pointerup',release,true)
  video.addEventListener('pointercancel',cancel)
  return {update,dispose(){
    if(registry.get(generation)===source)registry.delete(generation)
    clearInterval(timeout);video.cancelVideoFrameCallback(handle);canvas.remove()
    video.removeEventListener('pointerdown',press,true);video.removeEventListener('pointerup',release,true)
    video.removeEventListener('pointercancel',cancel)
  }}
}
