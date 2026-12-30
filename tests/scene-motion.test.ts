import {SceneMotion} from '../src/ui/sceneMotion'
import {type Scene} from '../src/protocol/v2/scene'
import assert from 'node:assert/strict'
import test from 'node:test'

function scene(revision:number,x:number,epoch='one'):Scene{
  return {revision,frame:'base',sampledAt:1000,until:1550,camera:null,view:null,
    robots:[{id:'r',parts:[{name:'head',pose:[x,0,0,0,0,x,1-x,1,1,1]}]}],
    items:[{target:{kind:'human',id:5,trackEpoch:epoch},point:[x,0,1],bones:[8,x,0,1]}]}
}
test('independent joint interpolation, normalized slerp and input immutability',()=>{
  const m=new SceneMotion(),next=scene(2,1)
  m.push(scene(1,0),0)
  m.push(next,100)
  const s=m.sample(150)!
  assert.equal(s.items[0]!.bones[1],.5)
  assert.equal(s.items[0]!.point[0],.5)
  assert.ok(Math.abs(s.robots![0]!.parts[0]!.pose[5]!-Math.SQRT1_2)<1e-6)
  assert.equal(next.items[0]!.point[0],1)
  m.sample(205)
  assert.equal(m.moving,false)
})
test('an intermediate packet does not restart other people or interpolate across identity changes',()=>{
  const m=new SceneMotion(),next=scene(2,.8)
  m.push(scene(1,0),0)
  m.push(next,100)
  m.push({...next,revision:3},150)
  assert.equal(m.sample(200)!.items[0]!.point[0],.8)
  assert.equal(m.push(scene(4,0,'two'),210).items[0]!.point[0],0)
  assert.equal(m.push(scene(5,3,'two'),260).items[0]!.point[0],3)
  assert.equal(m.push(scene(6,2.5,'two'),600).items[0]!.point[0],2.5)
  m.reset()
  assert.equal(m.sample(620),undefined)
})
