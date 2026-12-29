import type { Source } from '../../protocol/v1/metadata'

export interface Member { memberId: string; user: string; robotId?: string; role: 'robot'|'operator' }
export interface Published { publisher: string; publicationId: string; source: Source }
export interface Signal extends Member, Published {
  type: string
  requestId: string
  code: string
  members: Member[]
  publications: Published[]
  callId: string
  operatorMemberId: string
  robotMemberId: string
  revision: number
  description: RTCSessionDescriptionInit
  tracks: Record<string,string>
  receivers: Record<string,string>
  candidate: RTCIceCandidateInit | null
  reason: string
}

export interface LanOptions {
  server: string
  key: string
  robotId: string
  robots: Map<string,string>
  error: (code: string) => void
}

export class Signaling {
  private ws: WebSocket
  private timer: ReturnType<typeof setInterval>
  private last = Date.now()
  private pending = new Map<string, ReturnType<typeof Promise.withResolvers<Signal>>>()
  private closed = false
  constructor(url: string, private receive: (message: Signal)=>void, private lost: ()=>void) {
    this.ws = new WebSocket(url,'ninjutsu.lan.v1')
    this.timer = setInterval(()=>{
      if (Date.now()-this.last>4500) this.close()
    },1000)
    this.ws.onclose = this.ws.onerror = () => this.close()
    this.ws.onmessage = event => {
      if (this.closed) return
      try {
        const m: Signal = JSON.parse(event.data)
        if (m.type==='ping') {
          this.last=Date.now()
          this.send('pong',{},m.requestId)
          return
        }
        const wait = this.pending.get(m.requestId)
        if (wait) {
          this.pending.delete(m.requestId)
          if (m.type==='error') wait.reject(new Error('LAN_'+m.code))
          else wait.resolve(m)
        }
        if (!wait || m.type==='call.started' || m.type==='published') this.receive(m)
      } catch { this.close() }
    }
  }

  async open() {
    await new Promise<void>((resolve,reject)=>{
      this.ws.onopen=()=>resolve()
      this.ws.addEventListener('close',()=>reject(new Error('LAN_SIGNAL_UNAVAILABLE')),{once:true})
    })
  }

  send(type: string, data: object={}, requestId: string=crypto.randomUUID()) {
    if (this.closed || this.ws.readyState!==WebSocket.OPEN) throw new Error('LAN_SIGNAL_UNAVAILABLE')
    this.ws.send(JSON.stringify({type,requestId,...data}))
  }

  async request(type: string, data: object) {
    const id=crypto.randomUUID()
    const p=Promise.withResolvers<Signal>()
    this.send(type,data,id)
    this.pending.set(id,p)
    const timeout=setTimeout(()=>p.reject(new Error('LAN_TIMEOUT')),8000)
    try {return await p.promise}
    finally {clearTimeout(timeout); this.pending.delete(id)}
  }

  close() {
    if (this.closed) return
    this.closed=true
    clearInterval(this.timer)
    this.ws.close()
    for (const p of this.pending.values()) p.reject(new Error('LAN_SIGNAL_UNAVAILABLE'))
    this.pending.clear()
    this.lost()
  }
}
