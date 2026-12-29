import { V2Client } from '../protocol/v2/client'
import { controlProtocol } from '../protocol/v2/wire'
import type { Prepared } from './prepare'
import { MediaSources } from '../media/sources'
import { Requests } from '../control/requests'
import { Notifications } from '../media/notifications'
import { jsonObject } from '../protocol/v1/envelope'
import type { Publication, RoomAdapter } from '../session/room'
import type { Sender } from '../control/route'
import { ControlSocket } from '../adapters/bridge/control-socket'
import { encodeOperation, type Operation } from '../protocol/v1/operations'
import { createEndpoint, type Endpoint } from './endpoint'

const noMain = '送信できません。相手の映像または音声のみの枠を歯車からメインへ移動してください。'

type LastCommands = {
  mode?: Extract<Operation, { kind: 'mode' }>['mode']
  face?: Extract<Operation, { kind: 'face' }>['face'] | 'emotion'
}

interface Robot { endpoint: Endpoint; count: number }
type Notice = string | { stage: string } | { lostPeer: string }

export class Workspace {
  readonly endpoint: Endpoint
  readonly media: MediaSources
  readonly requests: Requests
  readonly drawings = new Map<Sender, Record<string, unknown>>()
  private readonly sounds: Notifications
  readonly remote = new Map<string, { sender: Sender; publication: Publication; track: MediaStreamTrack }>()
  private robots = new Map<string, Robot>()
  readonly settings: Prepared['settings']
  readonly label: string
  private readonly room: RoomAdapter
  private disposed = false
  private readonly lastCommands = new Map<number, LastCommands>()
  private broadcastPeers = new Set<number>()
  private choice = 'main'
  private main = new Set<number>()
  readonly chat: string[] = []
  onChat?: () => void
  onForcedExit?: () => void
  private readonly localDebug: Sender = { memberId: '', name: 'localdebug', generation: -1 }
  notices: Array<{ at: Date; message: Notice }> = []
  private lastPhase = ''
  phaseSince = new Date()
  private initialCall = true
  readonly trace: Array<{ time: string; direction: '送信' | '受信'; body: string; peer?: string }> = []
  received = 0
  forwarded = 0
  socketState = 'closed'
  readonly v2?: V2Client
  readonly socket = new ControlSocket(
    raw => this.v2 ? this.v2.fromGateway(raw) : this.endpoint.fromBridge(raw),
    state => { if (state !== 'open') this.v2?.disconnected(); this.socketState = state; this.update() },
  )

  constructor({ settings, transport, label, publicationLimit }: Prepared, private render: () => void, renderCounts: () => void) {
    this.settings = settings
    this.sounds = new Notifications(settings.speakerId)
    this.label = label
    const { live, user, room, paired } = settings
    const trace = (direction: '送信' | '受信', body: string, peer?: string) => {
      this.trace.unshift({ time: new Date().toLocaleTimeString('ja-JP'), direction, peer, body })
      this.trace.length = Math.min(this.trace.length, 30)
      renderCounts()
    }
    this.media = new MediaSources(settings, () => this.update(), () => this.notify('メディア公開の変更に失敗しました。'), publicationLimit)
    this.room = transport.room(this.media)
    if (settings.invalidProtocol) throw new Error('Invalid protocol setting')
    if (settings.controlProtocol === 'v2') {
      const robot = settings.robotId
      if (robot ? !settings.operators.size : !settings.lan && !settings.robots.size) throw new Error('Missing v2 route')
      this.socket.protocol = controlProtocol
      this.v2 = new V2Client(user, room, robot, settings.robots, settings.operators, {
        id: () => this.endpoint.session.selfId,
        unityPublication: () => settings.unityWindowId ? this.media.publicationId('camera-0') : undefined,
        active: peer => this.endpoint.session.accepts(peer),
        write: line => this.endpoint.session.write(line),
        bridge: line => {
          if (!this.socket.send(line)) return false
          this.forwarded++
          return true
        },
        change: () => this.update(),
      })
    }
    this.endpoint = createEndpoint({
      v2: this.v2 ? (sender, raw) => {
        if (this.v2?.receive(sender,raw)) this.received++
      } : undefined,
      identity: { user, room },
      room: this.room,
      media: (sender, publication, track) => {
        this.remote.set(publication.id, { sender, publication, track })
        this.update()
        return () => { this.remote.delete(publication.id); this.update() }
      },
      token: transport.token,
      get showRequests() { return settings.answer },
      sent: paired || settings.debugSide ? line => {
        const packet = JSON.parse(line)
        trace('送信', packet.body, settings.debugSide ? packet.to : undefined)
      } : undefined,
      bridge: (body, sender) => {
        if (paired && sender && !this.disposed) {
          this.received++
          trace('受信', body)
          return true
        }
        if (!live) return false
        const sent = this.socket.send(body)
        // Count accepted inbound messages only, excluding local copies of answers.
        if (sender && !this.disposed) {
          this.received++
          if (sent) this.forwarded++
          if (settings.debugSide) trace('受信', body, sender.name)
          else renderCounts()
        }
        return sent
      },
      relay: 'connected', authorize: () => true,
      display: (sender, body, id) => this.receive(sender, body, id),
      requestLink: live ? {
        open: () => this.socket.isOpen,
        receive: (sender, signal) => this.requests.signal(sender, signal),
      } : undefined,
      failure: stage => this.notify({ stage }),
      change: () => this.update(),
    })
    this.requests = new Requests(sender => sender === this.localDebug || this.endpoint.session.accepts(sender),
      (op, sender, attempt) => {
        if (attempt) return this.endpoint.send(op, sender, attempt)
        if (sender !== this.localDebug) return this.send(op)
        // A local debug request has no Room recipient, even if a peer is named "localdebug".
        for (const { message } of encodeOperation(user, op)) this.socket.send(message.body)
        return true
      }, () => this.update(), message => this.notify(message), sound => this.sounds.play(sound), {
        signal: this.endpoint.signal,
        lost: sender => this.notify({ lostPeer: sender.name }),
        confirmed: cancel => this.sounds.play(cancel ? 'cancel' : 'answer'),
      })
  }

