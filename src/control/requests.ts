import { isRecord, jsonObject } from '../protocol/v1/envelope'
import type { Operation } from '../protocol/v1/operations'
import type { Sender } from './route'
import type { Attempt, RelayFailure, Signal } from './request-link'

const levels = new Set(['primary', 'secondary', 'success', 'danger', 'warning', 'info', 'light', 'dark'])
interface Field { id: string; label: string; description: string; extra: boolean; level: string }
export interface Request {
  id?: string
  sender: Sender
  description: string
  kind: 'choice' | 'input'
  fields: Field[]
  timeout?: number
  expiresAt?: number
}
export type Answer = { choice: string; extra?: string } | { values: string[] } | 'cancel'
type Reply = Extract<Operation, { kind: 'answer' | 'select' }> | { kind: 'cancel'; to: string }
export interface Delivery {
  request: Request
  reply: Reply
  attempt: Attempt
  at: number
  error?: RelayFailure | 'unconfirmed'
}
interface Watch { open: boolean; probes: string[]; expiry?: ReturnType<typeof setTimeout> }
interface Link {
  signal: (sender: Sender, signal: Signal) => void
  lost: (sender: Sender) => void
  confirmed: (cancel: boolean) => void
}
const lostAfter = 10_000

function parseRequest(sender: Sender, raw: string): Request | undefined {
  const object = jsonObject(raw)
  if (!object) return
  const kind = Array.isArray(object.selectobjs) ? 'choice' : 'input'
  const entries = kind === 'choice' ? object.selectobjs : object.inputobjs
  if (!Array.isArray(entries) || entries.length === 0) return
  const fields: Field[] = []
  for (const item of entries) {
    if (!isRecord(item) || (typeof item.id !== 'string' && typeof item.id !== 'number')) return
    const id = String(item.id)
    fields.push({ id, label: typeof item.label === 'string' ? item.label : id,
      level: typeof item.infolevel === 'string' && levels.has(item.infolevel) ? item.infolevel : 'primary',
      description: typeof item.description === 'string' ? item.description : '', extra: item.type === 'input' })
  }
  const seconds = Number(object.timeout)
  const timeout = object.timeout != null && Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
  return { sender, kind, fields, timeout, description: typeof object.description === 'string' ? object.description : '' }
}

export class Requests {
  private queue: Request[] = []
  private watches = new Map<Sender, Watch>()
  private deliveries = new Set<Delivery>()
  private interval?: ReturnType<typeof setInterval>
  get failures() { return [...this.deliveries].filter(d => d.error) }
  private pending = new Map<Sender, number>()
  private timer?: ReturnType<typeof setTimeout>
  get current() { return this.queue[0] }
  get waiting() { return this.queue.slice(1) }

  constructor(
    private connected: (sender: Sender) => boolean,
    private send: (op: Operation, sender: Sender, attempt?: Attempt) => boolean,
    private update: () => void,
    private report: (message: string) => void,
    private notify?: (sound: 'request' | 'queued') => void,
    private link?: Link,
  ) {}

  receive(sender: Sender, body: string, id?: string) {
    if (!this.connected(sender)) return
    if (body.startsWith('request=')) {
      const request = parseRequest(sender, body.slice(8))
      if (!request) { this.report('要求の形式を確認してください。'); return }
      if (id && this.link) {
        if (this.find(sender, id) || this.queue.some(r => r.sender === sender && r.id === id)) return
        request.id = id
        this.watch(sender)
      }
      this.queue.push(request)
      if (this.queue.length === 1) this.activate()
      else { this.notify?.('queued'); this.update() }
    } else if (body.startsWith('someoneanswered=')) {
      if (id) {
        const delivery = this.find(sender, id)
        if (delivery) {
          this.deliveries.delete(delivery)
          this.link?.confirmed(delivery.reply.kind === 'cancel')
          this.prune()
          this.update()
        } else {
          const other = this.queue.find(r => r.sender === sender && r.id === id)
          if (other) this.remove(other)
        }
        return
      }
      // v1 notifications have no request ID. Do not consume the next request for a delayed echo.
      const count = this.pending.get(sender) ?? 0
      if (count) { this.pending.set(sender, count - 1); return }
      const matches = this.queue.filter(r => r.sender === sender && !r.id)
      if (matches.length > 1) { this.report('同じ送信元からの回答済み通知を特定できません。'); return }
      const request = matches[0]
      if (request) this.remove(request)
    }
  }

  submit(request: Request, result: Answer) {
    if (request !== this.current || !this.connected(request.sender)) return false
    const to = request.sender.name
    let op: Reply
    if (result === 'cancel') op = { kind: 'cancel', to }
    else if ('choice' in result && request.kind === 'choice') {
      const field = request.fields.find(f => f.id === result.choice)
      if (!field || (field.extra && !result.extra?.trim())) return false
      op = { kind: 'select', to, selection: result.choice, extra: result.extra }
    } else if ('values' in result && request.kind === 'input' && result.values.length === request.fields.length) {
      op = { kind: 'answer', to, fields: request.fields.map((field, i) => ({ key: field.id, value: result.values[i]! })) }
    } else return false

    if (request.id) {
      const delivery: Delivery = { request, reply: op, at: Date.now(), attempt: { requestId: request.id, id: crypto.randomUUID() } }
      this.deliveries.add(delivery)
      this.remove(request)
      return this.transmit(delivery)
    }
    this.pending.set(request.sender, (this.pending.get(request.sender) ?? 0) + 1)
    this.remove(request)
    const sent = this.send(op, request.sender)
    if (!sent) {
      const count = this.pending.get(request.sender) ?? 0
      if (count > 0) this.pending.set(request.sender, count - 1)
      this.report('回答の送信を確認できません。')
    }
    return sent
  }

