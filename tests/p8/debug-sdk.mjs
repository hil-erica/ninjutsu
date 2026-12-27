// Served by the debug test only. Replace room signaling, keep real SDK media
// wrappers and let Chrome transport every frame, sample and v1 message.
function event() {
  const handlers = new Set()
  return {
    add(fn) { handlers.add(fn); return { removeListener: () => handlers.delete(fn) } },
    fire(value) { for (const fn of handlers) fn(value) },
  }
}

const pc = new RTCPeerConnection({ iceServers: [] })
const channel = pc.createDataChannel('v1', { negotiated: true, id: 0 })
const tracks = {}
const onData = event()
channel.onmessage = e => onData.fire(e.data)
pc.ontrack = ({ track }) => { tracks[track.kind] = track }

export const SkyWayStreamFactory = { createDataStream: () => ({ write: line => channel.send(line) }) }
export const SkyWayContext = {
  async Create(token, { rtcConfig }) {
    window.testTurnPolicy = rtcConfig.turnPolicy
    if (token.split('.').length !== 3) throw new Error('Missing test token')
    return {
      onTokenUpdateReminder: event(), onTokenExpired: event(), onFatalError: event(),
      onReconnectStart: event(), onReconnectSuccess: event(), dispose: () => pc.close(),
    }
  },
}

export const SkyWayRoom = {
  async FindOrCreate(context, { name }) {
    let seq = 0
    const me = {
      async publish(stream, { metadata, type }) {
        if (type !== 'p2p') throw new Error('Expected P2P')
        const contentType = stream.track?.kind ?? 'data'
        const sender = stream.track && pc.addTrack(stream.track)
        const toggle = async enabled => {
          // Use the shipped SDK wrapper, including its temporary silent track.
          await stream.setEnabled(enabled)
          await sender.replaceTrack(stream.track)
        }
        const pub = { id: me.id + contentType, type, contentType, publisher: { id: me.id }, metadata,
          disable: () => toggle(false),
          enable: () => toggle(true),
          stream, getRTCPeerConnection: () => pc }
        room.publications.push(pub)
        room.onStreamPublished.fire({ publication: pub })
        return pub
      },
      async unpublish() {},
      async subscribe(id) {
        const publication = room.publications.find(p => p.id === id)
        const { contentType } = publication
        const stream = { contentType, onData, track: tracks[contentType] }
        const subscription = { id: 'sub-' + ++seq, subscriber: me, publication, contentType, stream,
          getRTCPeerConnection: () => pc }
        room.subscriptions.push(subscription)
        const local = room.publications.find(p => p.publisher.id === me.id && p.contentType === contentType)
        if (local) room.subscriptions.push({ id: 'out-' + subscription.id, subscriber: room.members[1], publication: local, contentType })
        return { subscription, stream }
      },
      async unsubscribe(id) { room.subscriptions = room.subscriptions.filter(s => s.id !== id && s.id !== 'out-' + id) },
    }
    const room = {
      members: [me], publications: [], subscriptions: [],
      onMemberListChanged: event(), onMemberMetadataUpdated: event(), onMemberLeft: event(),
      onStreamPublished: event(), onStreamUnpublished: event(), onClosed: event(),
      onPublicationSubscribed: event(), onPublicationUnsubscribed: event(),
      async join({ metadata }) {
        me.id = 'member-' + JSON.parse(metadata).userName
        me.metadata = metadata
        return me
      },
      async leave() {}, async dispose() {},
    }
    window.link = {
      pc, channel,
      snapshot: () => ({ name, member: { id: me.id, metadata: me.metadata }, pubs: room.publications.map(
        ({ id, type, contentType, publisher, metadata }) => ({ id, type, contentType, publisher, metadata })) }),
      announce(other) {
        if (other.name !== name) throw new Error('Room mismatch')
        room.members.push(other.member)
        room.onMemberListChanged.fire()
        for (const publication of other.pubs) {
          room.publications.push(publication)
          room.onStreamPublished.fire({ publication })
        }
      },
      extraVideo(add, track = 1) {
        const id = 'extra-' + track
        const video = room.publications.find(p => p.publisher.id !== me.id && p.contentType === 'video')
        if (add) {
          const extra = { ...video, id, metadata: JSON.stringify({ ...JSON.parse(video.metadata), label: 'localVideo_' + track, track }) }
          room.publications.push(extra)
          room.onStreamPublished.fire({ publication: extra })
        } else {
          room.publications = room.publications.filter(p => p.id !== id)
          room.onStreamUnpublished.fire({})
        }
      },
      toggleRemoteVideo() {
        const video = room.publications.find(p => p.publisher.id !== me.id && p.contentType === 'video')
        if (video) {
          this.mutedVideo = video
          room.publications = room.publications.filter(p => p !== video)
          room.onStreamUnpublished.fire({ publication: video })
        } else {
          room.publications.push(this.mutedVideo)
          room.onStreamPublished.fire({ publication: this.mutedVideo })
        }
      },
      incoming() {
        const publication = room.publications.find(p => p.publisher.id === me.id && p.contentType === 'data')
        const subscription = { id: 'in-' + ++seq, subscriber: room.members[1], publication, contentType: 'data' }
        room.subscriptions.push(subscription)
        room.onPublicationSubscribed.fire({ subscription })
      },
    }
    return room
  },
}
