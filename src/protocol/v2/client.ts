import {sceneFrame,type ScenePayload} from './sceneCodec'
import type { Sender } from '../../control/route'
import type { Operation } from '../v1/operations'
import { decode, encode, fresh, type Packet, type Stream, type Region } from './wire'
import type { Scene } from './scene'
import { intent } from './intent'
import { Catalog, type Entry } from './catalog'

type Ports = {
  id: () => string | undefined
  unityPublication?: () => string | undefined
  active: (s: Sender) => boolean
  write: (line: string) => void
  bridge: (line: string) => boolean
  change: () => void
}
export type Link = {
  peer: Sender; robot: string; session: string; seq: number; incoming: number
  ready: boolean; expires: number; heartbeat: number; renewal: number; until: number
  control?: string; grant?: string; opening?: string; pendingUntil: number
  command: string; commands: string[]; gestures: string[]; modes: string[]
  snapshots: Map<string, number>; streams: Stream[]; dryRun: boolean; mode: string
  overlays: Map<string, { regions: Region[]; until: number }>
  results: Map<string, number>
  catalog: Catalog
  shared?: boolean; scene?: Scene; sceneRequested?: boolean; selected?: Scene['items'][number]['target']
  playback?: { id:string; label:string }
  question?: { id: string; label: string; options: {id: string; label: string}[]; until: number }
  drag?: string; analog: Map<string,string>
}
function link(peer: Sender, robot: string, session: string): Link {
  return {peer, robot, session, seq:0, incoming:0, ready:false, expires:Date.now()+3000,
    heartbeat:0, renewal:0, until:0, pendingUntil:0, command:'接続中', commands:[], gestures:[], modes:[],
    catalog:new Catalog(), snapshots:new Map(), streams:[], dryRun:true, mode:'', overlays:new Map(), results:new Map(), analog:new Map()}
}

const responses = new Set(['session.ready','session.alive','session.close','control.granted',
  'control.denied','control.revoked','state.snapshot','robot.capabilities','overlay.update','scene.update',
  'dialog.request','dialog.closed','command.result','error','catalog.page','catalog.changed'])

export class V2Client {
  readonly links = new Map<number, Link>()
  private closed = new Map<string, number>()
  readonly unknown = new Set<string>()
  private timer?: ReturnType<typeof setInterval>
  constructor(private user: string, private room: string, readonly robot: string,
    private targets: Map<string,string>, private operators: Set<string>, private ports: Ports) {}

  start() { this.timer ??= setInterval(() => this.tick(), 200) }
  dispose() {
    clearInterval(this.timer)
    for (const l of this.links.values()) this.detach(l, 'close')
  }

  private write(l: Link, type: string, payload: Packet['payload'], control=false, replyTo?: string) {
    const memberId = this.ports.id()
    if (!memberId || !this.ports.active(l.peer)) return
    const id = crypto.randomUUID()
    try {
      const packet: Packet = {v:2, id, room:this.room, memberId, from:this.user, to:l.robot,
        type, seq:++l.seq, sessionId:l.session, timestamp:Date.now(), payload,
        ttlMs:type.endsWith('.update') ? 200 : control ? 500 : 3000}
      if (control) packet.controlId = l.control
      if (replyTo) packet.replyTo = replyTo
      this.ports.write(encode(packet))
      return id
    } catch { l.command = '送信失敗' }
  }

  open(peer: Sender) {
    const robot = this.targets.get(peer.name)
    if (this.robot || !robot || this.links.has(peer.generation)) return false
    const l = link(peer, robot, crypto.randomUUID())
    this.links.set(peer.generation, l)
    l.opening = this.write(l, 'session.open', {robotMemberId:peer.memberId})
    if (!l.opening) this.links.delete(peer.generation)
    this.ports.change()
    return !!l.opening
  }

  refresh(l: Link) {
    if (!this.robot && l.ready && this.links.get(l.peer.generation) === l) this.write(l,'state.get',{})
  }

  loadCatalog(l: Link) {
    if (this.robot || !l.ready || !l.commands.includes('catalog.get') || Date.now() >= l.expires ||
        this.links.get(l.peer.generation) !== l) return
    l.catalog.load(payload => this.write(l,'catalog.get',payload))
    this.ports.change()
  }

