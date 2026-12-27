import type { LocalDataStream, LocalRoomMember, Room, SkyWayContext } from '@skyway-sdk/room'
import { joinOptions, memberName, classify, publishOptions } from '../../protocol/v1/metadata'
import type { Connection, RoomAdapter } from '../../session/room'
import type { MediaPort } from '../../session/transport'
import type { Topology } from '../../config/preferences'

import { roomMetrics } from './metrics'

type SDK = typeof import('@skyway-sdk/room')

function connected(sdk: SDK, context: SkyWayContext, room: Room, me: LocalRoomMember, user: string,
  media?: MediaPort, topology: Topology = 'p2p'): Connection {
  let data: LocalDataStream | undefined
  let leaving: Promise<void> | undefined
  let attached = false
  function ensureOpen() {
    if (leaving) throw new Error('Connection closed')
  }
  async function dispose() {
    try {
      try { if (attached) await media?.detach() } finally { await room.leave(me) }
    } finally {
      try { await room.dispose() } finally { context.dispose() }
    }
  }
  return {
    selfId: me.id,
    metrics: roomMetrics(room, me.id),
    peers: () => room.members.filter(member => member.id !== me.id)
      .map(member => ({ id: member.id, name: memberName(member) })),
    publications: () => room.publications.map(p => ({
      id: p.id, publisher: p.publisher.id, source: classify(p.contentType, p.metadata),
    })),
    incomingData: memberId => room.subscriptions.filter(sub =>
      sub.subscriber.id === memberId && sub.publication.publisher.id === me.id && sub.contentType === 'data'
    ).map(sub => sub.id),
    async subscribe(publication) {
      ensureOpen()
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
      ensureOpen()
      // Match Ninjutsu2: publish the microphone and cameras before the control channel.
      attached = !!media
      await media?.attach({
        async publish(input) {
          ensureOpen()
          const track = input.track.clone()
          const Stream = track.kind === 'audio' ? sdk.LocalAudioStream : sdk.LocalVideoStream
          let wrapper: InstanceType<typeof Stream>
          try { wrapper = new Stream(track) }
          catch (error) { track.stop(); throw error }
          try {
            const pub = await me.publish(wrapper, publishOptions(input.source, me.id, user, topology))
            const release = async () => {
              try { await me.unpublish(pub.id) } finally { wrapper.release() }
            }
            if (input.key !== 'mic') return Object.assign(release, {publicationId: pub.id})
            return Object.assign(release, {
              async setEnabled(enabled: boolean) {
                ensureOpen()
                if (!enabled) {
                  wrapper.track.enabled = false
                  await pub.disable()
                } else {
                  await pub.enable()
                  // The SDK swaps a silent track for the original during enable().
                  wrapper.track.enabled = true
                }
              },
              replaceAudio(raw: MediaStreamTrack) {
                ensureOpen()
                const clone = raw.clone()
                let next
                try {
                  next = new sdk.LocalAudioStream(clone)
                  pub.replaceStream(next, { releaseOldStream: false })
                } catch (error) {
                  if (next) next.release()
                  else clone.stop()
                  throw error
                }
                const old = wrapper
                wrapper = next
                old.release()
              },
            })
          } catch (error) {
            wrapper.release()
            throw error
          }
        },
      })
      ensureOpen()
      const stream = await sdk.SkyWayStreamFactory.createDataStream()
      ensureOpen()
      await me.publish(stream, publishOptions({ kind: 'data' }, me.id, user, 'p2p'))
      ensureOpen()
      data = stream
    },
    write(line) {
      if (!data) throw new Error('Data stream unavailable')
      data.write(line)
    },
    renew: token => context.updateAuthToken(token),
    leave() {
      data = undefined
      return leaving ??= Promise.resolve().then(dispose)
    },
  }
}

export function createSkyWayAdapter(load: () => Promise<SDK> = () => import('@skyway-sdk/room'),
  media?: MediaPort, topology?: Topology, allowTurn = true): RoomAdapter {
  return { async join(identity, token) {
    const sdk = await load()
    const context = await sdk.SkyWayContext.Create(token, {
      log: { level: 'disable' }, rtcConfig: { turnPolicy: allowTurn ? 'enable' : 'disable' },
    })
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
