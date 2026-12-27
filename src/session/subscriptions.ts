import type { Sender } from '../control/route'
import type { Connection, Peer, Publication, Subscription } from './room'

export type CallState = 'closed' | 'pending' | 'connected' | 'partial' | 'failed'
interface Slot {
  publication: Publication
  sub?: Subscription
  detach?: () => void
  ready?: Promise<void>
  failed?: boolean
}
interface Call { sender: Sender; slots: Map<string, Slot> }
export interface SubscriptionEvents {
  data: (sender: Sender, raw: unknown) => void
  pausedData?: (sender: Sender, raw: unknown) => void
  media?: (sender: Sender, publication: Publication, track: MediaStreamTrack) => () => void
  change: () => void
  failure: (stage: 'subscribe' | 'unsubscribe' | 'detach') => void
}

export class Subscriptions {
  private calls = new Map<string, Call>()
  private blocked = new Map<string, Set<string>>()
  private failures = new Set<Subscription>()
  private retiring = new Map<string, Promise<void>>()
  private enabled = true
  private disposed = false

  constructor(private connection: Connection, private events: SubscriptionEvents,
    private nextGeneration: () => number) {}

  peers() { return Array.from(this.calls.values(), call => call.sender) }
  get residual() { return this.failures.size }

  state(id: string): CallState {
    const call = this.calls.get(id)
    if (!call) return 'closed'
    const slots = [...call.slots.values()]
    if (!slots.length || slots.some(slot => !slot.sub && !slot.failed)) return 'pending'
    if (slots.every(slot => slot.failed)) return 'failed'
    return slots.some(slot => slot.failed) ? 'partial' : 'connected'
  }

  accepts(sender: Sender) {
    const current = this.calls.get(sender.memberId)
    return this.enabled && current?.sender.generation === sender.generation &&
      current.sender.name === sender.name && [...current.slots.values()].some(s => !!s.sub && !!s.sub.listen)
  }

  async call(peer: Peer, incoming = false, dataId?: string): Promise<CallState> {
    if (this.disposed || !this.enabled || peer.id === this.connection.selfId) return 'closed'
    const old = this.blocked.get(peer.id)
    // A previous video subscription or a delayed callback cannot reopen a closed call.
    if (incoming && old && (!dataId || old.has(dataId) || !this.connection.incomingData?.(peer.id).includes(dataId))) {
      return 'closed'
    }
    this.blocked.delete(peer.id)
    let call = this.calls.get(peer.id)
    if (!call) {
      call = { sender: { memberId: peer.id, name: peer.name, generation: this.nextGeneration() }, slots: new Map() }
      this.calls.set(peer.id, call)
    } else if (!incoming) {
      for (const [key, slot] of call.slots) if (slot.failed) call.slots.delete(key)
    }
    await this.sync(call)
    return this.calls.get(peer.id) === call ? this.state(peer.id) : 'closed'
  }

  private async sync(call: Call) {
    const id = call.sender.memberId
    // The SDK rejects an overlapping subscribe with alreadySubscribedPublication.
    // Wait for all tracks of this peer only, including late subscribe completions.
    const previous = this.retiring.get(id)
    if (previous) {
      await previous
      if (this.calls.get(id) !== call || this.disposed) return
    }
    const pubs = this.connection.publications().filter(p => p.publisher === id)
    const pending: Promise<void>[] = []
    for (const [key, slot] of call.slots) {
      if (!pubs.some(p => p.id === key)) {
        call.slots.delete(key)
        pending.push(this.release(slot))
      }
    }
    for (const publication of pubs) {
      let slot = call.slots.get(publication.id)
      if (!slot) {
        slot = { publication }
        call.slots.set(publication.id, slot)
        slot.ready = this.attach(call, slot)
      }
      if (slot.ready) pending.push(slot.ready)
    }
    this.events.change()
    await Promise.all(pending)
    this.events.change()
  }

  private async attach(call: Call, slot: Slot) {
    const { publication } = slot
    const current = () => this.calls.get(call.sender.memberId) === call && call.slots.get(publication.id) === slot
    try {
      const sub = await this.connection.subscribe(publication)
      if (!current()) { await this.unsubscribe(sub); return }
      slot.sub = sub
      if (sub.listen) {
        slot.detach = sub.listen(raw => {
          if (!current()) return
          if (this.enabled) this.events.data(call.sender, raw)
          else this.events.pausedData?.(call.sender, raw)
        })
        // The SDK may flush buffered messages synchronously inside onData.add.
        if (!current()) slot.detach()
      } else if (sub.track) {
        slot.detach = this.events.media?.(call.sender, publication, sub.track)
      }
    } catch {
      if (!current()) return
      slot.failed = true
      if (slot.sub) {
        const sub = slot.sub
        slot.sub = undefined
        await this.unsubscribe(sub)
      }
      this.events.failure('subscribe')
    }
  }

  private async unsubscribe(sub: Subscription) {
    try {
      await sub.unsubscribe()
      this.failures.delete(sub)
    } catch {
      this.failures.add(sub)
      this.events.failure('unsubscribe')
    }
  }

  async retryCleanup() {
    await Promise.all([...this.failures].map(sub => this.unsubscribe(sub)))
  }

  private async release(slot: Slot, ended = false) {
    try { slot.detach?.() } catch { this.events.failure('detach') }
    if (slot.sub && !ended) await this.unsubscribe(slot.sub)
    // A pending subscribe is released by attach when it eventually resolves.
  }

  async close(id: string) {
    const previous = this.blocked.get(id) ?? new Set<string>()
    for (const dataId of this.connection.incomingData?.(id) ?? []) previous.add(dataId)
    this.blocked.set(id, previous)
    const call = this.calls.get(id)
    if (!call) return
    this.calls.delete(id) // revoke before running any asynchronous cleanup
    const prior = this.retiring.get(id)
    const retired = Promise.withResolvers<void>()
    this.retiring.set(id, retired.promise)
    const slots = [...call.slots.values()]
    const cleanup = slots.map(slot => this.release(slot))
    // Close revokes delivery immediately. Do not hold it open on a pending
    // subscribe. The next Call must wait for that late result to be released.
    void Promise.allSettled([prior, ...cleanup, ...slots.map(slot => slot.ready)]).then(() => {
      if (this.retiring.get(id) === retired.promise) this.retiring.delete(id)
      retired.resolve()
    })
    this.events.change()
    await Promise.all(cleanup)
  }

  async ended(subscriptionId: string) {
    for (const call of this.calls.values()) {
      for (const [key, slot] of call.slots) {
        if (slot.sub?.id !== subscriptionId) continue
        call.slots.delete(key)
        await this.release(slot, true)
        this.events.change()
        return
      }
    }
  }

  pause() { this.enabled = false }
  resume() { if (!this.disposed) this.enabled = true }
  async reconcile() {
    if (this.disposed) return
    const members = this.connection.peers()
    await Promise.all([...this.calls].map(([id, call]) => {
      const peer = members.find(member => member.id === id)
      if (!peer || peer.name !== call.sender.name) return this.close(id)
      return this.sync(call)
    }))
  }

  async dispose() {
    this.disposed = true
    this.pause()
    await Promise.all([...this.calls.keys()].map(id => this.close(id)))
    await this.retryCleanup()
  }
}
