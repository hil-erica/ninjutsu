import { createChannel } from '../control/channel'
import { route, type Sender } from '../control/route'
import { decodeFrame, isRecord, type Envelope, type Identity } from '../protocol/v1/envelope'
import { encodeSignal, readSignal, type Attempt, type Signal } from '../control/request-link'
import type { Operation } from '../protocol/v1/operations'
import { Session } from '../session/session'
import type { RoomAdapter, TokenProvider } from '../session/room'
import type { SubscriptionEvents } from '../session/subscriptions'

export interface EndpointOptions {
  v2?: (sender: Sender, raw: unknown) => void
  identity: Identity
  room: RoomAdapter
  token?: TokenProvider
  bridge: (body: string, sender?: Sender) => boolean
  sent?: (line: string) => void
  display: (sender: Sender, body: string, requestId?: string) => void
  requestLink?: { open: () => boolean; receive: (sender: Sender, signal: Signal) => void }
  change: () => void
  failure: (reason: string) => void
  media?: SubscriptionEvents['media']
  relay?: 'manual' | 'connected'
  authorize: (sender: Sender, packet: Envelope) => boolean
  showRequests: boolean
}

export function createEndpoint(options: EndpointOptions) {
  const grants = new Map<string, number>()
  const { identity, room, token = async () => '', change, display, failure } = options
  const session: Session = new Session(identity, room, token, {
    change() {
      if (session.state !== 'ready') grants.clear()
      for (const [id, generation] of grants) {
        if (!session.connections.some(s => s.memberId === id && s.generation === generation && session.accepts(s))) {
          grants.delete(id)
        }
      }
      change()
    },
    media: options.media, failure,
    pausedData(sender, raw) {
      if (options.v2) return
      // Signaling can be interrupted while the P2P data stream is still receiving.
      // Only consume a validated Close. Do not forward, display, acknowledge or queue commands.
      const result = route(raw, identity, sender, false, peer => session.canCloseWhilePaused(peer))
      if (result.kind === 'close') void session.close(sender.memberId)
    },
    data(sender, raw) {
      try {
        if (options.v2) return options.v2(sender, raw)
        const frame = decodeFrame(raw)
        if (isRecord(frame) && frame.requestLink === 1) {
          if (!options.requestLink || !session.accepts(sender)) return
          const message = readSignal(identity, sender, frame)
          if (message?.kind === 'probe') {
            signal(sender, { kind: 'status', id: message.id, open: options.requestLink.open() })
          } else if (message) options.requestLink.receive(sender, message)
          return
        }
        const result = channel.fromPeer(sender, frame, options.showRequests)
        if (result.kind === 'drop' && result.reason !== 'recipient') failure(result.reason)
      } catch { failure('receive') }
    },
  })
  function signal(sender: Sender, message: Signal) {
    if (!session.accepts(sender)) return
    try { session.write(encodeSignal(identity, sender, message)) }
    catch { /* An unanswered probe expires without replaying the previous command. */ }
  }
  const channel = createChannel(identity, {
    signal: options.requestLink ? signal : undefined,
    bridgeOpen: options.requestLink?.open,
    write(line) {
      session.write(line)
      options.sent?.(line)
    },
    permit: sender => session.accepts(sender),
    bridge: options.bridge,
    forward: (sender, packet) => session.accepts(sender) &&
      (options.relay === 'connected' || grants.get(sender.memberId) === sender.generation) &&
      options.authorize(sender, packet),
    display,
    close: sender => { void session.close(sender.memberId) },
  })

  function allow(id: string, allowed: boolean) {
    grants.delete(id)
    const current = session.connections.find(peer => peer.memberId === id)
    if (allowed && current && session.accepts(current)) grants.set(id, current.generation)
    change()
  }

  function send(operation: Operation, target?: Sender, attempt?: Attempt) {
    if (options.v2) return false
    const active = session.connections.filter(peer => session.accepts(peer))
    if (!active.length || operation.kind === 'close') return false
    if ('to' in operation && !active.some(p => p.name === operation.to)) return false
    if (operation.kind === 'chat' && operation.recipient && !active.some(p => p.name === operation.recipient)) return false
    if (target && !session.accepts(target)) return false
    if (operation.kind === 'say' && (!operation.text || operation.text.startsWith('debug='))) return false
    try { channel.send(operation, target?.name, attempt); return true }
    catch { failure('send'); return false }
  }

  async function close(id: string) {
    const peer = session.connections.find(p => p.memberId === id)
    const notify = peer && session.state === 'ready' && session.members.filter(p => p.name === peer.name).length === 1
    grants.delete(id)
    const cleanup = session.close(id)
    if (notify && !options.v2) {
      try { channel.send({ kind: 'close', to: peer.name }) } catch { failure('notify') }
    }
    await cleanup
  }

  return {
    session, allow, send, close, signal,
    allowed: (id: string) => options.relay === 'connected'
      ? session.connections.some(s => s.memberId === id && session.accepts(s)) : grants.has(id),
    fromBridge(text: string) {
      if (options.v2) return
      if (session.state !== 'ready' || !session.connections.some(s =>
        session.accepts(s) && (options.relay === 'connected' || grants.has(s.memberId)))) return
      try { channel.fromBridge(text) } catch { failure('send') }
    },
  }
}

export type Endpoint = ReturnType<typeof createEndpoint>
