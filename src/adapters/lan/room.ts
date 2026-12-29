import type {Connection, Peer, Publication, RoomAdapter, RoomEvent} from '../../session/room'
import type {LiveProvider, MediaPort} from '../../session/transport'
import type {Identity} from '../../protocol/v1/envelope'
import {WebRTCStats} from '../webrtc/stats'
import {LanPeer, type Local} from './peer'
import {Signaling, type Member, type Published, type Signal, type LanOptions} from './signaling'

class LanRoom implements Connection {
  selfId=''
  private signaling: Signaling
  private members=new Map<string,Peer>()
  private local=new Map<string,Local>()
  private pubs=new Map<string,Publication>()
  private peersById=new Map<string,LanPeer>()
  private pending=new Map<string,Promise<LanPeer>>()
  private stats=new WebRTCStats()
  private notify:(e:RoomEvent)=>void=()=>{}
  private disposed=false

  constructor(private cfg:LanOptions, private media:MediaPort) {
    this.signaling=new Signaling(cfg.server,m=>this.signal(m),()=>{
      if (!this.disposed) {
        this.notify({kind:'interrupted'})
        this.notify({kind:'fatal'})
      }
    })
  }
  async join({room,user}:Identity) {
    await this.signaling.open()
    const role=this.cfg.robotId ? {role:'robot',robotId:this.cfg.robotId,token:this.cfg.key}
      : {role:'operator',roomKey:this.cfg.key}
    const joined=await this.signaling.request('join',{room,user,...role})
    this.selfId=joined.memberId
    this.cfg.robots.clear()
    joined.members.forEach(m=>this.addMember(m))
    joined.publications.forEach(p=>this.addPub(p))
  }
  private addMember(m:Member) {
    if (m.role===(this.cfg.robotId?'robot':'operator')) return
    if (m.robotId) this.cfg.robots.set(m.user,m.robotId)
    this.members.set(m.memberId,{id:m.memberId,name:m.user})
  }
  private addPub(m:Published) {
    if (this.members.has(m.publisher)) this.pubs.set(m.publicationId,{id:m.publicationId,publisher:m.publisher,source:m.source})
  }
  private signal(m:Signal) {
    if (this.disposed) return
    switch(m.type) {
      case 'member.joined':
        this.addMember(m)
        this.notify({kind:'members'})
        return
      case 'member.left': {
        const name=this.members.get(m.memberId)?.name
        if (name) this.cfg.robots.delete(name)
        this.members.delete(m.memberId)
        for (const p of this.pubs.values()) if (p.publisher===m.memberId) this.pubs.delete(p.id)
        this.end(m.memberId,false)
        this.notify({kind:'left',memberId:m.memberId})
        return
      }
      case 'published':
      case 'unpublished': {
        if (m.publisher===this.selfId) return
        if (m.type==='published') this.addPub(m)
        else {
          this.pubs.delete(m.publicationId)
          this.peersById.get(m.publisher)?.remove(m.publicationId)
        }
        this.notify({kind:'publications'})
        return
      }
      case 'call.started': {
        const operator=!this.cfg.robotId
        const id=operator?m.robotMemberId:m.operatorMemberId
        if (!this.members.has(id) || this.peersById.has(id)) return
        const peer=new LanPeer(m.callId,id,operator,this.local,this.pubs,(t,data)=>this.signaling.send(t,data),
          code=>{this.cfg.error('LAN_'+code);this.end(id,true)})
        this.peersById.set(id,peer)
        if (!this.pending.has(id)) this.notify({kind:'incoming',memberId:id,dataId:m.callId})
        return
      }
      case 'error':
        this.cfg.error('LAN_'+m.code)
        return
    }
    const peer=[...this.peersById.values()].find(p=>p.id===m.callId)
    if (!peer) return
    if (m.type==='call.closed') {
      if (m.reason==='timeout') this.cfg.error('LAN_ICE_TIMEOUT')
      this.end(peer.remote,false)
    } else peer.handle(m)
  }

  peers() {return [...this.members.values()].filter(q=>[...this.pubs.values()].some(p=>p.publisher===q.id && p.source.kind==='data'))}
  publications() {return [...this.pubs.values()]}
  incomingData(id:string) {
    const peer=this.peersById.get(id)
    return peer?[peer.id]:[]
  }
  observe(fn:(e:RoomEvent)=>void) {
    this.notify=fn
    return ()=>{this.notify=()=>{}}
  }

