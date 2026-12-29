import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { capsules } from '../src/protocol/v2/body'
import { cameraView, pick, unity, type Scene, type Item, type View, type Vec } from '../src/protocol/v2/scene'
import { placeLabel, type LabelBox } from '../src/ui/sceneLabels'
import { frustum } from '../src/ui/projection'

const item:Item={target:{kind:'human',id:4,trackEpoch:'s'},point:[3,0,1.6],bones:[
  0,3,0,1, 1,3,0,1.3, 5,3,-.2,1.4, 6,3,-.35,1.2, 7,3,9,1,
]}

test('capsules | only observed, physically adjacent joints and head are selectable',()=>{
  const shapes=capsules(item)
  assert.equal(shapes.length,3)
  assert.equal(shapes[0]!.radius,.126)
  const other:Item={target:{kind:'object',id:'table'},point:[3,1,0],bones:[]}
  assert.deepEqual(capsules(other),[])
  const spots=[{x:0,y:0,z:2,r:10,item,end:[100,0,4] as Vec},{x:60,y:0,z:3.1,r:25,item:other}]
  assert.equal(pick(spots,50,9),item)
  assert.equal(pick(spots,61,5),other)
  assert.equal(pick(spots,23,11),undefined)
})

test('projection | off-centre Unity image round-trips at every plane distance',()=>{
  // Camera (1,-4,2) faces +Y, looking across the ROS base frame.
  const view:View={stamp:42,size:[1000,600],publicationId:'id',
    matrix:[.6,.49,0,1.36, 0,.54,-1,4.16, 0,1,0,3.92, 0,1,0,4]}
  const f=frustum(view)!
  assert.ok(f.origin.distanceTo(new Vector3(1,-4,2))<1e-6)
  const lens=new PerspectiveCamera(45,1,.04,120)
  f.align(lens)
  for(const d of [1,5.5,14])f.corners(d).forEach((p,i)=>{
    const [u,v]=unity(view)(p.toArray())!
    assert.ok(Math.abs(u-i%2)<1e-5 && Math.abs(v-Math.floor(i/2))<1e-5)
    const ndc=p.project(lens)
    assert.ok(Math.abs(ndc.x-2*u+1)<1e-5 && Math.abs(ndc.y+2*v-1)<1e-5)
  })
  assert.equal(frustum({...view,matrix:Array(16).fill(0)}),undefined)
})

test('projection | only matched rectified measured camera streams can supply a fallback view',()=>{
  const s:Scene={revision:1,frame:'N2H',sampledAt:510,items:[],view:null,until:900,
    camera:{frame:'front',size:[800,400],k:[400,300,380,190],estimated:false,
      tf:[0,-1,0,0,0,0,-1,1,1,0,0,0]}}
  const stream={confirmed:true,cameraId:'front',streamId:'id',publicationId:'pub',trackId:0,width:800,height:400}
  const choose=(t=500)=>cameraView(s,[stream],'pub',800,400,t,true)
  const view=choose()!
  assert.deepEqual(unity(view)([2,-.1,1.6])?.map(v=>Math.round(v*100)),[50,25,200])
  assert.ok(frustum(view))
  assert.equal(choose(700),undefined)
  assert.equal(cameraView(s,[stream],'pub',800,400,500,false),undefined)
  s.camera!.estimated=true
  assert.equal(choose(),undefined)
  s.camera!.estimated=false
  stream.confirmed=false
  assert.equal(choose(),undefined)
  stream.confirmed=true
  stream.cameraId='other'
  assert.equal(choose(),undefined)
  stream.cameraId='front'
  s.view={...view,publicationId:'obsolete'}
  assert.equal(choose(),undefined)
})

test('viewer | crowded labels avoid the robot and one another',()=>{
  const boxes:LabelBox[]=[{x:200,y:80,w:38}]
  for(const w of [80,22,22,23,23,23,23,23]){
    const b=placeLabel(204,90,w,600,400,boxes)!
    assert.ok(b && b.x>=w && b.x<=600-w)
    assert.ok(!boxes.some(other=>Math.abs(other.x-b.x)<w+other.w && Math.abs(other.y-b.y)<26))
    boxes.push(b)
  }
})
