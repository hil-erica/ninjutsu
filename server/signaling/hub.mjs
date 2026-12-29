import {randomUUID} from 'node:crypto'
import {WebSocketServer, WebSocket} from 'ws'

export const protocol = 'ninjutsu.lan.v1'
const name = value => typeof value === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,95}$/.test(value) && value !== 'bridge'
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)
const record = value => value && typeof value === 'object' && !Array.isArray(value)
const fields = (o, allowed) => record(o) && Object.keys(o).every(key=>allowed.includes(key))
const send = (p, data) => {
  if (p.ws.readyState !== WebSocket.OPEN) return
  if (p.ws.bufferedAmount > 512*1024) return p.ws.terminate()
  p.ws.send(JSON.stringify(data))
}
function source(s) {
  return fields(s,['kind','track']) && (s.kind === 'camera'
    ? Number.isSafeInteger(s.track) && s.track >= 0 && s.track < 64
    : !('track' in s) && ['audio','data','share_audio','share_display'].includes(s.kind))
}
function member(p) {
  return {memberId:p.id, user:p.user, role:p.role, robotId:p.robotId}
}

// No data channel payloads, credentials or SDP are persisted here.
export function attachSignal(server, {rooms, origins, robotOrigins, maxClients=32, maxRate=160, maxBytes=131072,
  maxPublications=16, negotiationMs=15000, pingMs=1000, expiryMs=3500}) {
  if (!Array.isArray(rooms) || !rooms.length || !origins?.length || !robotOrigins?.length ||
      new Set(rooms.map(r=>r.id)).size!==rooms.length) throw Error('Invalid LAN configuration')
  for (const {id,robots,key} of rooms) {
    if (!name(id) || (key != null && typeof key !== 'string') || !Array.isArray(robots) || !robots.length ||
        robots.some(r=>!name(r.user) || !name(r.robotId) || typeof r.token!=='string' || r.token.length<24) ||
        ['user','robotId','token'].some(k=>new Set(robots.map(r=>r[k])).size!==robots.length)) throw Error('Invalid robot configuration')
  }
  const service = new WebSocketServer({noServer:true, maxPayload:maxBytes, perMessageDeflate:false,
    handleProtocols: offered=>offered.has(protocol) && protocol})
  const clients = new Set(), calls = new Map(), publications = new Map()
  const sameRoom = p => [...clients].filter(q=>q.room && q.room===p.room)
  const tell = (p, data) => sameRoom(p).forEach(q=>send(q,data))
  function end(c,reason) {
    if (!calls.delete(c.id)) return
    for (const p of c.pair) send(p,{type:'call.closed',callId:c.id,reason})
  }
  function remove(p) {
    if (!clients.delete(p) || !p.room) return
    for (const c of calls.values()) if (c.pair.includes(p)) end(c,'left')
    for (const [id, item] of publications) if (item.publisher===p.id) publications.delete(id)
    tell(p,{type:'member.left',memberId:p.id})
  }
  function receive(p,m) {
    const error = code=>send(p,{type:'error',requestId:uuid(m?.requestId)?m.requestId:undefined,code})
    const valid = (...keys)=>fields(m,['type','requestId',...keys]) && uuid(m.requestId)
    if (!record(m) || !uuid(m.requestId)) return error('INVALID_MESSAGE')
    if (m.type==='pong' && valid()) {
      if (p.pings.delete(m.requestId)) p.last = Date.now()
      return
    }
    if (!p.room) {
      const room=rooms.find(r=>r.id===m.room)
      if (m.type!=='join' || !valid('room','role','user','roomKey','robotId','token') || !name(m.user) ||
          !room || !['operator','robot'].includes(m.role)) return error('ROOM_DENIED')
      const robot=room.robots.find(r=>r.user===m.user)
      if (m.role==='robot') {
        if (!robotOrigins.includes(p.origin) || !robot || robot.token!==m.token || robot.robotId!==m.robotId) return error('ROOM_DENIED')
        p.robotId=robot.robotId
      } else if (!origins.includes(p.origin) || robot || m.robotId || m.token || (room.key && room.key!==m.roomKey)) {
        return error('ROOM_DENIED')
      }
      const others=[...clients].filter(q=>q.room===room)
      if (others.some(q=>q.user===m.user)) return error('NAME_IN_USE')
      Object.assign(p,{room,user:m.user,role:m.role})
      send(p,{type:'joined',requestId:m.requestId,memberId:p.id,members:others.map(member),
        publications:[...publications.values()].filter(pub=>others.some(q=>q.id===pub.publisher))})
      for (const q of others) send(q,{type:'member.joined',...member(p)})
      return
    }
    if (m.type==='leave' && valid()) { remove(p); p.ws.close(); return }
    if (m.type==='publish' && valid('publicationId','source') && uuid(m.publicationId) && source(m.source)) {
      const own=[...publications.values()].filter(x=>x.publisher===p.id)
      if (own.length>=maxPublications || publications.has(m.publicationId) ||
          own.some(x=>x.source.kind===m.source.kind && x.source.track===m.source.track)) return error('LIMIT_EXCEEDED')
      const item={publisher:p.id,publicationId:m.publicationId,source:m.source}
      publications.set(item.publicationId,item)
      return tell(p,{type:'published',requestId:m.requestId,...item})
    }
    if (m.type==='unpublish' && valid('publicationId') && publications.get(m.publicationId)?.publisher===p.id) {
      const item=publications.get(m.publicationId)
      if (item.source.kind==='data') return error('INVALID_MESSAGE')
      publications.delete(m.publicationId)
      return tell(p,{type:'unpublished',publisher:p.id,publicationId:m.publicationId})
    }
    if (m.type==='call' && valid('targetMemberId')) {
      const other=sameRoom(p).find(q=>q.id===m.targetMemberId && q.role!==p.role)
      if (!other) return error('PEER_LEFT')
      const pair=p.role==='operator'?[p,other]:[other,p]
      if (pair.some(q=>![...publications.values()].some(x=>x.publisher===q.id && x.source.kind==='data'))) return error('NOT_READY')
      let c=[...calls.values()].find(c=>c.pair[0]===pair[0] && c.pair[1]===pair[1])
      if (!c) {
        c={id:randomUUID(),pair,revision:0,answered:false,started:Date.now(),listening:new Set()}
        calls.set(c.id,c)
      }
      for (const q of pair) send(q,{type:'call.started',callId:c.id,operatorMemberId:pair[0].id,
        robotMemberId:pair[1].id,requestId:p===q?m.requestId:undefined})
      return
    }
    const c=calls.get(m.callId)
    if (!c || !c.pair.includes(p)) return error('STALE_CALL')
    const [o,r]=c.pair, remote=p===o?r:o
    if (m.type==='close' && valid('callId')) return end(c,'close')
    if (m.type==='listening' && valid('callId','subscriptionId') && uuid(m.subscriptionId)) {
      c.listening.add(p)
      if (c.listening.size===2 && !c.ready) {
        c.ready=true
        for (const q of c.pair) send(q,{type:'call.ready',callId:c.id})
      }
      return
    }
    const forward={type:m.type,callId:c.id,memberId:p.id}
    if (m.type==='renegotiate' && p===r && valid('callId')) return send(o,forward)
    if (!Number.isSafeInteger(m.revision) || m.revision<1) return error('INVALID_MESSAGE')
    forward.revision=m.revision
    if (m.type==='ice' && m.revision===c.revision && valid('callId','revision','candidate') &&
        (m.candidate===null || (fields(m.candidate,['candidate','sdpMid','sdpMLineIndex','usernameFragment']) &&
          typeof m.candidate.candidate==='string' && m.candidate.candidate.length<4096))) {
      return send(remote,{...forward,candidate:m.candidate})
    }
    const offering=m.type==='offer' && p===o && m.revision===c.revision+1 && (!c.revision || c.answered)
    const answering=m.type==='answer' && p===r && m.revision===c.revision && !c.answered
    if (!(offering || answering) || !valid('callId','revision','description','tracks','receivers') ||
        !fields(m.description,['type','sdp']) || m.description.type!==m.type || typeof m.description.sdp!=='string' ||
        (offering && (!record(m.receivers) || Object.keys(m.receivers).length>maxPublications ||
          !Object.entries(m.receivers).every(([mid,id])=>/^\d{1,5}$/.test(mid) && publications.get(id)?.publisher===remote.id))) ||
        !record(m.tracks) || Object.keys(m.tracks).length>maxPublications ||
        !Object.entries(m.tracks).every(([mid,id])=>/^\d{1,5}$/.test(mid) && publications.get(id)?.publisher===p.id))
      return error('INVALID_MESSAGE')
    c.revision=m.revision
    c.answered=answering
    if (offering) c.started=Date.now()
    send(remote,{...forward,description:m.description,tracks:m.tracks,receivers:offering?m.receivers:undefined})
  }
  server.on('upgrade',(req,socket,head)=>{
    const origin=req.headers.origin
    if (req.url!=='/lan/v1' || !(origins.includes(origin)||robotOrigins.includes(origin)) ||
        req.headers['sec-websocket-protocol']!==protocol || clients.size>=maxClients) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    service.handleUpgrade(req,socket,head,ws=>{
      const p={ws,origin,id:randomUUID(),last:Date.now(),start:Date.now(),pings:new Set(),count:0}
      clients.add(p)
      ws.on('message',(data,binary)=>{
        if (!clients.has(p)) return
        if (binary || ++p.count>maxRate) {ws.close(1008);remove(p);return}
        try {receive(p,JSON.parse(data.toString()))}
        catch { ws.close(1007);remove(p) }
      })
      ws.on('close',()=>remove(p))
      ws.on('error',()=>ws.terminate())
    })
  })
  const timer=setInterval(()=>{
    const now=Date.now()
    for (const p of clients) {
      if (now-p.last>expiryMs || !p.room && now-p.start>negotiationMs) {p.ws.terminate();remove(p);continue}
      p.count=0
      const requestId=randomUUID()
      if (p.pings.size>=8) p.pings.delete(p.pings.values().next().value)
      p.pings.add(requestId)
      send(p,{type:'ping',requestId})
    }
    for (const c of calls.values()) if ((!c.ready || !c.answered) && now-c.started>negotiationMs) end(c,'timeout')
  },pingMs)
  timer.unref()
  return {
    counts:()=>({clients:clients.size,calls:calls.size,publications:publications.size}),
    stop(){clearInterval(timer); for (const p of clients) p.ws.terminate();service.close()}
  }
}