  private receive(sender: Sender, body: string, requestId?: string) {
    if (this.disposed) return
    const force = 'chat=forcelogout='
    if (body.startsWith(force)) {
      if (body.slice(force.length) === this.settings.user) this.onForcedExit?.()
      return
    }
    if (body.startsWith('chat=')) {
      this.addChat(sender.name, body.slice(5))
      this.onChat?.()
    }
    if (body.startsWith('drawoncanvas=')) {
      const drawing = jsonObject(body.slice(13))
      const target = drawing && this.recipients.find(peer => peer.name === drawing.user)
      if (target) { this.drawings.set(target, drawing); this.update() }
    }
    this.requests.receive(sender, body, requestId)
    this.sounds.receive(body)
  }

  debug(body: string) {
    if (this.v2 || this.disposed || !body) return
    // Only a locally typed Say invokes this path. Never echo it to the Room.
    this.socket.send(body)
    if (this.settings.answer || !body.startsWith('request=')) this.receive(this.localDebug, body)
  }

  private addChat(name: string, text: string) {
    const time = new Date().toTimeString().slice(0, 8)
    this.chat.unshift(time + ' · ' + name + ' · ' + text)
    this.update()
  }

  private update() {
    if (this.disposed) return
    if (this.lastPhase !== this.endpoint.session.state) {
      this.lastPhase = this.endpoint.session.state
      this.phaseSince = new Date()
    }
    if (this.endpoint.session.state === 'failed' && (this.socketState !== 'closed' || this.socket.pending)) {
      this.socket.disconnect()
      return
    }
    this.v2?.prune()
    this.requests.prune()
    for (const peer of this.drawings.keys()) {
      if (!this.endpoint.session.accepts(peer)) this.drawings.delete(peer)
    }
    const autoCall = (this.settings.paired && this.settings.user === 'operator') || this.settings.debugSide === 'operator'
    if (this.initialCall && autoCall && this.endpoint.session.state === 'ready') {
      const peer = this.peers.find(p => p.unique && p.name === this.settings.contacts[0])
      if (peer) {
        this.initialCall = false
        if (peer.state === 'closed') void this.endpoint.session.call(peer.id)
      }
    }
    for (const id of this.lastCommands.keys()) {
      if (!this.recipients.some(peer => peer.generation === id)) this.lastCommands.delete(id)
    }
    if (this.choice === '*' && this.recipients.some(p => !this.broadcastPeers.has(p.generation))) this.choice = 'main'
    if (this.choice !== 'main' && this.choice !== '*' && !this.recipients.some(p => String(p.generation) === this.choice)) {
      this.choice = ''
    }
    this.render()
  }

