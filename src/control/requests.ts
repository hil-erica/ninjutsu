import { isRecord, jsonObject } from '../protocol/v1/envelope'
import type { Operation } from '../protocol/v1/operations'
import type { Sender } from './route'

interface Field { id: string; label: string; description: string; extra: boolean }
export interface Request {
  sender: Sender
  description: string
  kind: 'choice' | 'input'
  fields: Field[]
  timeout?: number
}
export type Answer = { choice: string; extra?: string } | { values: string[] } | 'cancel'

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
      description: typeof item.description === 'string' ? item.description : '', extra: item.type === 'input' })
  }
  const seconds = Number(object.timeout)
  const timeout = object.timeout != null && Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined
  return { sender, kind, fields, timeout, description: typeof object.description === 'string' ? object.description : '' }
}

export class Requests {
  private queue: Request[] = []
  private pending = new Map<Sender, number>()
  private timer?: ReturnType<typeof setTimeout>
  get current() { return this.queue[0] }

  constructor(
    private connected: (sender: Sender) => boolean,
    private send: (op: Operation) => boolean,
    private update: () => void,
    private report: (message: string) => void,
  ) {}

  receive(sender: Sender, body: string) {
    if (!this.connected(sender)) return
    if (body.startsWith('request=')) {
      const request = parseRequest(sender, body.slice(8))
      if (!request) { this.report('要求の形式を確認してください。'); return }
      this.queue.push(request)
      if (this.queue.length === 1) this.activate()
    } else if (body.startsWith('someoneanswered=')) {
      // v1 notifications have no request ID. Do not consume the next request for a delayed echo.
      const count = this.pending.get(sender) ?? 0
      if (count) { this.pending.set(sender, count - 1); return }
      const matches = this.queue.filter(r => r.sender === sender)
      if (matches.length > 1) { this.report('同じ送信元からの回答済み通知を特定できません。'); return }
      const request = matches[0]
      if (request) this.remove(request)
    }
  }

  submit(request: Request, result: Answer) {
    if (request !== this.current || !this.connected(request.sender)) return false
    const to = request.sender.name
    let op: Operation
    if (result === 'cancel') op = { kind: 'cancel', to }
    else if ('choice' in result && request.kind === 'choice' && request.fields.some(f => f.id === result.choice)) {
      op = { kind: 'select', to, selection: result.choice, extra: result.extra }
    } else if ('values' in result && request.kind === 'input' && result.values.length === request.fields.length) {
      op = { kind: 'answer', to, fields: request.fields.map((field, i) => ({ key: field.id, value: result.values[i]! })) }
    } else return false

    this.pending.set(request.sender, (this.pending.get(request.sender) ?? 0) + 1)
    this.remove(request)
    const sent = this.send(op)
    if (!sent) {
      const count = this.pending.get(request.sender) ?? 0
      if (count > 0) this.pending.set(request.sender, count - 1)
      this.report('回答の送信を確認できません。')
    }
    return sent
  }

  private remove(request: Request) {
    const active = request === this.current
    this.queue = this.queue.filter(r => r !== request)
    if (active) this.activate()
  }

  private activate() {
    clearTimeout(this.timer)
    const next = this.current
    if (next?.timeout !== undefined) {
      this.timer = setTimeout(() => this.submit(next, 'cancel'), next.timeout * 1000)
    }
    this.update()
  }

  prune() {
    const before = this.current
    this.queue = this.queue.filter(r => this.connected(r.sender))
    for (const sender of this.pending.keys()) if (!this.connected(sender)) this.pending.delete(sender)
    if (before !== this.current) this.activate()
  }

  clear() {
    this.pending.clear()
    this.queue = []
    clearTimeout(this.timer)
  }
}
