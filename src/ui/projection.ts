import { Matrix4, Vector3, PerspectiveCamera } from 'three'
import type { View } from '../protocol/v2/scene'

// M maps ROS base coordinates into homogeneous (u*w, v*w, clipZ, w).
// Its first, second and fourth rows include the Unity client rectangle,
// principal point, axis conversion and the window border captured by SkyWay.
export function frustum(view:View) {
  const a=view.matrix
  if(a.length!==16 || !a.every(Number.isFinite))return
  const m=new Matrix4().fromArray([...a.slice(0,8),...a.slice(12),0,0,0,1]).transpose()
  if(Math.abs(m.determinant())<1e-8)return
  m.invert()
  const origin=new Vector3().applyMatrix4(m)
  const direction=(u:number,v:number)=>new Vector3(u,v,1).applyMatrix4(m).sub(origin)
  const tl=direction(0,0),tr=direction(1,0),bl=direction(0,1),br=direction(1,1)
  const right=tr.clone().sub(tl).normalize(),up=tl.clone().sub(bl).normalize()
  const back=right.clone().cross(up).normalize()
  const depth=-tl.dot(back)
  if(depth<.0001 || Math.abs(right.dot(up))>.005)return
  return {
    origin,
    corners:(distance:number)=>[tl,tr,bl,br].map(v=>v.clone().multiplyScalar(distance/depth).add(origin)),
    align(camera:PerspectiveCamera){
      camera.position.copy(origin)
      camera.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(right,up,back))
      const k=camera.near/depth
      camera.projectionMatrix.makePerspective(tl.dot(right)*k,tr.dot(right)*k,
        tl.dot(up)*k,bl.dot(up)*k,camera.near,camera.far)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      camera.updateMatrixWorld()
    },
  }
}
