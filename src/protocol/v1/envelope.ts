export interface Identity { user: string; room: string }
export interface Message { type: 'direct' | 'broadcast'; to: string; body: string }
export interface Envelope extends Message { v: 1; id: string; ts: number; from: string; room: string; requestId?: string }

export function broadcast(body: string): Message {
  return { type: 'broadcast', to: '*', body }
}

export function direct(to: string, body: string): Message {
  if (!to.trim() || to === '*') throw new Error('Invalid direct recipient')
  return { type: 'direct', to, body }
}

export function serialize(sender: Identity, message: Message, id: string, ts: number, requestId?: string) {
  const { type, to, body } = message
  const packet: Envelope = { v: 1, id, type, to, from: sender.user, room: sender.room, ts, body, requestId }
  return JSON.stringify(packet)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function jsonObject(raw: string) {
  try {
    const value: unknown = JSON.parse(raw)
    return isRecord(value) ? value : null
  } catch { return null }
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}

export function decodeFrame(raw: unknown) {
  if (raw instanceof Uint8Array || raw instanceof ArrayBuffer) {
    try { raw = new TextDecoder('utf-8', { fatal: true }).decode(raw) } catch { return null }
  }
  return typeof raw === 'string' ? jsonObject(raw) : raw
}

export function decodeIncoming(raw: unknown): Envelope | null {
  const p = decodeFrame(raw)
  if (!isRecord(p) || p.v !== 1 || !nonempty(p.id) || !Number.isSafeInteger(p.ts) ||
      !nonempty(p.room) || !nonempty(p.from) || !nonempty(p.to) || typeof p.body !== 'string') return null
  if (p.type !== 'direct' && p.type !== 'broadcast') return null
  if (p.requestId !== undefined && (!nonempty(p.requestId) || p.requestId.length > 128)) return null
  if ((p.type === 'broadcast') !== (p.to === '*')) return null
  return p as unknown as Envelope
}
