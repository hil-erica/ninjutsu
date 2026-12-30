import assert from 'node:assert/strict'
import test from 'node:test'
import {sceneFrame,type ScenePayload} from '../src/protocol/v2/sceneCodec'

function data(revision:number):ScenePayload{
  return {revision,frame:'R',sampledAt:1,camera:null,view:null,items:[
    {point:[1,1,1],target:{kind:'human',id:1,trackEpoch:'a'},bones:[],packedBones:'CGQAOP8sAQ=='},
    {point:[1,2,3],target:{kind:'human',id:2,trackEpoch:'b'},bones:[]}]}
}
test('signed mm and partial poses never extend authority or update a reused ID',()=>{
  const full=sceneFrame(undefined,data(1),500,10)!
  assert.deepEqual(full.items[0]!.bones,[8,1.1,.8,1.3])
  const patch={...data(2),baseRevision:1}
  patch.items.pop()
  patch.items[0]!.point[0]=2
  const next=sceneFrame(full,patch,600,100)!
  assert.equal(next.until,500)
  assert.equal(next.items[0]!.bones[1],2.1)
  assert.equal(next.items[1],full.items[1])
  assert.equal(sceneFrame(full,patch,700,550),undefined)
  assert.equal(sceneFrame(next,{...patch,revision:6,baseRevision:4},700,200),undefined)
  patch.items[0]!.target={kind:'human',id:1,trackEpoch:'new'}
  assert.equal(sceneFrame(full,patch,600,150)!.items[0],full.items[0])
})
test('invalid and duplicate packed joints are rejected',()=>{
  for(const bad of ['?','AA==','CGQAOP8sAQhkADj/LAE=']){
    const p=data(1)
    p.items[0]!.packedBones=bad
    assert.equal(sceneFrame(undefined,p,500,1),undefined)
  }
})
test('a lost object keyframe cannot resurrect an old object',()=>{
  const p=data(1)
  p.objectRevision=1
  p.items.unshift({point:[1,1,1],target:{kind:'object',id:'desk'},bones:[],
    visual:{name:'desk',shape:'CUBE',rotation:[0,0,0,1],scale:[1,1,1],color:[1,1,1,1],look:true,pointing:true}})
  const first=sceneFrame(undefined,p,500,1)!
  const same=sceneFrame(first,{...data(2),objectRevision:1},600,50)!
  assert.equal(same.items[0],first.items[0])
  assert.equal(sceneFrame(same,{...data(4),objectRevision:3},800,250)!.items.length,2)
})
