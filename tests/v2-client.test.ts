import test from 'node:test'
import assert from 'node:assert/strict'
import { readLaunch } from '../src/config/launch'
import { readPreferences } from '../src/config/preferences'
import { V2Client } from '../src/protocol/v2/client'
import { intent } from '../src/protocol/v2/intent'
import { decode, fresh, type Packet } from '../src/protocol/v2/wire'

const op = {name:'operator',memberId:'op-member',generation:1}
const first = {name:'robot',memberId:'r1',generation:11}
const second = {name:'robot2',memberId:'r2',generation:12}

function rig() {
  const packets:Packet[] = []
  const routes = new Map([['robot','MH1'],['robot2','MH2']])
  let active = true
  function browser(user:typeof op, robot='') {
    return new V2Client(user.name,'trial',robot,routes,new Set(['operator']),{
      id:()=>user.memberId,active:()=>active,
      write:line=>packets.push(decode(line)!),change:()=>{},
      bridge:line=>{ packets.push(decode(line)!); return true },
    })
  }
  const a = browser(op), r = browser(first,'MH1'), b = browser(second,'MH2')
  assert.ok(a.open(first))
  const open = packets[0]!
  assert.ok(r.receive(op, JSON.stringify(open)))
  return {a,r,b,packets,open,stop:()=>{active=false}}
}

test('v2 | two machines, real publisher identity, one route and detach per call',()=>{
  const {a,r,b,open,packets,stop} = rig()
  const send = (frame:Packet)=>JSON.stringify(frame)
  assert.equal(b.receive(op,send(open)),false)
  assert.equal(r.receive({...op,memberId:'impostor'},send(open)),false)
  assert.equal(r.receive(op,'gesture=nodding'),false)
  assert.equal(r.receive(op,send({...open,type:'bridge.detached',from:'bridge',
    payload:{operatorMemberId:'op-member',reason:'close'}})),false)
  assert.ok(a.open(second))
  assert.ok(b.receive(op,send(packets.at(-1)!)))
  const l = a.links.get(11)!
  assert.equal(a.command(l,'gesture.play',{name:'nod'}),false)
  l.ready=true
  l.commands=['gesture.play']
  l.control=crypto.randomUUID()
  l.until=Date.now()+1000
  assert.ok(a.command(l,'gesture.play',{name:'nod'}))
  const nod = send(packets.at(-1)!)
  assert.equal(b.receive(op,nod),false)
  assert.ok(r.receive(op,nod))
  assert.equal(packets.at(-1)?.to,'MH1')
  r.detach(r.links.get(1)!,'close')
  assert.equal(packets.at(-1)?.type,'bridge.detached')
  assert.equal(r.receive(op,nod),false)
  assert.equal(r.receive(op,send(open)),false)
  stop()
  a.tick()
  assert.equal(a.links.size,0)
  assert.ok(a.unknown.has('MH1'))
})

test('v2 | stale publication, letterbox, drag end and stale overlays',()=>{
  const l = rig().a.links.get(11)!
  const streamId = crypto.randomUUID()
  l.streams=[{cameraId:'front',streamId,trackId:0,publicationId:'pub',confirmed:true,width:1280,height:720}]
  l.overlays.set(streamId,{until:Date.now()+1000,regions:[]})
  const point = {remotepeerid:'robot',trackid:0,width:800,height:600,x:400,y:300}
  assert.equal(intent(l,{kind:'click',point},'other'),undefined)
  assert.equal(intent(l,{kind:'click',point:{...point,y:50}},'pub'),undefined)
  assert.deepEqual(intent(l,{kind:'click',point},'pub')?.payload.target,
    {kind:'image',cameraId:'front',streamId,x:.5,y:.5})
  assert.ok(intent(l,{kind:'drag',point,hand:'pointing'},'pub'))
  l.overlays.clear()
  assert.equal(intent(l,{kind:'click',point},'pub'),undefined)
  const end = intent(l,{kind:'dragEnd',point:{...point,x:-1},hand:'none'},'pub')
  assert.equal(end?.type,'hand.drag.end')
  assert.deepEqual(Object.keys(end!.payload),['dragId'])
})

test('v2 | TTL boundary, versions and camera mapping never fall back silently',()=>{
  const {open}=rig()
  assert.equal(fresh({...open,ttlMs:500},open.timestamp+400),false)
  assert.equal(fresh({...open,ttlMs:500},open.timestamp+399),true)
  const prefs = readPreferences()
  assert.equal(readLaunch('',prefs).setup.controlProtocol,'v1')
  for (const search of ['?mediaProtocol=v3','?controlProtocol=v2&controlProtocol=v1',
    '?cameraIds=front;;left','?robots=a%3DMH1;b%3DMH1']) {
    assert.equal(readLaunch(search,prefs).setup.invalidProtocol,true)
  }
})
