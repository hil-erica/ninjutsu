import type { Identity } from '../protocol/v1/envelope'
import type { Sender } from '../control/route'
import type { Connection, RoomAdapter, RoomEvent, TokenProvider } from './room'
import { Subscriptions, type SubscriptionEvents } from './subscriptions'

type State = 'idle' | 'joining' | 'publishing' | 'ready' | 'recovering' | 'failed' | 'leaving'
interface SessionEvents extends Omit<SubscriptionEvents, 'failure'> {
  failure: (stage: 'subscribe' | 'unsubscribe' | 'detach' | 'join' | 'publish' | 'renew' | 'leave' | 'reselect') => void
}
interface Active {
  room: Connection
  subs: Subscriptions
  stop: () => void
  renewal?: Promise<void>
  interruption: number
  initialized: boolean
  resumed?: ReturnType<typeof Promise.withResolvers<void>>
}

export class Session {
  private active?: Active
  private starting?: Promise<void>
  private epoch = 0
  private next = 0
  private phase: State = 'idle'

  constructor(private identity: Identity, private adapter: RoomAdapter, private token: TokenProvider,
    private events: SessionEvents) {}

  get state() { return this.phase }
  get metrics() { return this.phase === 'ready' ? this.active?.room.metrics : undefined }
  get selfId() { return this.active?.room.selfId }
  get connections() { return this.active?.subs.peers() ?? [] }
  get members() { return this.active?.room.peers() ?? [] }
  status(memberId: string) { return this.active?.subs.state(memberId) ?? 'closed' }
  private transition(state: State) {
    this.phase = state
    this.events.change()
  }

  ready(): Promise<void> {
    if (this.starting) return this.starting
    if (this.active || this.phase === 'leaving' || this.phase === 'recovering') return Promise.resolve()
    return this.start([])
  }

  private start(wanted: Sender[]): Promise<void> {
    const generation = ++this.epoch
    const task = Promise.resolve().then(() => this.join(generation, wanted))
    this.starting = task
    this.transition('joining')
    const clear = () => { if (this.starting === task) this.starting = undefined }
    void task.then(clear, clear)
    return task
  }

  private async join(generation: number, wanted: Sender[]) {
    let stage: 'join' | 'publish' = 'join'
    try {
      const token = await this.token(this.identity)
      if (this.epoch !== generation) return
      const room = await this.adapter.join(this.identity, token)
      if (this.epoch !== generation) { await room.leave(); return }
      const subs = new Subscriptions(room, this.events, () => ++this.next)
      const active: Active = { room, subs, stop: () => {}, interruption: 0, initialized: false }
      this.active = active
      active.stop = room.observe(event => {
        if (active === this.active) void this.onEvent(active, event)
      })
      stage = 'publish'
      this.transition('publishing')
      await room.publish()
      // Recovery and initial publication are independent. Neither on its own
      // makes a connection ready to send commands.
      while (this.active === active && active.resumed) await active.resumed.promise
      if (this.active !== active) return
      active.initialized = true
      this.transition('ready')
      for (const sender of wanted) {
        const peer = room.peers().find(p => p.id === sender.memberId && p.name === sender.name)
        if (peer) await subs.call(peer)
        else this.events.failure('reselect')
      }
    } catch {
      if (generation !== this.epoch) return
      await this.cleanup()
      if (generation !== this.epoch) return
      this.events.failure(stage)
      this.transition('failed')
    }
  }

  private async onEvent(active: Active, event: RoomEvent) {
    const { room, subs } = active
    switch (event.kind) {
      case 'renew':
        active.renewal ??= this.renew(active)
        await active.renewal
        active.renewal = undefined
        return
      case 'closed': {
        const generation = ++this.epoch
        this.transition('leaving')
        await this.cleanup()
        if (generation === this.epoch) this.transition('failed')
        return
      }
      case 'fatal': {
        const wanted = subs.peers()
        const generation = ++this.epoch
        this.transition('recovering')
        await this.cleanup()
        if (generation === this.epoch) await this.start(wanted)
        return
      }
      case 'interrupted':
        active.interruption++
        active.resumed ??= Promise.withResolvers<void>()
        subs.pause()
        this.transition('recovering')
        return
      case 'resumed': {
        if (!active.resumed) return
        const interruption = active.interruption
        await subs.reconcile()
        if (active === this.active && active.interruption === interruption && active.resumed) {
          subs.resume()
          active.resumed.resolve()
          active.resumed = undefined
          this.transition(active.initialized ? 'ready' : 'publishing')
        }
        return
      }
      case 'left': await subs.close(event.memberId); break
      case 'ended': await subs.ended(event.subscriptionId); break
      case 'incoming': {
        const member = room.peers().find(peer => peer.id === event.memberId)
        if (member) await subs.call(member, true, event.dataId)
        break
      }
      case 'members':
      case 'publications':
        if (this.phase !== 'recovering') await subs.reconcile()
        break
    }
    if (active === this.active) this.events.change()
  }

  private async renew(active: Active) {
    try {
      const token = await this.token(this.identity)
      if (active === this.active) await active.room.renew(token)
    } catch {
      if (active === this.active) {
        active.subs.pause()
        this.events.failure('renew')
        await this.onEvent(active, { kind: 'fatal' })
      }
    }
  }

  private unique(sender: Sender) {
    const matches = this.members.filter(peer => peer.name === sender.name)
    return sender.name !== '*' && sender.name !== this.identity.user && matches.length === 1 && matches[0]?.id === sender.memberId
  }

  accepts(sender: Sender) {
    return this.phase === 'ready' && this.active?.subs.accepts(sender) === true && this.unique(sender)
  }

  canCloseWhilePaused(sender: Sender) {
    return this.phase === 'recovering' && this.connections.includes(sender) && this.unique(sender)
  }

  async call(id: string) {
    const peer = this.members.find(p => p.id === id)
    if (!peer || !this.active || this.phase !== 'ready') return 'closed'
    return this.active.subs.call(peer)
  }

  async close(id: string) {
    const active = this.active
    active?.room.hangup?.(id)
    await active?.subs.close(id)
  }

  write(line: string) {
    if (!this.active || this.phase !== 'ready') throw new Error('Session unavailable')
    this.active.room.write(line)
  }

  private async cleanup() {
    const old = this.active
    this.active = undefined
    if (!old) return
    old.resumed?.resolve()
    try { old.stop() } catch { this.events.failure('detach') }
    try { await old.subs.dispose() } catch { this.events.failure('unsubscribe') }
    try { await old.room.leave() } catch { this.events.failure('leave') }
  }

  async leave() {
    this.adapter.cancel?.()
    const generation = ++this.epoch
    this.starting = undefined
    this.transition('leaving')
    await this.cleanup()
    if (generation === this.epoch) this.transition('idle')
  }
}
