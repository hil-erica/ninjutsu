import type {Camera,Item,Vec,View} from './scene'
export const defaults={
  robots:true,people:true,objects:true,labels:true,overlay:true,beam:true,
  video:false,distance:8,freeFov:41,angle:62,axis:'auto',pan:0,tilt:0,roll:0,
  dx:0,dy:0,dz:0,mode:'body',method:'controller',joint:-1,speed:1,empty:true,
}
export type Settings=typeof defaults
export const limits={
  distance:[.1,16],freeFov:[15,110],angle:[5,170],speed:[.1,4],joint:[-1,31],
  pan:[-180,180],tilt:[-90,90],roll:[-180,180],dx:[-20,20],dy:[-20,20],dz:[-20,20],
} as const
export function preferences(raw:string|null){
  const value={...defaults}
  try{
    const src=JSON.parse(raw||'{}')
    for(const [k,v] of Object.entries(value)){
      const x=src[k]
      if(typeof v==='boolean' && typeof x==='boolean')Object.assign(value,{[k]:x})
      const range=limits[k as keyof typeof limits]
      if(range && Number.isFinite(x) && x>=range[0] && x<=range[1] && (k!=='joint'||Number.isInteger(x)))
        Object.assign(value,{[k]:x})
    }
    if(['auto','horizontal','vertical','diagonal'].includes(src.axis))value.axis=src.axis
    if(['head','body','action'].includes(src.mode))value.mode=src.mode
    if(['action','controller'].includes(src.method))value.method=src.method
  }catch{}
  return value
}
export const displayName=(p:Item)=>p.visual?.name??(p.target.kind==='human'?'ID '+p.target.id:String(p.target.id))
export const selectable=(p:Item)=>p.visual?.look!==false
export function enabled(p:Item,o:Settings){return p.target.kind==='human'?o.people:o.objects}
const rad=Math.PI/180
export function field(c:Camera){
  const [x,y,u,v]=c.k,[w,h]=c.size
  return [(Math.atan(u/x)+Math.atan((w-u)/x))/rad,(Math.atan(v/y)+Math.atan((h-v)/y))/rad]
}
export function sensor(c:Camera,o:Settings):Camera{
  const [w,h]=c.size
  const length=o.axis==='vertical'?h:o.axis==='diagonal'?Math.hypot(w,h):w
  const f=length/(2*Math.tan(o.angle*rad/2))
  const tf=[...c.tf]
  // Move the optical centre in robot space, then apply local pan/tilt/roll.
  for(const i of [0,4,8])tf[i+3]=tf[i+3]!-tf[i]!*o.dx-tf[i+1]!*o.dy-tf[i+2]!*o.dz
  for(const [i,j,angle] of [[0,8,o.pan],[4,8,-o.tilt],[0,4,o.roll]] as const){
    const a=Math.cos(angle*rad),b=Math.sin(angle*rad)
    for(let k=0;k<4;k++){
      const x=tf[i+k]!,y=tf[j+k]!
      tf[i+k]=a*x-b*y
      tf[j+k]=b*x+a*y
    }
  }
  return {...c,tf,k:o.axis==='auto'?c.k:[f,f,w/2,h/2]}
}
// Solve homogeneous projection rows for the point on the chosen depth plane.
// Handles asymmetric principal points, captured window borders and non-square pixels.
export function pointAt(view:View,u:number,v:number,depth:number):Vec|undefined{
  if(![u,v,depth].every(Number.isFinite)||u<0||u>1||v<0||v>1||depth<.1||depth>16)return
  const m=view.matrix
  const rows=[0,4,12].map((i,k)=>[m[i]!,m[i+1]!,m[i+2]!,[u,v,1][k]!*depth-m[i+3]!])
  for(let c=0;c<3;c++){
    for(let j=c+1;j<3;j++)if(Math.abs(rows[j]![c]!)>Math.abs(rows[c]![c]!))
      [rows[j],rows[c]]=[rows[c]!,rows[j]!]
    const pivot=rows[c]![c]!
    if(Math.abs(pivot)<1e-8)return
    rows[c]=rows[c]!.map(x=>x/pivot)
    for(let j=0;j<3;j++)if(j!==c){
      const a=rows[j]![c]!
      rows[j]=rows[j]!.map((x,k)=>x-a*rows[c]![k]!)
    }
  }
  const point=rows.map(r=>r[3]!) as Vec
  if(point.every(Number.isFinite)&&Math.hypot(...point)<=30)return point
}
export function control(o:Settings,item?:Item,action=false){
  return {speed:o.speed,method:o.method,mode:action?'action':o.mode,
    ...(item?.target.kind==='human' && o.joint>=0?{joint:o.joint}:{})}
}
