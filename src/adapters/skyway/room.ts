import type { LocalDataStream, LocalRoomMember, Room, SkyWayContext } from '@skyway-sdk/room'
import { joinOptions, memberName, classify, publishOptions } from '../../protocol/v1/metadata'
import type { Connection, RoomAdapter } from '../../session/room'
import type { MediaSources } from '../../media/sources'
import type { Topology } from '../../config/preferences'

type SDK = typeof import('@skyway-sdk/room')

function connected(sdk: SDK, context: SkyWayContext, room: Room, me: LocalRoomMember, user: string,
  media?: MediaSources, topology: Topology = 'p2p'): Connection {
  let data: LocalDataStream | undefined
  return {
    selfId: me.id,
    peers: () => room.members.filter(member => member.id !== me.id)
      .map(member => ({ id: member.id, name: memberName(member) })),
    publications: () => room.publications.map(p => ({
      id: p.id, publisher: p.publisher.id, source: classify(p.contentType, p.metadata),
    })),
    incomingData: memberId => room.subscriptions.filter(sub =>
      sub.subscriber.id === memberId && sub.publication.publisher.id === me.id && sub.contentType === 'data'
    ).map(sub => sub.id),
    async subscribe(publication) {
      const { stream, subscription } = await me.subscribe(publication.id)
      const unsubscribe = () => me.unsubscribe(subscription.id)
      if (stream.contentType === 'data') {
        return { id: subscription.id, unsubscribe, listen: fn => stream.onData.add(fn).removeListener }
      }
      return { id: subscription.id, unsubscribe, track: stream.track }
    },
    observe(notify) {
      const events = [
        room.onMemberListChanged.add(() => notify({ kind: 'members' })),
        room.onMemberMetadataUpdated.add(() => notify({ kind: 'members' })),
        room.onMemberLeft.add(({ member }) => notify({ kind: 'left', memberId: member.id })),
        room.onStreamPublished.add(() => notify({ kind: 'publications' })),
        room.onStreamUnpublished.add(() => notify({ kind: 'publications' })),
        room.onPublicationSubscribed.add(({ subscription: sub }) => {
          if (sub.publication.publisher.id === me.id && sub.subscriber.id !== me.id) {
            notify({ kind: 'incoming', memberId: sub.subscriber.id, dataId: sub.contentType === 'data' ? sub.id : undefined })
          }
        }),
        room.onPublicationUnsubscribed.add(({ subscription: sub }) => {
          if (sub.subscriber.id === me.id) notify({ kind: 'ended', subscriptionId: sub.id })
        }),
        context.onTokenUpdateReminder.add(() => notify({ kind: 'renew' })),
        context.onTokenExpired.add(() => notify({ kind: 'fatal' })),
        context.onFatalError.add(() => notify({ kind: 'fatal' })),
        context.onReconnectStart.add(() => notify({ kind: 'interrupted' })),
        context.onReconnectSuccess.add(() => notify({ kind: 'resumed' })),
        room.onClosed.add(() => notify({ kind: 'closed' })),
      ]
      return () => events.forEach(event => event.removeListener())
    },
    async publish() {
      const stream = await sdk.SkyWayStreamFactory.createDataStream()
      await me.publish(stream, publishOptions({ kind: 'data' }, me.id, user, 'p2p'))
      data = stream
      await media?.attach({
        async publish(input) {
          const track = input.track.clone()
          const stream = track.kind === 'audio' ? new sdk.LocalAudioStream(track) : new sdk.LocalVideoStream(track)
          try {
            const pub = await me.publish(stream, publishOptions(input.source, me.id, user, topology))
            return async () => {
              stream.release()
              await me.unpublish(pub.id)
            }
          } catch (error) {
            stream.release()
            throw error
          }
        },
      })
    },
    write(line) {
      if (!data) throw new Error('Data stream unavailable')
      data.write(line)
    },
    renew: token => context.updateAuthToken(token),
    async leave() {
      data = undefined
      try {
        try { await media?.detach() } finally { await room.leave(me) }
      }
      finally {
        try { await room.dispose() }
        finally { context.dispose() }
      }
    },
  }
}

export function createSkyWayAdapter(load: () => Promise<SDK> = () => import('@skyway-sdk/room'),
  media?: MediaSources, topology?: Topology): RoomAdapter {
  return { async join(identity, token) {
    const sdk = await load()
    const context = await sdk.SkyWayContext.Create(token, { log: { level: 'disable' } })
    let room: Room | undefined
    try {
      room = await sdk.SkyWayRoom.FindOrCreate(context, { name: identity.room })
      const me = await room.join(joinOptions(identity.user))
      return connected(sdk, context, room, me, identity.user, media, topology)
    } catch (error) {
      try { await room?.dispose() } finally { context.dispose() }
      throw error
    }
  } }
}
