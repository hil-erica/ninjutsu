import type {Publication,Subscription} from '../../session/room'
import type {Link} from '../webrtc/stats'
import type {Signal} from './signaling'

export interface Local extends Publication {track?: MediaStreamTrack}
const channelName='ninjutsu.control.v2'
const size = (s:string) => new TextEncoder().encode(s).length
const kind=(p: Publication)=>['audio','share_audio'].includes(p.source.kind)?'audio':'video'

// A peer owns clones of the outgoing tracks. A call never stops the device.
export class LanPeer {
  private pc=new RTCPeerConnection({iceServers:[]})
  private channel?: RTCDataChannel
  private revision=0
  private awaiting=false
  private again=false
  private closed=false
  private remoteIds: Record<string,string>={}
  private slots=new Map<string, RTCRtpTransceiver>()
  private clones=new Map<string, MediaStreamTrack>()
  private received=new Map<string, MediaStreamTrack>()
  private ready=false
  private dataId=crypto.randomUUID()
  private receive?: (line:string)=>void
  private waiting=new Map<string,ReturnType<typeof Promise.withResolvers<Subscription>>>()
  private queued=Promise.resolve()
  private timer?: ReturnType<typeof setTimeout>
  constructor(readonly id:string,readonly remote:string,private operator:boolean,
      private local: Map<string,Local>, private pubs: Map<string,Publication>,
      private signal:(type:string, data:object)=>void, private failed:(code:string)=>void) {
    const pc=this.pc
    pc.onconnectionstatechange=()=>{
      clearTimeout(this.timer)
      if (pc.connectionState==='failed') this.fail('ICE_FAILED')
      else if (pc.connectionState==='disconnected') this.timer=setTimeout(()=>this.fail('ICE_FAILED'),3000)
    }
    pc.onicecandidate=e=>{
      if (!this.closed) this.send('ice',{revision:this.revision,candidate:e.candidate?.toJSON()??null})
    }
    pc.ontrack=e=>{
      const id=this.remoteIds[e.transceiver.mid!]
      const pub=id && this.pubs.get(id)
      if (!id || !pub || pub.publisher!==remote || kind(pub)!==e.track.kind) return
      this.received.set(id,e.track)
      this.resolve(id)
    }
    pc.ondatachannel=e=>this.bind(e.channel)
    if (operator) {
      this.bind(pc.createDataChannel(channelName,{ordered:true}))
      this.negotiate()
    }
  }

  private send(type:string,data:object={}) {
    if (this.closed) return
    try {this.signal(type,{callId:this.id,...data})}
    catch {this.fail('SIGNAL_UNAVAILABLE')}
  }
  private fail(code:string) {if (!this.closed) this.failed(code)}
  private bind(ch:RTCDataChannel) {
    if (this.channel || ch.label!==channelName || !ch.ordered || ch.maxRetransmits!==null || ch.maxPacketLifeTime!==null) {
      this.fail('DATA_CHANNEL'); return
    }
    this.channel=ch
    ch.onmessage=e=>{
      if (!this.closed && typeof e.data==='string' && e.data.length<=32768 && size(e.data)<=32768) this.receive?.(e.data)
    }
    ch.onclose=ch.onerror=()=>this.fail('DATA_CHANNEL')
    const listen=()=>{
      if (!this.operator) for (const id of this.waiting.keys()) this.resolve(id)
      this.send('listening',{subscriptionId:this.dataId})
    }
    if (ch.readyState==='open') listen()
    else ch.onopen=listen
  }

  write(line:string) {
    const ch=this.channel
    if (!this.ready || this.closed || ch?.readyState!=='open' || size(line)>32768 || ch.bufferedAmount>65536)
      throw new Error('LAN_DATA_UNAVAILABLE')
    ch.send(line)
  }

  subscribe(pub:Publication) {
    const p=Promise.withResolvers<Subscription>()
    this.waiting.set(pub.id,p)
    this.resolve(pub.id)
    return p.promise
  }

  private resolve(id:string) {
    const p=this.waiting.get(id)
    if (!p) return
    const track=this.received.get(id)
    if (track) {
      p.resolve({id:crypto.randomUUID(),track,unsubscribe:async()=>{this.received.delete(id)}})
    } else if ((this.ready || (!this.operator && this.channel?.readyState==='open')) && this.pubs.get(id)?.source.kind==='data') {
      p.resolve({id:this.dataId,listen:fn=>{
        this.receive=fn
        return ()=>{this.receive=undefined}
      },unsubscribe:async()=>{this.receive=undefined}})
    } else return
    this.waiting.delete(id)
  }

