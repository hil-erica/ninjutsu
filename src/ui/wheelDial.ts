import {dialSize,directions,halfSector,pages,radii,refKey,sectorAngle,shortcut,slotIndex,slotName,type Layout,type Choice} from './wheelModel'

export function button(label:string,fn:()=>void){
  const b=document.createElement('button')
  b.type='button'; b.textContent=label; b.onclick=fn
  return b
}

const ns='http://www.w3.org/2000/svg'
function svg<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,string|number>){
  const node=document.createElementNS(ns,tag)
  for(const [key,v] of Object.entries(attrs))node.setAttribute(key,String(v))
  return node
}
function text(x:number,y:number,value:string,cls=''){
  const label=svg('text',{x,y,class:cls})
  label.textContent=value
  return label
}
function short(name:string,limit:number){
  const chars=Array.from(name)
  return chars.length>limit?chars.slice(0,limit-1).join('')+'…':name
}
const mid=dialSize/2
function point(angle:number,r:number){
  return [mid+Math.sin(angle)*r,mid-Math.cos(angle)*r] as const
}
function labelLines(name:string,width:number){
  const chars=Array.from(short(name,width*2))
  const split=chars.length>width?Math.ceil(chars.length/2):chars.length
  return [chars.slice(0,split).join(''),chars.slice(split).join('')] as const
}
export function dial(items:Map<string,Choice>,slots:Layout,onSlot:(i:number)=>void,
    onPage:(i:number)=>void,editor=false){
  const bar=document.createElement('nav')
  bar.className='wheel-pages'
  bar.setAttribute('aria-label','動作ページ')
  const tabs=pages.map((s,i)=>button(s,()=>onPage(i)))
  bar.append(...tabs)
  const ring=svg('svg',{viewBox:'0 0 '+dialSize+' '+dialSize,class:'wheel-ring','aria-label':'動作ホイール 内周8枠・外周8枠',role:'group'})
  const center=svg('g',{class:'wheel-center'})
  const title=text(mid,mid-20,'','wheel-number'),value=text(mid,mid+5,''),hint=text(mid,mid+28,'','wheel-hint')
  center.append(svg('circle',{cx:mid,cy:mid,r:67}),title,value,hint)
  if(!editor){
    center.setAttribute('role','button')
    center.setAttribute('aria-label','取り消す')
    center.onclick=()=>onSlot(-1)
  }
  const sectors=radii.flatMap(({inside,outside},band)=>directions.map((_,dir)=>{
    const i=band*directions.length+dir
    const t=dir*sectorAngle,a=t-halfSector,b=t+halfSector
    const [x,y]=point(t,(inside+outside)/2)
    const group=svg('g',{role:'button',tabindex:0,'data-slot':i,class:band?'outer':'inner'})
    const arc=(r:number,sweep:number)=>' A'+r+' '+r+' 0 0 '+sweep+' '
    const path=svg('path',{d:'M'+point(a,outside)+arc(outside,1)+point(b,outside)+
      ' L'+point(b,inside)+arc(inside,0)+point(a,inside)+' Z'})
    const label=text(x,y+12,''),second=text(x,y+21,'')
    const num=text(x,y-9,shortcut(i),'wheel-number')
    const tip=svg('title',{})
    group.append(path,num,label,second,tip)
    group.onclick=()=>onSlot(i)
    group.onkeydown=e=>{
      if((e.key==='Enter'||e.key===' ')&&!e.repeat){e.preventDefault();onSlot(i)}
    }
    ring.append(group)
    // Horizontal labels have the most room at the top and bottom of the outer ring.
    const width=band&&dir%4===0?8:dir%2===0?5:4
    return {group,num,label,second,tip,y,width}
  }))
  ring.append(center)
  function draw(page:number,index:number,caption:string,instruction:string){
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(page===i)))
    title.textContent=short(caption,16)
    value.textContent=index<0?pages[page]!:slotName(index)
    hint.textContent=instruction
    for(const [i,{group,num,label,second,tip,y,width}] of sectors.entries()){
      const slot=slots[slotIndex(page,i)]
      const item=slot&&items.get(refKey(slot))
      const name=slot?.alias||item?.title||slot?.label||'未割当'
      const disabled=!item?.run
      const reason=!slot?'未割当':disabled?'使用不可':''
      tip.textContent=slotName(i)+' ・ '+name+(disabled&&slot?'（使用不可）':'')
      group.setAttribute('aria-label',tip.textContent)
      group.setAttribute('aria-disabled',String(!editor&&disabled))
      group.classList.toggle('unavailable',disabled)
      group.classList.toggle('active',i===index)
      group.classList.toggle('empty',!slot)
      const [first,last]=labelLines(!slot&&!editor?'—':name,width)
      num.setAttribute('y',String(y-(last?17:8)))
      label.setAttribute('y',String(y+(last?4:13)))
      label.textContent=first
      second.textContent=last
      if(i===index){
        if(!editor)value.textContent=short(name,7)
        if(reason&&!editor)hint.textContent=reason
      }
    }
  }
  return {bar,ring,draw}
}
