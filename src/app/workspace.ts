import { createLocalRoom } from '../adapters/local/room'
import { legacyTokens } from '../adapters/auth/legacy'
import { createSkyWayAdapter } from '../adapters/skyway/room'
import { MediaSources } from '../media/sources'
import { Requests } from '../control/requests'
import { Notifications } from '../media/notifications'
import { jsonObject } from '../protocol/v1/envelope'
import type { Publication } from '../session/room'
import type { Sender } from '../control/route'
import type { Setup } from '../config/launch'
import { ControlSocket } from '../adapters/bridge/control-socket'
import type { Operation } from '../protocol/v1/operations'
import { createEndpoint, type Endpoint } from './endpoint'

interface Robot { endpoint: Endpoint; count: number }

export class Workspace {
  readonly endpoint: Endpoint
  readonly media: MediaSources
  readonly requests: Requests
  readonly drawings = new Map<Sender, Record<string, unknown>>()
  private sounds = new Notifications()
  readonly remote = new Map<string, { sender: Sender; publication: Publication; track: MediaStreamTrack }>()
  private robots = new Map<string, Robot>()
  private local = createLocalRoom()
  private disposed = false
  private choice = ''
  private requireSelection = false
  readonly chat: string[] = []
  readonly notices: string[] = []
  received = 0
  forwarded = 0
  socketState = 'closed'
  readonly socket = new ControlSocket(
    raw => this.endpoint.fromBridge(raw),
    state => { this.socketState = state; this.update() },
  )

  constructor(readonly settings: Setup, private render: () => void, renderCounts: () => void) {
    const { live, user, room, appId, apiKey, answer } = settings
    this.media = new MediaSources(settings, () => this.update(), () => this.notify('メディア公開の変更に失敗しました。'))
    this.endpoint = createEndpoint({
      identity: { user, room },
      room: live ? createSkyWayAdapter(undefined, this.media, settings.topology) : this.local,
      media: (sender, publication, track) => {
        this.remote.set(publication.id, { sender, publication, track })
        this.update()
        return () => { this.remote.delete(publication.id); this.update() }
      },
      token: live ? legacyTokens(appId, apiKey) : async () => 'local',
      showRequests: answer,
      bridge: (body, sender) => {
        if (!live) return false
        const sent = this.socket.send(body)
        // Count accepted inbound messages only, excluding local copies of answers.
        if (sender && !this.disposed) {
          this.received++
          if (sent) this.forwarded++
          renderCounts()
        }
        return sent
      },
      relay: 'connected', authorize: () => true,
      display: (sender, body) => {
        if (body.startsWith('chat=')) this.addChat(sender.name, body.slice(5))
        if (body.startsWith('drawoncanvas=')) {
          const drawing = jsonObject(body.slice(13))
          if (drawing?.user === sender.name) { this.drawings.set(sender, drawing); this.update() }
        }
        this.requests.receive(sender, body)
        this.sounds.receive(body)
      },
      failure: stage => this.notify('処理を確認してください（' + stage + '）'),
      change: () => this.update(),
    })
    this.requests = new Requests(sender => this.endpoint.session.accepts(sender),
      op => this.send(op), () => this.update(), message => this.notify(message))
  }

  private addChat(name: string, text: string) {
    this.chat.unshift(name + ' · ' + text)
    this.chat.length = Math.min(100, this.chat.length)
    this.update()
  }

  private update() {
    if (this.disposed) return
    if (this.endpoint.session.state === 'failed' && this.socketState !== 'closed') {
      this.socket.disconnect()
      return
    }
    this.requests.prune()
    for (const peer of this.drawings.keys()) {
      if (!this.endpoint.session.accepts(peer)) this.drawings.delete(peer)
    }
    if (this.recipients.length > 1) this.requireSelection = true
    if (this.choice && this.choice !== '*' && !this.recipients.some(p => String(p.generation) === this.choice)) {
      this.choice = ''
      this.requireSelection = true
    }
    this.render()
  }

  get recipients() {
    return this.endpoint.session.connections.filter(peer => this.endpoint.session.accepts(peer))
  }
  get destination() { return this.choice || (this.requireSelection ? '' : '*') }
  choose(destination: string) {
    this.choice = destination
    this.requireSelection = true
    this.update()
  }
  private notify(message: string) {
    this.notices.unshift(message)
    this.notices.length = Math.min(40, this.notices.length)
    this.update()
  }

  async start() {
    const { session } = this.endpoint
    if (this.settings.useDevices) await this.media.open(navigator.mediaDevices)
    if (this.disposed) return
    await session.ready()
    if (session.state !== 'ready') throw new Error('Join failed')
    if (this.settings.live && this.settings.autoConnect) this.socket.connect(this.settings.controlUrl, true)
    if (!this.settings.live) {
      for (const user of new Set(this.settings.contacts)) {
        if (user === this.settings.user || this.disposed) continue
        const robot: Robot = {
          count: 0,
          endpoint: createEndpoint({
            identity: { user, room: this.settings.room },
            room: this.local, token: async () => 'local', showRequests: true,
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

  send(operation: Operation) {
    if (this.disposed) return false
    // Only commands without an intrinsic destination use the operator's selector.
    // Canvas/behavior packets retain remotepeerid. Chat and replies own their recipients.
    const selectable = ['say', 'gesture', 'analog', 'mode', 'face', 'emotion', 'interest', 'optional'].includes(operation.kind)
    const target = selectable && this.destination !== '*'
      ? this.recipients.find(peer => String(peer.generation) === this.destination) : undefined
    if (selectable && this.destination !== '*' && !target) {
      this.notify('送信先を選んでください。')
      return false
    }
    if (!this.endpoint.send(operation, target)) return false
    if (operation.kind === 'chat') this.addChat(this.settings.user, operation.text)
    if (operation.kind === 'cancel') this.sounds.play('cancel')
    if (operation.kind === 'answer' || operation.kind === 'select') this.sounds.play('answer')
    return true
  }

  async dispose() {
    this.disposed = true
    this.socket.disconnect()
    this.requests.clear()
    this.sounds.dispose()
    await Promise.all([this.endpoint.session.leave(), this.media.dispose(),
      ...[...this.robots.values()].map(robot => robot.endpoint.session.leave())])
    this.robots.clear()
  }
}
