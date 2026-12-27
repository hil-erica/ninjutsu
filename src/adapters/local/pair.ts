import type { Peer, RoomAdapter, RoomEvent } from '../../session/room'

// Two local windows, one peer per role. Reuse Session, the v1 codec and the
// normal subscription lifecycle without opening a network or device connection.
type Signal =
  | { kind: 'hello' | 'welcome' | 'bye' }
  | { kind: 'subscribe' | 'unsubscribe'; id: string }
  | { kind: 'data'; id: string; line: string }
type Packet = Signal & { from: string; name: string; to?: string }

export function createPairRoom(remote: string): RoomAdapter {
  return { async join({ room, user }) {
    const channel = new BroadcastChannel('ninjutsu:debug:' + room)
    const selfId = crypto.randomUUID()
    let peer: Peer | undefined
    let outgoing: string | undefined
    let incoming: { id: string; receive: (line: string) => void } | undefined
    let emit: ((event: RoomEvent) => void) | undefined
    let closed = false

    function post(signal: Signal, to = peer?.id) {
      if (!closed) channel.postMessage({ ...signal, from: selfId, name: user, to })
    }
    function leave() {
      if (closed) return
      post({ kind: 'bye' })
      closed = true
      channel.close()
      window.removeEventListener('pagehide', leave)
    }
    window.addEventListener('pagehide', leave)
    return {
      selfId,
      peers: () => peer ? [peer] : [],
      publications: () => peer ? [{ id: peer.id, publisher: peer.id, source: { kind: 'data' } }] : [],
      incomingData: member => peer?.id === member && outgoing ? [outgoing] : [],
      observe(callback) {
        emit = callback
        return () => { emit = undefined }
      },
      async publish() {
        channel.onmessage = ({ data: packet }: MessageEvent<Packet>) => {
          if (!packet || packet.name !== remote || (packet.to && packet.to !== selfId)) return
          if (packet.kind === 'hello' || packet.kind === 'welcome') {
            if (peer && peer.id !== packet.from) return
            const added = !peer
            peer = { id: packet.from, name: remote }
            if (packet.kind === 'hello') post({ kind: 'welcome' })
            if (added) emit?.({ kind: 'members' })
            return
          }
          if (!peer || peer.id !== packet.from || packet.to !== selfId) return
          switch (packet.kind) {
            case 'subscribe':
              outgoing = packet.id
              emit?.({ kind: 'incoming', memberId: peer.id, dataId: packet.id })
              break
            case 'unsubscribe':
              if (packet.id === outgoing) outgoing = undefined
              break
            case 'data':
              if (packet.id === incoming?.id) incoming?.receive(packet.line)
              break
            case 'bye':
              peer = outgoing = incoming = undefined
              emit?.({ kind: 'left', memberId: packet.from })
              break
          }
        }
        post({ kind: 'hello' })
      },
      async subscribe(publication) {
        if (publication.publisher !== peer?.id) throw new Error('Peer left')
        const id = crypto.randomUUID()
        function detach() {
          if (incoming?.id !== id) return
          incoming = undefined
          post({ kind: 'unsubscribe', id }, publication.publisher)
        }
        return {
          id,
          listen(receive) {
            incoming = { id, receive }
            post({ kind: 'subscribe', id }, publication.publisher)
            return detach
          },
          async unsubscribe() { detach() },
        }
      },
      write(line) {
        if (!outgoing) throw new Error('Peer is not subscribed')
        post({ kind: 'data', id: outgoing, line })
      },
      async renew() {},
      async leave() { leave() },
    }
  } }
}
