import {test} from 'node:test'
import assert from 'node:assert/strict'
import {report} from '../scripts/lan/gaze-report.mjs'

const rtc={id:'4',frames:10,local:'host',remote:'host',channels:1,servers:0}
const parts=['HumanHead','HumanLeftHand','HumanRightHand']
const ros=parts.flatMap((part,i)=>{
  const t=10000*i
  return [t+' motion gaze_track '+part+' 4 body controller', (t+5)+' result SENT 4',
    (t+6600)+' motion gaze_stop  0 body ',(t+6605)+' result SENT 4']
}).join('\r\n')
const eye=[{x:0,y:0,z:0},{x:0,y:0,z:0,w:1}]
const poses=parts.flatMap((part,i)=>Array.from({length:90},(_,n)=>({
  t:i*10000+n*100,state:{LeftEye:eye,RightEye:eye},
  people:{4:{[part]:{x:n>66?.1:0,y:0,z:1}}}
})))

test('recognizes both sent records and separates the local rehearsal from a peer run',()=>{
  const r=report(ros,poses,rtc,false)
  assert.equal(r.ok,true)
  assert.equal(r.differentHost,false)
  assert.deepEqual(r.metrics.map(m=>m.part),parts)
  assert.equal(r.metrics[0].follow[0].median,0)
  assert.ok(r.metrics[2].after[1].median>5)
  assert.ok(report(ros,poses,rtc,true).differentHost)
})
test('requires all six dispatches, two measured eyes, live video and a direct connection',()=>{
  for (const invalid of [ros.replace('SENT 4','SENT 3'),ros.replace('gaze_stop','gaze_track'),
    ros.replace('HumanLeftHand','HumanRightHand'),ros+'\n90000 result SENT 4']){
    assert.equal(report(invalid,poses,rtc,true).ok,false)
  }
  for (const data of [[],poses.map(p=>({...p,state:{LeftEye:eye}})),
    poses.filter(p=>p.t%10000<=6600)]) assert.equal(report(ros,data,rtc,true).ok,false)
  for (const invalid of [{frames:0},{remote:'relay'},{channels:0},{servers:1}]){
    assert.equal(report(ros,poses,{...rtc,...invalid},true).ok,false)
  }
})
