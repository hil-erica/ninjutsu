import Ajv from 'ajv'
import schema from '../../../docs/protocol/v2/schema.json'

export const controlProtocol = 'teleexistence.control.v2'
export const mediaProtocol = 'teleexistence.media.v2'
export type Target = { kind: 'human'; id: number; trackEpoch: string } |
  { kind: 'object'; id: string } |
  { kind: 'image'; cameraId: string; streamId: string; x: number; y: number }
export interface Stream {
  streamId: string; cameraId: string; publicationId: string; trackId: number
  width: number; height: number; confirmed: boolean
}
export interface Region {
  id: string; label: string; target: Target; shape: 'ellipse' | 'rect'
  x: number; y: number; width: number; height: number; actions: string[]
}
export interface Packet {
  v: 2; id: string; type: string; from: string; to: string
  sessionId: string; seq: number; timestamp: number; ttlMs: number
  memberId?: string; room?: string; replyTo?: string; controlId?: string
  payload: Record<string, unknown>
}

const check = new Ajv({strict: true}).compile<Packet>(schema)
const encoder = new TextEncoder()
export function encode(p: Packet) {
  if (!check(p) || p.from === p.to) throw new Error('Invalid v2 packet')
  const raw = JSON.stringify(p)
  if (encoder.encode(raw).length > 32768) throw new Error('Packet too large')
  return raw
}

// JSON.parse discards duplicate members. Scan quoted keys (including escapes) first.
function unique(raw: string) {
  const levels: Set<string>[] = []
  for (const m of raw.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    const token = m[0]
    if (token === '{') levels.push(new Set())
    else if (token === '}') levels.pop()
    else if (/^\s*:/.test(raw.slice(m.index! + token.length))) {
      const name = JSON.parse(token) as string, keys = levels.at(-1)
      if (!keys || keys.has(name)) return false
      keys.add(name)
    }
    if (levels.length > 20) return false
  }
  return true
}

export function decode(raw: unknown): Packet | undefined {
  try {
    if (raw instanceof ArrayBuffer || raw instanceof Uint8Array) {
      if (raw.byteLength > 32768) return
      raw = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(raw)
    }
    if (typeof raw !== 'string' || raw.length > 32768 || encoder.encode(raw).length > 32768 || !unique(raw)) return
    const p: unknown = JSON.parse(raw)
    if (check(p) && p.from !== p.to) return p
  } catch { /* Malformed input has no trusted reply address. */ }
}

export function fresh(p: Packet, now = Date.now()) {
  return p.timestamp <= now + 100 && now - p.timestamp + 100 < p.ttlMs
}
