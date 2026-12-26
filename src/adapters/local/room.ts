import type { Connection, Peer, Publication, RoomAdapter, RoomEvent, Subscription } from '../../session/room'

// A local Room instance can be shared by multiple simulated endpoints.
// Data goes only to current subscribers on this instance, never to a browser socket.
export function createLocalRoom(): RoomAdapter {
  interface Endpoint extends Peer {
    emit?: (event: RoomEvent) => void
    publication?: Publication
    listeners: Map<string, { memberId: string; receive: (raw: unknown) => void }>
  }
  let sequence = 0
  const members = new Map<string, Endpoint>()
  function notify(event: RoomEvent) {
    for (const member of members.values()) member.emit?.(event)
  }
  return {
    async join(identity) {
      const id = 'local-' + ++sequence
      const me: Endpoint = { id, name: identity.user, listeners: new Map() }
      members.set(id, me)
      notify({ kind: 'members' })
      const connection: Connection = {
        selfId: id,
        peers: () => [...members.values()].filter(member => member !== me).map(({ id, name }) => ({ id, name })),
        publications: () => [...members.values()].flatMap(m => m.publication ? [m.publication] : []),
        incomingData: memberId => [...me.listeners].filter(([, sub]) => sub.memberId === memberId).map(([key]) => key),
        async subscribe(publication): Promise<Subscription> {
          const publisher = members.get(publication.publisher)
          if (!publisher || !publisher.publication) throw new Error('Peer left')
          const subId = 'sub-' + ++sequence
          return {
            id: subId,
            listen(fn) {
              publisher.listeners.set(subId, { memberId: id, receive: fn })
              queueMicrotask(() => {
                if (publisher.listeners.has(subId)) publisher.emit?.({ kind: 'incoming', memberId: id, dataId: subId })
              })
              return () => { publisher.listeners.delete(subId) }
            },
            unsubscribe: async () => { publisher.listeners.delete(subId) },
          }
        },
        observe(callback) { me.emit = callback; return () => { me.emit = undefined } },
        async publish() {
          me.publication = { id: 'data-' + id, publisher: id, source: { kind: 'data' } }
          notify({ kind: 'publications' })
        },
        write(line) {
          for (const { receive } of [...me.listeners.values()]) receive(line)
        },
        async renew() {},
        async leave() {
          me.listeners.clear()
          members.delete(id)
          notify({ kind: 'left', memberId: id })
        },
      }
      return connection
    },
  }
}