  get recipients() {
    return this.endpoint.session.connections.filter(peer => this.endpoint.session.accepts(peer))
  }
  // The video grid supplies remote senders, filtered against active calls below. Cameras from
  // one connection count once. Never use a display name to rebind a stale call.
  setMain(senders: Sender[], moved = false) {
    const next = new Set(senders.map(p => p.generation))
    if (next.size === this.main.size && [...next].every(id => this.main.has(id))) return
    this.main = next
    if (this.settings.live && !next.size && this.recipients.length) this.remember(noMain)
    if (this.choice !== '' || moved) this.choice = 'main'
    if (moved) this.render()
  }
  get choices() {
    return this.recipients.filter(peer => !this.settings.live || this.main.has(peer.generation))
  }
  get destination() {
    if (this.choice !== 'main') return this.choice
    // The offline demo has a single simulated canvas, independent of the live grid.
    if (!this.settings.live) return this.recipients.length === 1 ? String(this.recipients[0]!.generation) : ''
    return 'main'
  }
  private get commandTargets() {
    const { choices, destination } = this
    if (destination === '*') return choices.length ? this.recipients : []
    return choices.filter(peer => destination === 'main' || String(peer.generation) === destination)
  }
  // A local screen has no remote publisher to address. Never broadcast a pointer,
  // even when speech is set to broadcast. Require a real Main tile for each peer.
  get shareTargets() {
    return this.commandTargets.filter(peer => this.main.has(peer.generation))
  }
  shareGesture(track: MediaStreamTrack) {
    const targets = this.shareTargets
    const current = () => {
      if (this.disposed || !targets.length || track.readyState === 'ended' ||
          this.media.inputs.get('display')?.track !== track) return false
      const next = this.shareTargets
      return next.length === targets.length && targets.every(peer =>
        next.some(target => target.generation === peer.generation && target.memberId === peer.memberId))
    }
    return {
      current,
      send: (op: Operation) => {
        if (!('point' in op) || op.point.remotepeerid !== this.settings.user || op.point.trackid !== -1 || !current()) return false
        return this.sendDirect(op, targets)
      },
    }
  }
  get commandStatus() {
    return this.commandTargets.map(({ name, generation }) => ({ name, ...this.lastCommands.get(generation) }))
  }
  private rememberCommands(op: Operation, targets: Sender[]) {
    if (!targets.length || (op.kind !== 'mode' && op.kind !== 'face' && op.kind !== 'emotion')) return
    for (const peer of targets) {
      if (!this.endpoint.session.accepts(peer)) continue
      const entry = this.lastCommands.get(peer.generation) ?? {}
      if (op.kind === 'mode') entry.mode = op.mode
      else entry.face = op.kind === 'emotion' ? 'emotion' : op.face
      this.lastCommands.set(peer.generation, entry)
    }
    this.render()
  }
  choose(destination: string) {
    this.choice = destination
    this.broadcastPeers = new Set(this.recipients.map(peer => peer.generation))
    this.update()
  }
  get currentNotice() {
    const latest = this.notices[0]?.message
    if (latest === noMain && (this.choices.length || !this.recipients.length)) return ''
    return latest ?? ''
  }
  private remember(message: Notice) {
    this.notices = [{ at: new Date(), message }, ...this.notices]
  }
  private notify(message: Notice) {
    this.remember(message)
    this.update()
  }

  async start(previews?: Map<string, MediaStreamTrack>) {
    const { session } = this.endpoint
    if (this.settings.unityWindowId) {
      await this.media.openUnityWindow(navigator.mediaDevices, () => this.onForcedExit?.())
    } else if (this.settings.testMedia) this.media.openTest()
    else if (this.settings.useDevices) await this.media.open(navigator.mediaDevices, previews)
    if (this.disposed) return
    await session.ready()
    if (!this.disposed) this.v2?.start()
    if (session.state !== 'ready') throw new Error('Join failed')
    if (this.settings.live && this.settings.autoConnect && (!this.v2 || this.v2.robot)) this.socket.schedule(this.settings.controlUrl)
    if (!this.settings.live && !this.settings.paired) {
      for (const user of new Set(this.settings.contacts)) {
        if (user === this.settings.user || this.disposed) continue
        const robot: Robot = {
          count: 0,
          endpoint: createEndpoint({
            identity: { user, room: this.settings.room },
            room: this.room, showRequests: true,
            change() {}, display() {}, failure: stage => this.notify(stage),
            // v1 forwards the same broadcast to every connected controller.
            relay: 'connected', authorize: () => true,
            bridge: () => { robot.count++; this.update(); return true },
          }),
        }
        await robot.endpoint.session.ready()
        this.robots.set(robot.endpoint.session.selfId!, robot)
      }
    }
    this.update()
  }

