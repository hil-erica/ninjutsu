import {button,dial} from './wheelDial'
import {editWheel} from './wheelEditor'
import {canSend,choices,dialSize,directions,hitSlot,keyFor,loadLayout,pages,refKey,slotIndex,slotName,type Active} from './wheelModel'
import './wheel.css'

type Point={x:number;y:number}
type Press=Point & {id:number;target:Element}
let dismiss:(()=>void)|undefined
const lastPage=new Map<string,number>()
function point(e:PointerEvent){return {x:e.clientX,y:e.clientY}}

function notify(host:HTMLElement,message:string){
  host.querySelector('.wheel-toast')?.remove()
  const toast=document.createElement('aside')
  toast.setAttribute('role','status')
  toast.className='wheel-toast'
  toast.textContent=message
  host.append(toast)
  setTimeout(()=>toast.remove(),1750)
}

// While open, pin the recipient, control grant, catalogue and selected track.
// A refresh or disconnect must never redirect an in-progress gesture.
function show(surface:HTMLElement,current:()=>Active|undefined,at:Point,press?:Press){
  const active=current(),page=active?.link.catalog.current
  if(!active||!page||dismiss)return
  const {hub,link}=active
  const control=link.control,selected=JSON.stringify(link.selected??null)
  const parent=surface.closest('dialog')??document.body
  const key=keyFor(link.robot,page.environment)
  const {slots,warning}=loadLayout(key)
  const items=choices(active,page)
  const target=link.selected
  const caption=link.robot+(target?' · '+(target.kind==='human'?'ID ':'')+target.id:'')
  const box=document.createElement('dialog')
  box.className='wheel-layer'
  box.setAttribute('aria-label','動作ホイール')
  const panel=document.createElement('section')
  const info=document.createElement('p')
  const edit=button('割り当てを編集',()=>{if(valid()){close();editWheel(active,tab)}})
  let tab=lastPage.get(key)??0,hover=-1,moved=false
  const menu=dial(items,slots,commit,setPage)
  menu.bar.append(edit)
  panel.append(menu.bar,menu.ring,info)
  box.append(panel)
  document.body.append(box)
  const events=new AbortController()
  const opts={capture:true,signal:events.signal}
  const valid=()=>surface.isConnected&&surface.getClientRects().length>0&&
    current()?.link===link&&link.control===control&&link.catalog.current===page&&
    hub.links.get(link.peer.generation)===link&&JSON.stringify(link.selected??null)===selected&&
    !!link.control&&link.ready&&Date.now()<Math.min(link.until,link.expires)
  const timer=setInterval(()=>{if(!valid())close()},100)
  function close(){
    if(events.signal.aborted)return
    clearInterval(timer);events.abort()
    dismiss=undefined
    box.close();box.remove()
  }
  function draw(){
    menu.draw(tab,hover,caption,press?'離して決定':'中央で取消')
    const slot=hover<0?null:slots[slotIndex(tab,hover)]
    const item=slot&&items.get(refKey(slot))
    info.textContent=warning||(link.dryRun?'DRY RUN · 実行できません':
      hover>=0?slotName(hover)+'　'+(slot?(slot.alias?slot.alias+' · ':'')+slot.label+(item?.run?'':' · 使用不可'):'未割当'):
      '内周 1〜8　外周 Shift＋1〜8　ホイールで切替　Esc で取消')
  }
  function setPage(n:number){
    tab=(n+pages.length)%pages.length
    lastPage.set(key,tab)
    hover=-1
    draw()
  }
  function commit(i:number){
    if(events.signal.aborted)return
    const slot=i>=0&&slots[slotIndex(tab,i)]
    const item=slot&&items.get(refKey(slot))
    const ok=page&&valid()&&canSend({hub,link},page)
    close()
    if(i<0)return
    if(!slot||!item||!item.run)return notify(parent,'この枠は使用できません')
    if(!ok||!item.run())return notify(parent,'送信できません。接続と選択対象を確認してください')
    notify(parent,link.robot+'　→　'+(slot.alias||item.title)+' を送信')
  }
  dismiss=close
  draw()
  box.showModal()
  const bounds=panel.getBoundingClientRect()
  const limit=(value:number,max:number)=>Math.max(0,Math.min(value,max))
  panel.style.left=limit(at.x-bounds.width/2,innerWidth-bounds.width)+'px'
  panel.style.top=limit(at.y-bounds.height/2,innerHeight-bounds.height)+'px'
  const circle=menu.ring.getBoundingClientRect()
  const center={x:circle.x+circle.width/2,y:circle.y+circle.height/2}
  function highlight(e:PointerEvent){
    // The panel may shift at screen edges. Always target the visible sectors,
    // but a stationary click must only open the menu, even over a shifted ring.
    if(press&&!moved&&Math.hypot(e.clientX-press.x,e.clientY-press.y)<8)return
    const scale=dialSize/circle.width
    const next=hitSlot((e.clientX-center.x)*scale,(e.clientY-center.y)*scale)
    if(press&&next!==-1)moved=true
    if(hover!==next){hover=next;draw()}
  }
  window.addEventListener('pointermove',e=>{
    if(press&&press.id!==e.pointerId)return close()
    if(press)e.stopPropagation()
    highlight(e)
  },opts)
  window.addEventListener('pointerup',e=>{
    if(!press||press.id!==e.pointerId)return
    highlight(e)
    press=undefined
    if(moved)commit(hover)
    else draw()
  },opts)
  window.addEventListener('pointercancel',close,opts)
  window.addEventListener('blur',close,{signal:events.signal})
  window.addEventListener('resize',close,opts)
  document.addEventListener('visibilitychange',close,opts)
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return
    const digit=/^[1-8]$/.test(e.key)?e.key:/^Digit([1-8])$/.exec(e.code)?.[1]
    if(e.key!=='Escape'&&!digit)return
    e.preventDefault();e.stopPropagation()
    if(!e.repeat)commit(e.key==='Escape'?-1:Number(digit)-1+(e.shiftKey?directions.length:0))
  },opts)
  let last=-Infinity
  box.onwheel=e=>{
    e.preventDefault()
    if(e.deltaY&&performance.now()-last>130){last=performance.now();setPage(tab+Math.sign(e.deltaY))}
  }
  box.oncontextmenu=e=>e.preventDefault()
  box.onclick=e=>{if(e.target===box||e.target===panel||e.target===menu.ring)close()}
  box.oncancel=close
  return close
}

