import assert from 'node:assert/strict'
import test from 'node:test'
import { matchVideo, pick, pinhole, same, unity, type Item } from '../src/protocol/v2/scene'

test('scene | optical projection uses principal point and rejects points behind camera',()=>{
  const project = pinhole({frame:'cam',size:[800,400],k:[400,300,380,190],estimated:false,
    tf:[0,-1,0,0,0,0,-1,1,1,0,0,0]})
  assert.deepEqual(project([2,-.1,1.6])?.map(x=>Math.round(x*100)),[50,25,200])
  assert.equal(project([-2,0,1]),undefined)
})

test('scene | Unity clip, publication, timestamp and aspect must agree',()=>{
  const view = {publicationId:'stream',size:[964,647] as [number,number],stamp:500,
    matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,2]}
  assert.deepEqual(unity(view)([.5,1,1]),[.25,.5,2])
  assert.equal(unity(view)([.5,1,3]),undefined)
  assert.ok(matchVideo(view,'stream',964,646,600))
  assert.ok(!matchVideo(view,'stream',964,646,750))
  assert.ok(!matchVideo(view,'old',964,646,500))
  assert.ok(!matchVideo(view,'stream',1920,1080,500))
})

test('scene | closest target wins and reused IDs do not inherit the old selection',()=>{
  const a:Item={target:{kind:'object',id:'mark'},point:[1,0,0],bones:[]}
  const b:Item={target:{kind:'human',id:4,trackEpoch:'1'},point:[2,0,0],bones:[]}
  const spots = [{x:3,y:5,z:2,r:8,item:b},{x:3,y:4,z:1,r:8,item:a}]
  assert.equal(pick(spots,0,0),a)
  assert.equal(pick(spots,12,4),undefined)
  assert.ok(!same(b.target,{kind:'human',id:4,trackEpoch:'2'}))
})
