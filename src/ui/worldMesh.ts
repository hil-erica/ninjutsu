import {
  BoxGeometry, Color, CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  Quaternion, Scene, SphereGeometry, Vector3, LineSegments, BufferGeometry, Float32BufferAttribute,
  LineBasicMaterial,
} from 'three'
import { same, type Item, type Scene as Snapshot, type Vec } from '../protocol/v2/scene'
import { selectable, type Settings } from '../protocol/v2/viewModel'

// ROS cylinders are Z-aligned. Set the axis before the non-uniform scale.
const cylinder=()=>new CylinderGeometry(.5,.5,1,20).rotateX(Math.PI/2)
const geometry={CUBE:()=>new BoxGeometry(),SPHERE:()=>new SphereGeometry(.5,24,16),CYLINDER:cylinder}
export function createWorld(group:Scene){
  const bodies=new InstancedMesh(cylinder(),new MeshStandardMaterial({roughness:.57,metalness:.18}),8*96)
  const line=new LineSegments(new BufferGeometry(),new LineBasicMaterial({color:0x70c3ff,transparent:true,opacity:.8}))
  const lines=new Float32BufferAttribute(new Float32Array(8*6),3)
  line.geometry.setAttribute('position',lines)
  line.frustumCulled=false
  group.add(bodies,line)
  const parts=new Map<string,{name:string;point:Vec;direction:Vec}>()
  const objects=new Map<string,Mesh<ReturnType<typeof geometry[keyof typeof geometry]>,MeshStandardMaterial>>()
  const v=new Vector3(),q=new Quaternion(),scale=new Vector3(),mat=new Matrix4(),color=new Color()
  const targets=new Map<Mesh,Item>()
  function update(scene:Snapshot,chosen:Item['target']|undefined,opt:Settings){
    parts.clear()
    bodies.count=0
    let n=0
    if(opt.robots)for(const robot of scene.robots??[]){
      // Keep all poses, including fingers, in a single draw call.
      let head=false
      for(const {name,pose} of robot.parts){
        if(pose.length!==10 || pose.slice(7).some(x=>x<=0))continue
        v.fromArray(pose);q.fromArray(pose,3).normalize();scale.fromArray(pose,7)
        mat.compose(v,q,scale)
        const i=bodies.count++
        bodies.setMatrixAt(i,mat)
        const face=/head|eye/i.test(name)
        bodies.setColorAt(i,color.set(face?0xd4efff:/hand|arm|spine|leg/i.test(name)?0x78b8fb:0x3978c5))
        if(!parts.has(robot.id)||(!head&&face)||/^head$/i.test(name)){
          head=face
          const point=v.toArray() as Vec
          const direction=v.set(1,0,0).applyQuaternion(q).toArray() as Vec
          parts.set(robot.id,{name,point,direction})
        }
      }
    }
    for(const {point,direction} of parts.values()){
      lines.setXYZ(n++,...point)
      v.fromArray(direction).multiplyScalar(.88).add(new Vector3(...point))
      lines.setXYZ(n++,v.x,v.y,v.z)
    }
    line.visible=opt.beam
    line.geometry.setDrawRange(0,n)
    lines.needsUpdate=true
    bodies.instanceMatrix.needsUpdate=true
    if(bodies.instanceColor)bodies.instanceColor.needsUpdate=true
    bodies.computeBoundingSphere()
    targets.clear()
    const keep=new Set<string>()
    for(const item of scene.items){
      const kind=item.visual
      if(!kind)continue
      const id=item.target.id+'-'+kind.shape
      let mesh=objects.get(id)
      if(!mesh){
        mesh=new Mesh(geometry[kind.shape](),new MeshStandardMaterial({side:DoubleSide,roughness:.72}))
        objects.set(id,mesh)
        group.add(mesh)
      }
      keep.add(id)
      mesh.position.set(...item.point)
      mesh.quaternion.set(...kind.rotation).normalize()
      mesh.scale.set(...kind.scale)
      mesh.updateMatrixWorld()
      const material=mesh.material
      const [r,g,b,a]=kind.color
      material.color.setRGB(r,g,b)
      material.emissive.set(same(item.target,chosen)?0xb66b09:0)
      material.transparent=a<1
      material.opacity=a
      material.depthWrite=!material.transparent
      if(selectable(item))targets.set(mesh,item)
    }
    for(const [id,mesh] of objects)if(!keep.has(id)){
      group.remove(mesh)
      mesh.material.dispose();mesh.geometry.dispose();objects.delete(id)
    }
  }
  function dispose(){
    for(const mesh of objects.values()){mesh.material.dispose();mesh.geometry.dispose()}
    line.geometry.dispose();line.material.dispose()
    bodies.dispose();bodies.geometry.dispose();bodies.material.dispose()
  }
  return {parts,targets,update,dispose}
}
