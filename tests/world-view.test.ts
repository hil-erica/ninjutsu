import {manualPresets,resolveSteps} from '../src/ui/actionSets'
import type {Page} from '../src/protocol/v2/catalog'
import test from 'node:test'
import assert from 'node:assert/strict'
import {cameraMatrix, pinhole, type Camera, type Item} from '../src/protocol/v2/scene'
import {defaults,preferences,field,pointAt,sensor,control,selectable} from '../src/protocol/v2/viewModel'
const cam:Camera={frame:'optical',size:[1600,900],k:[850,840,788,441],
  estimated:false,tf:[0,-1,0,1,0,0,-1,1.5,1,0,0,-.3]}

test('manual FOV supports horizontal, vertical and diagonal, preserving the received K',()=>{
  for(const [axis,i] of [['horizontal',0],['vertical',1]] as const){
    const a=sensor(cam,{...defaults,angle:75,axis})
    assert.ok(Math.abs(field(a)[i]!-75)<1e-6)
  }
  const d=sensor(cam,{...defaults,axis:'diagonal',angle:90})
  assert.ok(Math.abs(d.k[0]-Math.hypot(800,450))<1e-6)
  assert.deepEqual(sensor(cam,defaults).k,[850,840,788,441])
})
test('pan, tilt, roll and translation preserve inverse click projection',()=>{
  const c=sensor(cam,{...defaults,dx:.45,dy:-.6,dz:.3,pan:-40,tilt:14,roll:-3})
  const view=cameraMatrix(c)
  const p=pointAt(view,.85,.14,3.5)!
  const uv=pinhole(c)(p)!
  assert.ok(Math.hypot(uv[0]-.85,uv[1]-.14,uv[2]-3.5)<1e-6)
  assert.equal(pointAt({...view,matrix:Array(16).fill(0)},0,0,3),undefined)
  assert.equal(pointAt(view,.1,.1,40),undefined)
})
test('settings reject unknown strings, bad angles, out-of-range scales and corrupt storage',()=>{
  assert.deepEqual(preferences('['),defaults)
  const p=preferences('{"angle":180,"mode":"custom","speed":5,"joint":1.5,"labels":false}')
  assert.deepEqual(p,{...defaults,labels:false})
  const r=preferences('{"mode":"head","method":"action","joint":15,"speed":0.3}')
  assert.deepEqual(control(r,{target:{kind:'human'}} as Item,true),{mode:'action',method:'action',joint:15,speed:.3})
  assert.equal(selectable({visual:{look:false}} as Item),false)
})
test('saved action sets bind current catalogue IDs and reject a lost or blocked component',()=>{
  const page={catalogId:'generation2',entries:[
    {kind:'motion',label:'nod',entryId:'new',availability:'ready'},
    {kind:'action',label:'greeting',entryId:'second',availability:'ready'},
  ]} as Page
  const steps=[{kind:'motion' as const,label:'nod',speed:.5,intensity:.8,delayMs:50},
    {kind:'action' as const,label:'greeting',speed:1,intensity:1,delayMs:550}]
  const value=resolveSteps(page,steps)
  assert.equal(value?.entryId,'new')
  assert.equal(value?.additional[0]?.entryId,'second')
  assert.equal(value?.additional[0]?.delayMs,550)
  page.entries[1]!.availability='blocked'
  assert.equal(resolveSteps(page,steps),undefined)
  assert.equal(resolveSteps(page,[{...steps[0]!,delayMs:-1}]),undefined)
})
test('manual presets resolve only available components and preserve the delay between hands',()=>{
  const entries=['left','right'].map(s=>({label:'stomach-handgather-'+s+'hand',kind:'motion',availability:'ready'}))
  const data=manualPresets({entries} as Page)
  assert.equal(data.length,3)
  assert.deepEqual(data[0]!.steps.map(v=>v.delayMs),[0,500])
  entries[0]!.availability='blocked'
  assert.equal(manualPresets({entries} as Page).length,1)
})
