import {SceneMotion} from './sceneMotion'
import {
  AmbientLight, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute,
  GridHelper, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Quaternion, Raycaster,
  RingGeometry, Scene, SphereGeometry, SRGBColorSpace, Vector2, Vector3, VideoTexture, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { capsules } from '../protocol/v2/body'
import { same, type Scene as Snapshot, type Item, type View, type Vec } from '../protocol/v2/scene'
import { frustum } from './projection'
import {cameraMatrix} from '../protocol/v2/scene'
import {defaults, displayName, selectable, type Settings} from '../protocol/v2/viewModel'
import {createWorld} from './worldMesh'
import { placeLabel, type LabelBox } from './sceneLabels'

export type Feed = {video:HTMLVideoElement; view:View; serial:number}
type Target=Item['target']
const MAX_ITEMS=64
const up=new Vector3(0,1,0)
const green=new Color(0x4ad8bc), amber=new Color(0xffb437), cyan=new Color(0x51b4e5)

export function createViewer(host:HTMLElement, feed:()=>Feed|undefined, select:(item:Item,action?:boolean)=>void, aim:(point:[number,number,number],action:boolean)=>void) {
  const renderer=new WebGLRenderer({antialias:true,alpha:true})
  const canvas=renderer.domElement
  canvas.setAttribute('aria-label','3D空間の視線対象')
  const tags=document.createElement('div')
  tags.className='scene-tags'
  const world=new Scene()
  const environment=createWorld(world)
  let options={...defaults},sensorLock=false,focus=false
  const observer=new PerspectiveCamera(41,1,.04,120)
  observer.up.set(0,0,1)
  observer.position.set(3.65,-9.1,4.1)
  const lens=new PerspectiveCamera(50,1,.04,120)
  const controls=new OrbitControls(observer,canvas)
  controls.target.set(2.55,-1.25,1.1)
  controls.minDistance=1
  controls.maxDistance=28
  controls.maxPolarAngle=Math.PI*.498
  controls.update()
  controls.saveState()
  const key=new DirectionalLight(0xfff9ed,2.3)
  key.position.set(-3,-4,7)
  const fill=new DirectionalLight(0x9bdcff,1.7)
  fill.position.set(2,4,2)
  const grid=new GridHelper(22,22,0x48778b,0x244252)
  grid.rotation.x=Math.PI/2
  const origin=new Mesh(new RingGeometry(.23,.26,48),new MeshBasicMaterial({color:0x78bbff,side:DoubleSide}))
  const robot=new LineSegments(new BufferGeometry().setFromPoints([
    new Vector3(),new Vector3(0,0,1.64),new Vector3(),new Vector3(.64,0,0),
    new Vector3(.64,0,0),new Vector3(.47,.09,0),new Vector3(.64,0,0),new Vector3(.47,-.09,0),
  ]),new LineBasicMaterial({color:0x78bbff}))
  world.add(new AmbientLight(0xe0efff,1.35),key,fill,grid,origin,robot)

  // A cylinder with spherical ends forms a capsule of constant radius even
  // when the measured limb length changes. Three draws for the whole crowd.
  const surface=new MeshStandardMaterial({roughness:.78})
  const shafts=new InstancedMesh(new CylinderGeometry(1,1,1,12,1,true),surface,MAX_ITEMS*20)
  const ends=new InstancedMesh(new SphereGeometry(1,12,8),surface,MAX_ITEMS*40)
  const marks=new InstancedMesh(new OctahedronGeometry(.115),surface,MAX_ITEMS)
  // At crowd scale, joint caps occupy only a few pixels. Keep full detail
  // for smaller scenes and use fewer triangles per instance for crowds.
  const normal=[shafts.geometry,ends.geometry] as const
  const crowd=[new CylinderGeometry(1,1,1,8,1,true),new SphereGeometry(1,8,5)] as const
  const batches:InstancedMesh[]=[shafts,ends,marks]
  for(const mesh of batches)mesh.frustumCulled=false
  const caps=new Map<Vec,number>()
  const owners=new Map(batches.map(mesh=>[mesh,[] as Item[]]))
  world.add(...batches)
  const m=new Matrix4(),q=new Quaternion(),pos=new Vector3(),size=new Vector3()
  const a=new Vector3(),b=new Vector3(),axis=new Vector3()
  function put(mesh:InstancedMesh,item:Item,color:Color) {
    const i=mesh.count++
    mesh.setMatrixAt(i,m)
    mesh.setColorAt(i,color)
    owners.get(mesh)![i]=item
  }
  function populate(scene:Snapshot,selected?:Target) {
    const shape=scene.items.length>=20?crowd:normal
    shafts.geometry=shape[0]
    ends.geometry=shape[1]
    for(const mesh of batches){mesh.count=0;owners.get(mesh)!.length=0}
    for(const item of scene.items.slice(0,MAX_ITEMS)){
      if(item.visual)continue
      const color=same(item.target,selected)?amber:item.target.kind==='human'?green:cyan
      if(item.target.kind==='object'){
        m.makeTranslation(...item.point)
        put(marks,item,color)
        continue
      }
      caps.clear()
      for(const part of capsules(item)){
        a.fromArray(part.a);b.fromArray(part.b)
        const length=axis.subVectors(b,a).length(),r=part.radius
        if(length>.001){
          m.compose(pos.lerpVectors(a,b,.5),q.setFromUnitVectors(up,axis.normalize()),size.set(r,length,r))
          put(shafts,item,color)
        }
        // Adjacent limbs share their joint array and the larger cap
        // encloses the smaller one. Emit that joint only once.
        caps.set(part.a,Math.max(r,caps.get(part.a)??0))
        if(length>.001)caps.set(part.b,Math.max(r,caps.get(part.b)??0))
      }
      for(const [point,r] of caps){
        m.makeScale(r,r,r).setPosition(pos.fromArray(point))
        put(ends,item,color)
      }
    }
    environment.update(scene,selected,options)
    for(const mesh of batches){
      mesh.instanceMatrix.needsUpdate=true
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
      // Raycaster computes the current bounds lazily on a pointer hit.
      mesh.boundingSphere=null
    }
  }
  const panel=new Mesh(new PlaneGeometry(),new MeshBasicMaterial({
    side:DoubleSide,depthWrite:false,depthTest:false,toneMapped:false,
  }))
  // Draw over the grid but below target geometry. Picking never intersects the image.
  grid.renderOrder=-3
  panel.renderOrder=-2
  const rays=new LineSegments(new BufferGeometry(),new LineBasicMaterial({
    color:0x82cbe4,transparent:true,opacity:.52,depthWrite:false,
  }))
  const lines=new Float32BufferAttribute(new Float32Array(48),3)
  rays.geometry.setAttribute('position',lines)
  rays.frustumCulled=panel.frustumCulled=false
  panel.visible=rays.visible=false
  world.add(panel,rays)
  const sensorLines=new LineSegments(new BufferGeometry(),new LineBasicMaterial({color:0xffc675,transparent:true,opacity:.43}))
  const wire=new Float32BufferAttribute(new Float32Array(48),3)
  sensorLines.geometry.setAttribute('position',wire)
  sensorLines.frustumCulled=false
  world.add(sensorLines)
  const sensorLens=new PerspectiveCamera(50,1,.04,120)
  function showSensor(s:Snapshot){
    const c=s.camera,f=c&&frustum(cameraMatrix(c))
    sensorLines.visible=!!f && !sensorLock && !locked && options.beam
    if(f){
      const corners=f.corners(distance)
      let i=0
      for(const [a,b] of [[0,1],[1,3],[3,2],[2,0]] as const){
        for(const p of [f.origin,corners[a]!,corners[a]!,corners[b]!])wire.setXYZ(i++,p.x,p.y,p.z)
      }
      wire.needsUpdate=true
      f.align(sensorLens)
    }
    if(sensorLock && c && f){
      camera=sensorLens
      controls.enabled=false
      host.style.setProperty('--aspect',String(c.size[0]/c.size[1]))
    }else if(camera===sensorLens){
      camera=observer;controls.enabled=true
      host.style.setProperty('--aspect','1.77777778')
    }
  }
  let projection=false,locked=false,distance=8,layout='',serial=-1,dirty=true
  let camera=observer,texture:VideoTexture|undefined
  let current:Snapshot|undefined,selected:Target|undefined
  const motion=new SceneMotion()
  let width=0,height=0,frame=0,lastRender=-Infinity,lastLabels=-Infinity
  let geometryDirty=false

  function clearTexture(){
    texture?.dispose()
    panel.material.map=null
    texture=undefined
    panel.visible=rays.visible=false
    layout=''
    serial=-1
    camera=observer
    controls.enabled=true
    host.style.setProperty('--aspect','1.77777778')
    dirty=true
  }
  function projectVideo(source:Feed){
    const {video,view}=source
    const signature=[view.publicationId,...view.matrix,video.videoWidth,video.videoHeight,distance,locked].join(',')
    if(signature!==layout || !texture || texture.image!==video){
      const f=frustum(view)
      if(!f){if(texture)clearTexture();return}
      if(!texture || texture.image!==video || texture.userData.size!==video.videoWidth+'/'+video.videoHeight){
        texture?.dispose()
        texture=new VideoTexture(video)
        texture.colorSpace=SRGBColorSpace
        texture.userData.size=video.videoWidth+'/'+video.videoHeight
        panel.material.map=texture
        panel.material.needsUpdate=true
      }
      const corners=f.corners(distance)
      const vertices=panel.geometry.getAttribute('position')
      corners.forEach((p,i)=>vertices.setXYZ(i,p.x,p.y,p.z))
      vertices.needsUpdate=true
      let i=0
      for(const [u,v] of [[0,1],[1,3],[3,2],[2,0]] as const){
        for(const p of [f.origin,corners[u]!,corners[u]!,corners[v]!])lines.setXYZ(i++,p.x,p.y,p.z)
      }
      lines.needsUpdate=true
      f.align(lens)
      camera=locked?lens:observer
      controls.enabled=!locked
      host.style.setProperty('--aspect',locked?String(video.videoWidth/video.videoHeight):'1.77777778')
      panel.visible=true
      rays.visible=!locked
      panel.material.color.setScalar(locked?1:.64)
      layout=signature
      dirty=true
    }
    if(serial!==source.serial){serial=source.serial;dirty=true}
  }
  const buttons=new Map<string,HTMLButtonElement>()
  const stems=new Map<string,HTMLElement>()
  function labels(scene:Snapshot){
    // Labels may move away from crowded heads, but retain a leader to the same target.
    const keep=new Set<string>(),occupied:LabelBox[]=[]
    const self=environment.parts.get(scene.frame)
    pos.fromArray(self?.point??[0,0,0]).project(camera)
    const bx=(pos.x+1)*width/2,by=(1-pos.y)*height/2-29
    base.hidden=!options.labels || !self || Math.abs(pos.z)>1 || bx<30 || bx>width-30 || by<14 || by>height-14
    if(!base.hidden){
      base.style.left=bx+'px'
      base.style.top=by+'px'
      base.textContent=scene.frame
      occupied.push({x:bx,y:by,w:Math.min(84,12+scene.frame.length*5)})
    }
    const visible=options.labels?scene.items.filter(selectable).sort((a,b)=>Number(same(b.target,selected))-Number(same(a.target,selected))):[]
    for(const item of visible){
      const key=JSON.stringify(item.target)
      const p=pos.fromArray(item.point)
      p.z+=item.target.kind==='human'?.21:.16
      p.project(camera)
      if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1)continue
      const tipX=(p.x+1)*width/2,tipY=(1-p.y)*height/2
      const half=Math.min(84,10+displayName(item).length*4.4)
      const bounds=placeLabel(tipX,tipY,half,width,height,occupied)
      if(!bounds)continue
      const {x,y}=bounds
      occupied.push(bounds)
      keep.add(key)
      let button=buttons.get(key)
      if(!button){
        button=document.createElement('button')
        button.type='button'
        button.ondblclick=()=>select(item,true)
        button.onclick=()=>select(item)
        const stem=document.createElement('i')
        tags.prepend(stem);stems.set(key,stem)
        tags.append(button);buttons.set(key,button)
      }
      if(button.textContent!==displayName(item))button.textContent=displayName(item)
      button.disabled=!selectable(item)
      const stem=stems.get(key)!
      const length=Math.hypot(x-tipX,y-tipY)
      stem.hidden=length<20
      if(!stem.hidden){
        stem.style.left=tipX+'px';stem.style.top=tipY+'px'
        stem.style.width=length+'px'
        stem.style.transform='rotate('+Math.atan2(y-tipY,x-tipX)+'rad)'
      }
      button.classList.toggle('chosen',same(item.target,selected))
      button.style.left=x+'px'
      button.style.top=y+'px'
    }
    for(const [k,button] of buttons)if(!keep.has(k)){button.remove();buttons.delete(k);stems.get(k)?.remove();stems.delete(k)}
  }
  const base=document.createElement('span')
  tags.append(base)
  const ray=new Raycaster(),uv=new Vector2()
  function hit(e:PointerEvent){
    if(!current || current.until<=Date.now() || (locked&&(!feed()||camera!==lens)))return
    const bounds=canvas.getBoundingClientRect()
    uv.set((e.clientX-bounds.left)/bounds.width*2-1,1-(e.clientY-bounds.top)/bounds.height*2)
    ray.setFromCamera(uv,camera)
    const h=ray.intersectObjects([...batches,...environment.targets.keys()],false)[0]
    if(h && h.instanceId!==undefined)return owners.get(h.object as InstancedMesh)?.[h.instanceId]
    if(h)return environment.targets.get(h.object as Mesh)
    if(!options.empty||(!sensorLock&&!panel.visible&&!options.beam))return
    let point:Vector3|undefined
    if(panel.visible)point=ray.intersectObject(panel,false)[0]?.point
    if(!point && current.camera && !locked){
      const f=frustum(cameraMatrix(current.camera))
      if(f){
        const c=f.corners(distance)
        point=ray.ray.intersectTriangle(c[0]!,c[1]!,c[2]!,false,new Vector3())??
          ray.ray.intersectTriangle(c[1]!,c[2]!,c[3]!,false,new Vector3())??undefined
      }
    }
    if(point && point.length()<=30)
      return {target:{kind:'object',id:'scene_cursor'},point:point.toArray(),bones:[]} as Item
  }
  let lastClick=0,previous:Target|undefined
  let press:{item:Item;x:number;y:number;id:number}|undefined
  canvas.onpointerdown=e=>{
    press=undefined
    if(!e.isPrimary || e.button!==0)return
    const item=hit(e)
    if(item)press={item,x:e.clientX,y:e.clientY,id:e.pointerId}
  }
  canvas.onpointermove=e=>{
    if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>5)press=undefined
  }
  canvas.onpointercancel=()=>{press=undefined}
  canvas.onpointerup=e=>{
    const start=press
    press=undefined
    if(!start || start.id!==e.pointerId || Math.hypot(e.clientX-start.x,e.clientY-start.y)>5)return
    const item=hit(e)
    if(item && same(item.target,start.item.target)){
      const now=performance.now(),double=now-lastClick<300 && same(item.target,previous)
      lastClick=now;previous=item.target
      if(item.target.id==='scene_cursor')aim(item.point,double)
      else select(item,double)
    }
  }
  function redraw(){dirty=true}
  controls.addEventListener('change',redraw)
  function render(){
    frame=requestAnimationFrame(render)
    if(!current || host.hidden)return
    const source=projection?feed():undefined
    if(!source){if(texture)clearTexture()}
    else projectVideo(source)
    if(current.until<=Date.now()){hide();return}
    const now=performance.now()
    if(!dirty && (!motion.moving || now-lastRender<15))return
    lastRender=now
    const moving=motion.moving
    const displayed=motion.sample(now)??current
    if(moving||geometryDirty){
      populate(displayed,selected)
      geometryDirty=false
    }
    if(!locked && dirty)showSensor(current)
    if(focus && camera===observer){
      const item=displayed.items.find(i=>same(i.target,selected))
      if(item){
        const offset=pos.fromArray(item.point).sub(controls.target)
        observer.position.add(offset);controls.target.add(offset)
      }
    }
    if(width!==host.clientWidth || height!==host.clientHeight){
      width=host.clientWidth;height=host.clientHeight
      if(!width||!height)return
      renderer.setPixelRatio(Math.min(1.5,window.devicePixelRatio))
      renderer.setSize(width,height,false)
      observer.aspect=width/height
      observer.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
    if(dirty||now-lastLabels>=65||!motion.moving){labels(displayed);lastLabels=now}
    renderer.render(world,camera)
    dirty=false
  }
  function hide(){
    if(!current)return
    motion.reset()
    current=press=undefined
    clearTexture()
    renderer.clear()
    for(const b of buttons.values())b.remove()
    for(const s of stems.values())s.remove()
    buttons.clear();stems.clear();base.hidden=true
  }
  const resize=new ResizeObserver(redraw)
  host.append(canvas,tags)
  resize.observe(host)
  render()
  return {
    follow(value:boolean){focus=value;dirty=true},
    update(s:Snapshot,target:Target|undefined,show:boolean,align:boolean,metres:number,opt:Settings,sensor:boolean){
      sensorLock=sensor;options=opt
      if(observer.fov!==opt.freeFov){observer.fov=opt.freeFov;observer.updateProjectionMatrix()}
      sensorLines.visible=false
      if(s!==current || !sameSelection(selected,target)){
        if(s.revision!==current?.revision||s.frame!==current.frame)motion.push(s,performance.now())
        else if(s.items.length!==current.items.length||s.items.some((item,i)=>item!==current?.items[i])){
          motion.reset()
          motion.push(s,performance.now())
        }
        current=s;selected=target
        geometryDirty=dirty=true
      }
      projection=show && !sensor;locked=align;distance=metres;dirty=true
    },
    reset(){controls.reset();dirty=true},
    hide,
    dispose(){
      cancelAnimationFrame(frame);resize.disconnect()
      controls.dispose();clearTexture();environment.dispose()
      sensorLines.geometry.dispose();sensorLines.material.dispose()
      for(const mesh of batches)mesh.dispose()
      for(const geometry of [...normal,...crowd,marks.geometry])geometry.dispose()
      surface.dispose()
      for(const obj of [grid,origin,robot,panel,rays]){obj.geometry.dispose();obj.material.dispose()}
      renderer.dispose();renderer.forceContextLoss()
      canvas.remove();tags.remove()
    }
  }
}

function sameSelection(a?:Target,b?:Target){return a===b || (!!a && same(a,b))}
