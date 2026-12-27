import { isRecord, type Identity } from '../protocol/v1/envelope'
import type { Sender } from './route'

export type Attempt = { requestId: string; id: string }
export type RelayFailure = 'offline' | 'failed' | 'obsolete'
export type Signal =
  | { kind: 'probe'; id: string }
  | { kind: 'status'; id: string; open: boolean }
  | { kind: 'rejected'; id: string; reason: RelayFailure }

// Sideband messages deliberately have no v1 "to" or "body". Legacy subscribers
// ignore them and no browser forwards them to a controller or the chat.
export function encodeSignal(self: Identity, peer: Sender, signal: Signal) {
  return JSON.stringify({ requestLink: 1, room: self.room, from: self.user, peer: peer.name, ...signal })
}

export function readSignal(self: Identity, sender: Sender, frame: unknown): Signal | undefined {
  if (!isRecord(frame) || frame.requestLink !== 1 || frame.room !== self.room ||
    frame.peer !== self.user || frame.from !== sender.name || 'to' in frame || 'body' in frame) return
  const { kind, id, open, reason } = frame
  if (typeof id !== 'string' || !id || id.length > 128) return
  if (kind === 'probe') return { kind, id }
  if (kind === 'status' && typeof open === 'boolean') return { kind, id, open }
  if (kind === 'rejected' && (reason === 'offline' || reason === 'failed' || reason === 'obsolete')) {
    return { kind, id, reason }
  }
}