  private run(step:()=>Promise<void>) {
    this.queued=this.queued.then(()=>this.closed?undefined:step()).catch(()=>this.fail('NEGOTIATION'))
  }

  // O assigns a distinct m-line per publication, including several video
  // sources of the same kind. R answers on exactly those transceivers.
  negotiate() {
    if (!this.operator) {this.send('renegotiate');return}
    this.run(async()=>{
      if (this.awaiting) {this.again=true;return}
      this.awaiting=true
      this.revision++
      const next=new Map<string,RTCRtpTransceiver>()
      for (const pub of [...this.local.values(),...this.pubs.values()]) {
        if (pub.source.kind==='data' || (!this.local.has(pub.id) && pub.publisher!==this.remote)) continue
        const existing=this.slots.get(pub.id)
        if (existing) {next.set(pub.id,existing);continue}
        const track=this.local.get(pub.id)?.track
        if (track) {
          const clone=track.clone()
          this.clones.set(pub.id,clone)
          next.set(pub.id,this.pc.addTransceiver(clone,{direction:'sendonly'}))
        } else next.set(pub.id,this.pc.addTransceiver(kind(pub),{direction:'recvonly'}))
      }
      for (const [id,t] of this.slots) if (!next.has(id)) t.stop()
      this.slots=next
      await this.pc.setLocalDescription(await this.pc.createOffer())
      const tracks:Record<string,string>={}, receivers:Record<string,string>={}
      for (const [id,t] of next) {
        const map=this.local.has(id)?tracks:receivers
        map[t.mid!]=id
      }
      this.send('offer',{revision:this.revision,description:this.pc.localDescription!.toJSON(),tracks,receivers})
    })
  }

  handle(m:Signal) {
    if (m.type==='renegotiate') {this.negotiate();return}
    if (m.type==='call.ready') {
      this.ready=true
      for (const id of this.waiting.keys()) this.resolve(id)
      return
    }
    this.run(async()=>{
      if (m.type==='ice') {
        if (m.revision===this.revision && m.candidate) await this.pc.addIceCandidate(m.candidate)
        return
      }
      if (m.type==='offer' && !this.operator && m.revision===this.revision+1) {
        this.revision=m.revision
        this.remoteIds=m.tracks
        await this.pc.setRemoteDescription(m.description)
        const tracks:Record<string,string>={}
        for (const t of this.pc.getTransceivers()) {
          const id=m.receivers?.[t.mid!]
          const track=id && this.local.get(id)?.track
          if (!id || !track) continue
          if (!this.clones.has(id)) this.clones.set(id,track.clone())
          await t.sender.replaceTrack(this.clones.get(id)!)
          t.direction='sendonly'
          this.slots.set(id,t)
          tracks[t.mid!]=id
        }
        await this.pc.setLocalDescription(await this.pc.createAnswer())
        this.send('answer',{revision:this.revision,description:this.pc.localDescription!.toJSON(),tracks})
      } else if (m.type==='answer' && this.operator && m.revision===this.revision) {
        this.remoteIds=m.tracks
        await this.pc.setRemoteDescription(m.description)
        this.awaiting=false
        if (this.again) {this.again=false;this.negotiate()}
      }
    })
  }
  remove(id:string) {
    this.waiting.get(id)?.reject(new Error('Unpublished'))
    this.waiting.delete(id)
    this.clones.get(id)?.stop()
    this.clones.delete(id)
    this.received.delete(id)
    if (!this.operator) this.slots.delete(id)
  }
  mute(id:string, enabled:boolean) {
    const clone=this.clones.get(id)
    if (clone) clone.enabled=enabled
  }
  replace(id:string,track:MediaStreamTrack) {
    const t=this.slots.get(id)
    if (!t) return
    this.clones.get(id)?.stop()
    const clone=track.clone()
    this.clones.set(id,clone)
    void t.sender.replaceTrack(clone).catch(()=>this.fail('MEDIA'))
  }
  links():Link[] {
    const links:Link[]=[]
    for (const p of [...this.local.values(),...this.pubs.values()]) {
      const sending=this.local.has(p.id)
      if (sending || p.publisher===this.remote) links.push({pc:this.pc,peerId:this.remote,mode:'p2p',
        direction:sending?'send':'receive',source:p.source,trackId:(sending?this.clones:this.received).get(p.id)?.id})
    }
    return links
  }
  close() {
    this.closed=true
    clearTimeout(this.timer)
    for (const w of this.waiting.values()) w.reject(new Error('Call closed'))
    this.waiting.clear()
    this.channel?.close()
    this.pc.close()
    for (const track of [...this.clones.values(),...this.received.values()]) track.stop()
  }
}