export function bindWheel(surface:HTMLElement,current:()=>Active|undefined,orbit=false){
  const listeners=new AbortController()
  const opts={capture:true,signal:listeners.signal}
  let pending:Press|undefined,timer:ReturnType<typeof setTimeout>|undefined
  let close:(()=>void)|undefined
  function available(){
    const a=current()
    return a&&!a.hub.robot&&a.link.ready&&a.link.control&&a.link.catalog.current
  }
  function cancel(){clearTimeout(timer);pending=undefined}
  surface.addEventListener('contextmenu',e=>{if(available())e.preventDefault()},opts)
  surface.addEventListener('pointerdown',e=>{
    cancel()
    if(!e.isPrimary||!(e.target instanceof Element)||!available()||dismiss)return
    const touch=e.pointerType==='touch'
    if(e.button!==2&&!touch)return
    const down={...point(e),id:e.pointerId,target:e.target}
    if(!touch&&!orbit){
      e.preventDefault()
      close=show(surface,current,down,down)
      return
    }
    // Give OrbitControls first claim on a moving right button. Once the hold
    // wins, cancel the underlying tap/drag so release cannot issue gaze.
    pending=down
    timer=setTimeout(()=>{
      if(pending!==down||!available()||dismiss)return
      cancel()
      down.target.dispatchEvent(new PointerEvent('pointercancel',{pointerId:down.id,pointerType:e.pointerType,bubbles:true}))
      close=show(surface,current,down,down)
    },260)
  },opts)
  surface.addEventListener('pointermove',e=>{
    if(pending&&Math.hypot(e.clientX-pending.x,e.clientY-pending.y)>5)cancel()
  },opts)
  surface.addEventListener('pointerup',e=>{
    const down=pending
    cancel()
    if(down&&e.pointerId===down.id&&e.button===2&&available())close=show(surface,current,down)
  },opts)
  surface.addEventListener('pointercancel',cancel,opts)
  surface.addEventListener('pointerleave',cancel,opts)
  window.addEventListener('blur',cancel,{signal:listeners.signal})
  window.addEventListener('keydown',e=>{
    if(e.key.toLowerCase()!=='q'||e.repeat||e.metaKey||e.ctrlKey||e.altKey||
      !surface.matches(':hover')||!available()||dismiss||
      (e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable]')))return
    e.preventDefault()
    const r=surface.getBoundingClientRect()
    close=show(surface,current,{x:r.x+r.width/2,y:r.y+r.height/2})
  },opts)
  return ()=>{cancel();listeners.abort();close?.()}
}