  private find(sender: Sender, id: string) {
    return [...this.deliveries].find(d => d.request.sender === sender && d.request.id === id)
  }

  private transmit(d: Delivery) {
    if (this.send(d.reply, d.request.sender, d.attempt)) return true
    d.error = 'failed'
    this.update()
    return false
  }

  canRetry(d: Delivery) {
    return this.deliveries.has(d) && !!d.error && d.error !== 'obsolete' &&
      this.connected(d.request.sender) && this.watches.get(d.request.sender)?.open === true
  }

  retry(d: Delivery) {
    if (!this.canRetry(d)) return false
    d.error = undefined
    d.attempt = { ...d.attempt, id: crypto.randomUUID() }
    d.at = Date.now()
    this.update()
    return this.transmit(d)
  }

  discard(d: Delivery) {
    if (!d.error || !this.deliveries.delete(d)) return
    this.prune()
    this.update()
  }

  signal(sender: Sender, message: Signal) {
    const watch = this.watches.get(sender)
    if (!watch || !this.connected(sender)) return
    if (message.kind === 'status') {
      // An RTT above one tick is still valid. Ignore duplicates and answers
      // older than the latest status or rejection we've processed.
      const index = watch.probes.indexOf(message.id)
      if (index === -1) return
      watch.probes.splice(0, index + 1)
      this.renew(sender, watch)
      if (watch.open === message.open) return
      watch.open = message.open
      if (this.failures.length) this.update()
    } else if (message.kind === 'rejected') {
      const d = [...this.deliveries].find(d => d.request.sender === sender && d.attempt.id === message.id)
      if (!d) return
      d.error = message.reason
      this.renew(sender, watch)
      watch.open = false
      watch.probes = []
      this.update()
    }
  }

  // Probe only senders with active, queued or unconfirmed requests. Control
  // socket availability and the life of the remote browser are independent.
  private watch(sender: Sender) {
    if (this.watches.has(sender)) return
    const state: Watch = { open: false, probes: [] }
    this.watches.set(sender, state)
    this.renew(sender, state)
    this.interval ??= setInterval(() => this.tick(), 1000)
    this.probe(sender, state)
  }

  private renew(sender: Sender, watch: Watch) {
    clearTimeout(watch.expiry)
    watch.expiry = setTimeout(() => {
      if (this.watches.get(sender) !== watch) return
      this.prune(sender)
      this.link?.lost(sender)
    }, lostAfter)
  }

  private probe(sender: Sender, watch: Watch) {
    const id = crypto.randomUUID()
    watch.probes.push(id)
    this.link?.signal(sender, { kind: 'probe', id })
  }

  private tick() {
    const now = Date.now()
    for (const [sender, watch] of this.watches) {
      this.probe(sender, watch)
    }
    for (const d of this.deliveries) {
      if (!d.error && now - d.at >= 5000) {
        d.error = 'unconfirmed'
        const watch = this.watches.get(d.request.sender)
        if (watch) { watch.open = false; watch.probes = [] }
        this.update()
      }
    }
  }

  private remove(request: Request) {
    const active = request === this.current
    this.queue = this.queue.filter(r => r !== request)
    this.stopUnusedWatches()
    if (active) this.activate()
    else this.update()
  }

  private activate() {
    clearTimeout(this.timer)
    const next = this.current
    if (next) this.notify?.('request')
    if (next?.timeout !== undefined) {
      next.expiresAt = Date.now() + next.timeout * 1000
      this.timer = setTimeout(() => this.submit(next, 'cancel'), next.timeout * 1000)
    }
    this.update()
  }

  private stopUnusedWatches() {
    for (const [sender, watch] of this.watches) {
      if (!this.queue.some(r => r.sender === sender && r.id) &&
          ![...this.deliveries].some(d => d.request.sender === sender)) {
        clearTimeout(watch.expiry)
        this.watches.delete(sender)
      }
    }
    if (!this.watches.size) {
      clearInterval(this.interval)
      this.interval = undefined
    }
  }

  prune(lost?: Sender) {
    const before = this.current
    const keep = (sender: Sender) => sender !== lost && this.connected(sender)
    this.queue = this.queue.filter(r => keep(r.sender))
    for (const d of this.deliveries) if (!keep(d.request.sender)) this.deliveries.delete(d)
    this.stopUnusedWatches()
    for (const sender of this.pending.keys()) if (!this.connected(sender)) this.pending.delete(sender)
    if (before !== this.current) this.activate()
  }

  clear() {
    this.pending.clear()
    this.queue = []
    this.deliveries.clear()
    this.stopUnusedWatches()
    clearTimeout(this.timer)
  }
}