  private async dial(id:string) {
    const s=await this.signaling.request('call',{targetMemberId:id})
    const peer=this.peersById.get(id)
    if (!peer || peer.id!==s.callId) throw Error('LAN_STALE_CALL')
    return peer
  }
  async subscribe(p:Publication) {
    const id=p.publisher
    let call=this.pending.get(id)
    if (!this.peersById.has(id) && !call) {
      call=this.dial(id).finally(()=>this.pending.delete(id))
      this.pending.set(id,call)
    }
    const peer=this.peersById.get(id) ?? await call
    if (!peer || this.peersById.get(id)!==peer || !this.pubs.has(p.id)) throw Error('LAN_STALE_CALL')
    return peer.subscribe(p)
  }

  private end(id:string,signal:boolean) {
    const peer=this.peersById.get(id)
    if (!peer) return
    this.peersById.delete(id)
    peer.close()
    if (signal) {
      try {this.signaling.send('close',{callId:peer.id})} catch { /* already detached */ }
    }
    this.notify({kind:'left',memberId:id})
  }
  hangup(id:string) {
    this.end(id,true)
    const call=this.pending.get(id)
    if (call) void call.then(p=>{if (p===this.peersById.get(id)) this.end(id,true)},()=>{})
  }

  async publish() {
    const publish=async (p:Local)=>{
      this.local.set(p.id,p)
      try {await this.signaling.request('publish',{publicationId:p.id,source:p.source})}
      catch(e) {this.local.delete(p.id);throw e}
      for (const peer of this.peersById.values()) peer.negotiate()
    }
    await this.media.attach({publish:async input=>{
      const id=crypto.randomUUID()
      const item={id,publisher:this.selfId,source:input.source,track:input.track}
      await publish(item)
      return Object.assign(async()=>{
        this.local.delete(id)
        if (this.disposed) return
        this.signaling.send('unpublish',{publicationId:id})
        for (const peer of this.peersById.values()) {peer.remove(id);peer.negotiate()}
      },{
        publicationId:id,
        setEnabled:async(enabled:boolean)=>{for (const p of this.peersById.values()) p.mute(id,enabled)},
        replaceAudio:(track:MediaStreamTrack)=>{
          item.track=track
          for (const p of this.peersById.values()) p.replace(id,track)
        },
      })
    }})
    await publish({id:crypto.randomUUID(),publisher:this.selfId,source:{kind:'data'}})
  }

  write(line:string) {
    const packet=JSON.parse(line)
    if (packet.v!==2 || packet.memberId!==this.selfId) throw Error('LAN_INVALID_PACKET')
    const targets=this.peers().filter(p=>packet.to===(this.cfg.robotId?p.name:this.cfg.robots.get(p.name)))
    const peer=targets.length===1 && this.peersById.get(targets[0]!.id)
    if (!peer) throw Error('LAN_NO_ROUTE')
    peer.write(line)
  }
  metrics=()=>this.stats.sample([...this.peersById.values()].flatMap(peer=>peer.links()))
  async renew() {}
  async leave() {
    this.disposed=true
    for (const peer of this.peersById.values()) peer.close()
    this.peersById.clear()
    this.signaling.close()
    await this.media.detach()
  }
}

export function lanProvider(cfg:LanOptions):LiveProvider {
  return {id:'lan',label:'LAN',auth:'none',prepare:()=>({
    room(media):RoomAdapter {
      let connected=false, cancelled=false
      return {
        cancel(){cancelled=true},
        async join(identity) {
          for (let n=0;!cancelled;n++) {
            const room=new LanRoom(cfg,media)
            try {
              await room.join(identity)
              if (cancelled) throw Error('LAN_CANCELLED')
              connected=true
              return room
            } catch(e) {
              await room.leave()
              const code=e instanceof Error?e.message:'LAN_SIGNAL_UNAVAILABLE'
              cfg.error(code)
              if (!connected || !['LAN_SIGNAL_UNAVAILABLE','LAN_TIMEOUT','LAN_NAME_IN_USE'].includes(code)) throw e
              await new Promise(r=>setTimeout(r,Math.min(8000,500*2**n)))
            }
          }
          throw Error('LAN_CANCELLED')
        },
      }
    },
  })}
}
