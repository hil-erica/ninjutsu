import {directions,pages,refKey,type Layout,type Choice} from './wheelModel'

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
function point(angle:number,r:number){
  return [200+Math.sin(angle)*r,200-Math.cos(angle)*r] as const
}
export function dial(items:Map<string,Choice>,slots:Layout,onSlot:(i:number)=>void,
    onPage:(i:number)=>void,editor=false){
  const bar=document.createElement('nav')
  bar.className='wheel-pages'
  bar.setAttribute('aria-label','動作ページ')
  const tabs=pages.map((s,i)=>button(s,()=>onPage(i)))
  bar.append(...tabs)
  const ring=svg('svg',{viewBox:'0 0 400 400',class:'wheel-ring','aria-label':'8方向の動作',role:'group'})
  const center=svg('g',{class:'wheel-center'})
  const title=text(200,177,'','wheel-number'),value=text(200,205,''),hint=text(200,231,'','wheel-hint')
  center.append(svg('circle',{cx:200,cy:200,r:80}),title,value,hint)
  if(!editor){
    center.setAttribute('role','button')
    center.setAttribute('aria-label','取り消す')
    center.onclick=()=>onSlot(-1)
  }
  const sectors=directions.map((d,i)=>{
    const t=i*Math.PI/4,a=t-Math.PI/8+.012,b=t+Math.PI/8-.012
    const [x,y]=point(t,139)
    const group=svg('g',{role:'button',tabindex:0,'data-slot':i})
    const path=svg('path',{d:'M'+point(a,196)+' A196 196 0 0 1 '+point(b,196)+
      ' L'+point(b,84)+' A84 84 0 0 0 '+point(a,84)+' Z'})
    const label=text(x,y+12,'')
    const num=text(x,y-9,(i+1)+'','wheel-number')
    const tip=svg('title',{})
    group.append(path,num,label,tip)
    group.onclick=()=>onSlot(i)
    group.onkeydown=e=>{
      if((e.key==='Enter'||e.key===' ')&&!e.repeat){e.preventDefault();onSlot(i)}
    }
    ring.append(group)
    return {group,label,tip,d}
  })
  ring.append(center)
  function draw(page:number,index:number,caption:string,instruction:string){
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(page===i)))
    title.textContent=short(caption,16)
    value.textContent=index<0?pages[page]!:directions[index]!
    hint.textContent=instruction
    for(const [i,{group,label,tip,d}] of sectors.entries()){
      const slot=slots[page*8+i]
      const item=slot&&items.get(refKey(slot))
      const name=slot?.alias||item?.title||slot?.label||'未割当'
      const disabled=!item?.run
      const reason=!slot?'未割当':disabled?'使用不可':''
      tip.textContent=d+' ・ '+name+(disabled&&slot?'（使用不可）':'')
      group.setAttribute('aria-label',tip.textContent)
      group.setAttribute('aria-disabled',String(!editor&&disabled))
      group.classList.toggle('unavailable',disabled)
      group.classList.toggle('active',i===index)
      label.textContent=short(name,6)
      if(i===index){
        if(!editor)value.textContent=short(name,9)
        if(reason&&!editor)hint.textContent=reason
      }
    }
  }
  return {bar,ring,draw}
}
