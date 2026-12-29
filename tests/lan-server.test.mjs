import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {attachSignal,protocol} from '../server/signaling/hub.mjs'
import {site} from '../server/signaling/server.mjs'

test('LAN signaling checks roles, separates rooms and retires calls on leave',async t=>{
  const origin='https://example.test', token='a'.repeat(32)
  const server=http.createServer(site('.'))
  const hub=attachSignal(server,{rooms:['reception','other'].map(id=>({id,robots:[{user:'bot',robotId:'N2H',token}]})),
    origins:[origin],robotOrigins:[origin]})
  t.after(()=>{hub.stop();server.close()})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const host='127.0.0.1:'+server.address().port
  assert.equal((await fetch('http://'+host+'/server/signaling/hub.mjs')).status,404)
  async function client(user,params={}) {
    const ws=new WebSocket('ws://'+host+'/lan/v1',protocol,{origin})
    const messages=[]
    ws.on('message',raw=>{
      const m=JSON.parse(raw)
      if(m.type==='ping') ws.send(JSON.stringify({...m,type:'pong'}))
      else messages.push(m)
    })
    await once(ws,'open')
    async function take(type){
      for(let n=0;n<100;n++){
        const i=messages.findIndex(m=>m.type===type)
        if(i>=0) return messages.splice(i,1)[0]
        await new Promise(r=>setTimeout(r,10))
      }
      assert.fail(type)
    }
    function send(type,data={}){ws.send(JSON.stringify({type,requestId:crypto.randomUUID(),...data}))}
    send('join',{role:'operator',room:'reception',user,...params})
    return {send,take,ws}
  }
  const a=await client('alice'), b=await client('bot',{role:'robot',token,robotId:'N2H'})
  const operator=await a.take('joined'), robot=await b.take('joined')
  assert.equal((await (await client('alice')).take('error')).code,'NAME_IN_USE')
  assert.equal((await (await client('bot')).take('error')).code,'ROOM_DENIED')
  const d=await client('other',{room:'other'})
  assert.deepEqual((await d.take('joined')).members,[])
  d.send('call',{targetMemberId:robot.memberId})
  assert.equal((await d.take('error')).code,'PEER_LEFT')
  for(const c of [a,b]) c.send('publish',{source:{kind:'data'},publicationId:crypto.randomUUID()})
  await a.take('published'); await a.take('published')
  a.send('call',{targetMemberId:robot.memberId});b.send('call',{targetMemberId:operator.memberId})
  const {callId}=await a.take('call.started')
  assert.equal((await b.take('call.started')).callId,callId)
  assert.equal(hub.counts().calls,1)
  d.send('close',{callId})
  assert.equal((await d.take('error')).code,'STALE_CALL')
  a.ws.close()
  await b.take('call.closed')
  assert.equal(hub.counts().calls,0)
})