  get peers() {
    const session = this.endpoint.session
    return session.members.map(peer => ({
      ...peer, state: session.status(peer.id),
      unique: peer.name !== '*' && peer.name !== this.settings.user && session.members.filter(p => p.name === peer.name).length === 1,
    }))
  }

  async toggle(id: string) {
    const peer = this.peers.find(p => p.id === id)
    if (!peer || this.disposed) return
    const { session } = this.endpoint
    if (peer.state !== 'closed' && peer.state !== 'failed') {
      if (this.v2) {
        const l = [...this.v2.links.values()].find(l => l.peer.memberId === id)
        if (l) this.v2.detach(l,'close')
      }
      await this.endpoint.close(id)
      return
    }
    if (!peer.unique) return
    await session.call(id)
    this.update()
  }

  count(id: string) { return this.robots.get(id)?.count ?? 0 }

  simulateRequest(id: string) {
    const robot = this.robots.get(id)
    if (!robot || this.settings.live || this.disposed) return
    const user = this.recipients.find(peer => peer.memberId === id)?.name
    if (!user) return
    robot.endpoint.fromBridge('drawoncanvas=' + JSON.stringify({
      user, points: [{ id: 'person1', trackID: 0, type: 'human', label: '人', xRatio: 0.25, yRatio: 0.25,
        radiusRatio: 0.13, behaviorlist: [{ id: 'hello.seq', label: '挨拶' }] }],
    }))
    robot.endpoint.fromBridge('request=' + JSON.stringify({
      description: '模擬要求', inputobjs: [{ id: 'name', description: '名前' }],
    }))
  }

  private sendDirect(operation: Operation, targets: Sender[]) {
    const results = targets.map(peer => this.endpoint.send(operation, peer))
    this.rememberCommands(operation, targets.filter((_, index) => results[index]))
    if (results.some(Boolean) && !results.every(Boolean)) this.notify('一部の相手に送信できませんでした。')
    return results.length > 0 && results.every(Boolean)
  }

  send(operation: Operation, publication?: string) {
    if (this.disposed) return false
    // Pointer and behavior commands always belong to their source, including in Sub.
    // Keep the original target fields in the v1 body for the robot controller.
    const source = 'point' in operation ? operation.point.remotepeerid
      : operation.kind === 'behavior' ? operation.target.remotepeerid : undefined
    if (this.v2) {
      const targets = source === undefined ? this.commandTargets : this.recipients.filter(p => p.name === source)
      if (targets.length !== 1 || (source === undefined && this.destination === '*')) return false
      return this.v2.operation(targets[0]!, operation, publication)
    }
    if (source !== undefined) {
      const target = this.recipients.find(peer => peer.name === source)
      return !!target && this.endpoint.send(operation, target)
    }
    const selectable = ['say', 'gesture', 'analog', 'mode', 'face', 'emotion', 'interest', 'optional'].includes(operation.kind)
    if (selectable) {
      const targets = this.commandTargets
      if (this.settings.live && !this.choices.length) {
        this.notify(noMain)
        return false
      }
      if (!targets.length) {
        this.notify('送信先を選んでください。')
        return false
      }
      if (this.destination === '*') {
        if (!this.endpoint.send(operation)) return false
        this.rememberCommands(operation, targets)
        return true
      }
      return this.sendDirect(operation, targets)
    }
    if (!this.endpoint.send(operation)) return false
    if (operation.kind === 'chat') this.addChat(this.settings.user, operation.text)
    if (operation.kind === 'cancel') this.sounds.play('cancel')
    if (operation.kind === 'answer' || operation.kind === 'select') this.sounds.play('answer')
    return true
  }

  async dispose() {
    this.disposed = true
    this.v2?.dispose()
    this.socket.disconnect()
    this.requests.clear()
    this.sounds.dispose()
    await Promise.all([this.endpoint.session.leave(), this.media.dispose(),
      ...[...this.robots.values()].map(robot => robot.endpoint.session.leave())])
    this.robots.clear()
  }
}