  play(l: Link, item: Entry, scale?:{speed:number;intensity:number}) {
    const source = l.catalog.current
    if (!source || l.playback || l.dryRun || item.availability !== 'ready' || !source.entries.includes(item)) return false
    return this.command(l,'catalog.play',{catalogId:source.catalogId,entryId:item.entryId,kind:item.kind,
      ...(scale && l.commands.includes('face.play') && (scale.speed!==1||scale.intensity!==1)?scale:{})})
  }

  acquire(l: Link) {
    if (this.robot || !l.ready || l.control || l.grant || Date.now() >= l.expires ||
        this.links.get(l.peer.generation) !== l) return
    l.grant = this.write(l, 'control.acquire', {})
    l.pendingUntil = Date.now()+11000
    if (l.grant) l.command = 'ローカル承認待ち'
    this.ports.change()
  }

  private clear(l: Link) {
    l.scene = l.sceneRequested = undefined
    l.control = l.grant = l.drag = l.question = undefined
    l.analog.clear()
    l.until = l.renewal = l.pendingUntil = 0
  }

  release(l: Link) {
    if (l.control) this.write(l, 'control.release', {}, true)
    this.clear(l)
    l.command = '操作権解除'
    this.ports.change()
  }

  detach(l: Link, reason: 'close'|'suspended'|'ended'|'replaced') {
    if (this.links.get(l.peer.generation) !== l) return
    this.links.delete(l.peer.generation)
    l.catalog.clear()
    if (l.results.size) this.unknown.add(l.robot)
    this.closed.set(l.session, Date.now() + 31000)
    this.clear(l)
    const memberId = this.ports.id()
    if (this.robot) {
      if (memberId) this.ports.bridge(encode({v:2,id:crypto.randomUUID(),type:'bridge.detached',
        from:'bridge',to:l.robot,room:this.room,memberId,sessionId:l.session,seq:1,
        timestamp:Date.now(),ttlMs:3000,payload:{operatorMemberId:l.peer.memberId,reason}}))
    } else this.write(l,'session.close',{code:'DISCONNECTED'})
  }

  prune() {
    for (const l of this.links.values()) if (!this.ports.active(l.peer)) this.detach(l,'suspended')
  }

  disconnected() {
    if (this.robot) {
      for (const l of this.links.values()) this.closed.set(l.session, Date.now()+31000)
      this.links.clear()
    }
  }

  tick() {
    const now = Date.now()
    this.prune()
    for (const [id,end] of this.closed) if (now >= end) this.closed.delete(id)
    for (const l of this.links.values()) {
      if (now >= l.expires) {
        this.detach(l,'ended')
        this.ports.change()
        continue
      }
      if (this.robot || !l.ready) continue
      if (now >= l.heartbeat) {
        this.write(l,'session.heartbeat',{})
        l.heartbeat = now + 1000
      }
      if ((l.control && now >= l.until) || (l.grant && now >= l.pendingUntil)) {
        this.clear(l)
        l.command = '期限切れ'
        this.ports.change()
      }
      if (l.scene && now >= l.scene.until) { l.scene = undefined; this.ports.change() }
      if (l.control && !l.shared && !l.grant && now >= l.renewal) {
        l.grant = this.write(l,'control.renew',{},true)
        l.pendingUntil = l.until
        l.renewal = now + 2000
      }
      if (l.catalog.pending && now >= l.catalog.pending.until) {
        l.catalog.clear('応答なし')
        this.ports.change()
      }
      if (l.question && now >= l.question.until) { l.question = undefined; this.ports.change() }
      for (const [key, o] of l.overlays) {
        if (now >= o.until) { l.overlays.delete(key); this.ports.change() }
      }
      for (const [id, end] of l.results) {
        if (now >= end) {
          l.results.delete(id)
          if (l.playback?.id === id) l.playback = undefined
          l.command = '結果不明'
          this.ports.change()
        }
      }
    }
  }

  receive(sender: Sender, raw: unknown) {
    if (!this.ports.active(sender)) return false
    const p = decode(raw)
    if (!p || p.room !== this.room || p.memberId !== sender.memberId || p.type.startsWith('media.')) return false
    const existing = this.links.get(sender.generation)
    if (this.robot) {
      if (p.to !== this.robot || p.from !== sender.name || (!this.operators.has('*') && !this.operators.has(sender.name))
        || p.type === 'bridge.detached' || (responses.has(p.type) && p.type !== 'session.close')) return false
      let l = existing
      if (p.type === 'session.open') {
        if (p.payload.robotMemberId !== this.ports.id() || !fresh(p) || p.seq !== 1 ||
            this.closed.has(p.sessionId) || this.closed.size > 512) return false
        if (l && l.session !== p.sessionId) this.detach(l,'replaced')
        if (!l || l.session !== p.sessionId) l = link(sender,this.robot,p.sessionId)
      }
      if (!l || p.sessionId !== l.session || sender.memberId !== l.peer.memberId) return false
      if (p.type === 'session.close') { this.detach(l,'close'); return true }
      if (!this.ports.bridge(typeof raw === 'string' ? raw : encode(p))) return false
      if (p.type === 'session.open') this.links.set(sender.generation,l)
      if (p.type === 'session.heartbeat' && p.seq > l.incoming && fresh(p)) {
        l.incoming = p.seq
        l.expires = Date.now()+3000
      }
      return true
    }
    if (!existing || existing.peer.memberId !== sender.memberId || existing.robot !== p.from ||
        p.to !== this.user || p.sessionId !== existing.session || !responses.has(p.type) ||
        p.seq <= existing.incoming || !fresh(p)) return false
    existing.incoming = p.seq
    this.apply(existing,p)
    this.ports.change()
    return true
  }

  fromGateway(raw: string) {
    const p = decode(raw)
    if (!p || !this.robot || p.from !== this.robot || p.memberId !== this.ports.id() ||
        p.room !== this.room || !responses.has(p.type) || !fresh(p)) return
    const l = [...this.links.values()].find(item => item.session === p.sessionId && item.peer.name === p.to)
    if (!l || !this.ports.active(l.peer)) return
    try {
      if (p.type === 'scene.update' && p.payload.view) {
        const pub = this.ports.unityPublication?.()
        p.payload.view = pub ? {...(p.payload.view as object),publicationId:pub} : null
        raw = encode(p)
      }
      this.ports.write(raw)
      if (p.type === 'session.close') this.detach(l,'ended')
    } catch { this.detach(l,'ended') }
  }

  private apply(l: Link,p: Packet) {
    const data = p.payload
    const now = Date.now(), age = Math.max(0,now - p.timestamp + 100)
    const key = p.type + String(data.streamId ?? '')
    if ('revision' in data) {
      if ((l.snapshots.get(key) ?? 0) >= Number(data.revision)) return
      l.snapshots.set(key,Number(data.revision))
    }
    switch (p.type) {
      case 'session.ready':
        if (l.ready || p.replyTo !== l.opening) return
        l.ready = true
        l.dryRun = !!data.dryRun
        l.expires = now + 3000
        l.shared = !!data.roomControlId
        if (l.shared) {
          l.control = String(data.roomControlId)
          l.until = l.expires
        }
        l.command = l.shared ? '操作可能' : '閲覧のみ'
        this.write(l,'session.heartbeat',{})
        l.heartbeat = now + 1000
        break
      case 'session.alive':
        l.expires = now + 3000
        if (l.shared && l.control) l.until = l.expires
        break
      case 'session.close':
        if (l.results.size) this.unknown.add(l.robot)
        this.links.delete(l.peer.generation)
        this.clear(l)
        break
      case 'control.granted':
        if (!l.ready || now >= l.expires || !l.grant || l.grant !== p.replyTo || now >= l.pendingUntil ||
            (l.control && l.control !== data.controlId) || Number(data.leaseMs) <= age) return
        l.control = String(data.controlId)
        l.grant = undefined
        l.until = now + Number(data.leaseMs) - age
        l.renewal = now + 2000
        this.subscribe(l)
        if (l.command === 'ローカル承認待ち') l.command = '操作可能'
        break
      case 'control.denied':
        if (p.replyTo !== l.grant) return
        this.clear(l)
        l.command = String(data.code)
        break
      case 'control.revoked':
        if (l.control !== data.controlId) return
        this.clear(l)
        l.command = String(data.code)
        break
      case 'robot.capabilities':
        l.commands = data.commands as string[]
        this.subscribe(l)
        l.gestures = data.gestures as string[]
        l.modes = data.modes as string[]
        if (!l.commands.includes('catalog.get')) l.catalog.clear()
        else if (!l.catalog.current && !l.catalog.pending && !l.catalog.error) this.loadCatalog(l)
        break
      case 'catalog.changed':
        this.loadCatalog(l)
        break
      case 'catalog.page':
        l.catalog.receive(p,payload => this.write(l,'catalog.get',payload))
        break
      case 'scene.update':
        if (l.sceneRequested && l.control && data.frame === l.robot){
          const scene=sceneFrame(l.scene,data as ScenePayload,now+p.ttlMs-age,now)
          if(scene)l.scene=scene
        }
        break
      case 'state.snapshot':
        l.selected = data.selected as Link['selected']
        l.mode = String(data.mode)
        l.streams = data.streams as Stream[]
        for (const id of l.overlays.keys()) {
          if (!l.streams.some(s => s.streamId === id && s.confirmed)) l.overlays.delete(id)
        }
        if (l.control && data.authority !== 'mine') this.clear(l)
        break
      case 'overlay.update':
        if (l.streams.some(s => s.confirmed && s.streamId === data.streamId && s.cameraId === data.cameraId)) {
          l.overlays.set(String(data.streamId), {regions:data.regions as Region[],until:now+p.ttlMs-age})
        }
        break
      case 'dialog.request':
        if (l.control) l.question = {id:p.id,label:String(data.description),
          options:data.options as {id:string;label:string}[],until:now+Number(data.timeoutMs)-age}
        break
      case 'dialog.closed':
        if (l.question?.id === p.replyTo) l.question = undefined
        break
      case 'command.result':
        if (!p.replyTo || !l.results.has(p.replyTo)) return
        if (data.status !== 'accepted') l.results.delete(p.replyTo)
        l.command = String(data.status)+' / '+String(data.code)
        if (l.playback?.id === p.replyTo) {
          l.command = l.playback.label+' · '+l.command
          if (data.status !== 'accepted') l.playback = undefined
          if (data.code === 'STALE_CATALOG') this.loadCatalog(l)
        }
        break
      case 'error':
        if (l.catalog.pending && p.replyTo === l.catalog.pending.id) {
          l.catalog.receive(p,payload => this.write(l,'catalog.get',payload))
        } else l.command = String(data.code)
        break
    }
  }

  private subscribe(l: Link) {
    if (!l.commands.includes('scene.subscribe')) {
      l.scene = l.sceneRequested = undefined
    } else if (l.control && !l.sceneRequested) {
      l.sceneRequested = !!this.write(l,'scene.subscribe',{
        ...(l.commands.includes('scene.world')?{world:true}:{}),
        ...(l.commands.includes('scene.compact')?{compact:true}:{}),
      },true)
    }
  }

  command(l: Link, type: string, payload: Packet['payload'], replyTo?: string) {
    if (this.robot || !l.ready || !l.control || Date.now() >= Math.min(l.expires,l.until) ||
        !l.commands.includes(type) || this.links.get(l.peer.generation) !== l) return false
    const entry = type === 'catalog.play' && l.catalog.current?.entries.find(e =>
      e.entryId === payload.entryId && e.kind === payload.kind && e.availability === 'ready')
    if (type === 'catalog.play' && (!entry || payload.catalogId !== l.catalog.current?.catalogId ||
        l.playback || l.dryRun)) return false
    const id = this.write(l,type,payload,true,replyTo)
    if (id) {
      this.unknown.delete(l.robot)
      l.results.set(id,Date.now()+3500)
      if (entry) {
        l.playback = {id,label:entry.label}
        l.command = entry.label+' · 送信中'
        this.ports.change()
      }
    }
    return !!id
  }

  operation(peer: Sender, op: Operation, publication?: string) {
    const l = this.links.get(peer.generation)
    if (!l || peer.memberId !== l.peer.memberId || !l.control) return false
    const m = intent(l,op,publication)
    return !!m && this.command(l,m.type,m.payload)
  }
}
