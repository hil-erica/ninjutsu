// Playwright serves this in place of the Room SDK chunk. It never enters dist.
// Signaling and the Room roster are simulated. Chrome carries data and media between
// two RTCPeerConnections without a STUN server, TURN server or external peer.
function event() {
  const callbacks = new Set()
  return {
    add(fn) { callbacks.add(fn); return { removeListener: () => callbacks.delete(fn) } },
    fire(value) { for (const fn of [...callbacks]) fn(value) },
    get size() { return callbacks.size },
  }
}

async function exchange(source, destination, description) {
  await source.setLocalDescription(description)
  if (source.iceGatheringState !== 'complete') {
    await new Promise(resolve => {
      const ready = () => {
        if (source.iceGatheringState === 'complete') {
          source.removeEventListener('icegatheringstatechange', ready)
          resolve()
        }
      }
      source.addEventListener('icegatheringstatechange', ready)
      ready()
    })
  }
  await destination.setRemoteDescription(source.localDescription)
}

async function pair() {
  const robot = new RTCPeerConnection({ iceServers: [] })
  const operator = new RTCPeerConnection({ iceServers: [] })
  const local = robot.createDataChannel('v1', { ordered: true })
  const received = []
  const remote = new Promise(resolve => {
    operator.ondatachannel = ({ channel }) => {
      channel.onmessage = ({ data }) => received.push(data)
      resolve(channel)
    }
  })
  const tracks = []
  operator.ontrack = ({ track }) => tracks.push(track)
  async function negotiate() {
    await exchange(robot, operator, await robot.createOffer())
    await exchange(operator, robot, await operator.createAnswer())
  }
  await negotiate()
  const caller = await remote
  if (caller.readyState !== 'open') await new Promise(resolve => caller.addEventListener('open', resolve, { once: true }))
  const data = event()
  local.onmessage = message => data.fire(message.data)
  return {
    data, received, tracks,
    async deliver(lines) {
      for (const line of lines) {
        const arrived = new Promise(resolve => local.addEventListener('message', () => resolve(), { once: true }))
        caller.send(line)
        await arrived
      }
    },
    write: line => local.send(line),
    async addTrack(track) {
      const sender = robot.addTrack(track)
      await negotiate()
      return sender
    },
    async removeTrack(sender) {
      robot.removeTrack(sender)
      await negotiate()
    },
    close() { operator.close(); robot.close() },
  }
}

let active
let sequence = 0

export class LocalVideoStream {
  constructor(track) { this.track = track }
  release() { this.track.stop() }
}
export class LocalAudioStream extends LocalVideoStream {}

export const SkyWayStreamFactory = { createDataStream: () => ({ write: line => active.link.write(line) }) }
export const SkyWayContext = {
  async Create(token) {
    if (token.split('.').length !== 3) throw new Error('Expected a local test token')
    const link = await pair()
    const context = {
      onTokenUpdateReminder: event(), onTokenExpired: event(), onFatalError: event(),
      onReconnectStart: event(), onReconnectSuccess: event(), dispose: () => link.close(),
    }
    active = { context, link }
    return context
  },
}

export const SkyWayRoom = {
  async FindOrCreate(context, { name }) {
    if (name !== 'demo') throw new Error('Unexpected room')
    const { link } = active
    const operator = { id: 'member-operator', metadata: JSON.stringify({ userName: 'operator' }) }
    const published = []
    const releases = []
    const inbound = []
    const outbound = new Map()
    const publication = { id: 'operator-data', contentType: 'data', publisher: operator }
    const me = {
      id: 'member-robot',
      async publish(stream, options) {
        const contentType = stream.track?.kind ?? 'data'
        const pub = { id: 'local-' + ++sequence, contentType, metadata: options.metadata, publisher: me }
        if (stream.track) {
          const sender = await link.addTrack(stream.track)
          outbound.set(pub.id, sender)
          pub.disable = async () => { sender.track.enabled = false }
          pub.enable = async () => { sender.track.enabled = true }
          pub.replaceStream = next => {
            if (window.p8.failMic) throw new Error('Mock replacement failure')
            void sender.replaceTrack(next.track)
          }
        }
        room.publications.push(pub)
        published.push({ ...JSON.parse(options.metadata), type: options.type })
        room.onStreamPublished.fire({ publication: pub })
        return pub
      },
      async unpublish(id) {
        const sender = outbound.get(id)
        if (sender) await link.removeTrack(sender)
        outbound.delete(id)
        const pub = room.publications.find(item => item.id === id)
        room.publications = room.publications.filter(p => p !== pub)
        room.onStreamUnpublished.fire({ publication: pub })
      },
      async subscribe(id) {
        const peerData = room.publications.find(item => item.id === id && item.publisher !== me && item.contentType === 'data')
        if (!peerData) throw new Error('Unexpected publication')
        const sub = { id: 'sub-' + ++sequence, subscriber: me, publication: peerData, contentType: 'data' }
        room.subscriptions.push(sub)
        inbound.push(sub.id)
        return { subscription: sub, stream: { contentType: 'data', onData: peerData === publication ? link.data : event() } }
      },
      async unsubscribe(id) {
        const sub = room.subscriptions.find(item => item.subscriber === me && item.id === id)
        if (!sub) throw new Error('Missing subscription')
        room.subscriptions = room.subscriptions.filter(item => item !== sub)
        releases.push(id)
        room.onPublicationUnsubscribed.fire({ subscription: sub })
      },
    }
    const room = {
      members: [me, operator], publications: [publication], subscriptions: [],
      onMemberListChanged: event(), onMemberMetadataUpdated: event(), onMemberLeft: event(),
      onStreamPublished: event(), onStreamUnpublished: event(), onClosed: event(),
      onPublicationSubscribed: event(), onPublicationUnsubscribed: event(),
      async join({ metadata }) { me.metadata = metadata; return me },
      async leave() {}, async dispose() {},
    }
    const snapshots = new Map()
    window.p8 = {
      published, inbound, releases, received: link.received, deliver: link.deliver,
      tracks: () => [...outbound.values()].map(s => [s.track.kind, s.track.id]),
      micEnabled: () => [...outbound.values()].find(s => s.track.kind === 'audio')?.track.enabled,
      async stats() {
        const counters = []
        for (const sender of outbound.values()) {
          const report = await sender.getStats()
          report.forEach(item => {
            if (item.type === 'outbound-rtp') counters.push({ kind: item.kind, bytes: item.bytesSent })
          })
        }
        return counters
      },
      async firstFrame() {
        const track = link.tracks.find(t => t.kind === 'video')
        const video = document.createElement('video')
        video.muted = true
        video.srcObject = new MediaStream([track])
        await video.play()
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.drawImage(video, 0, 0)
        const pixel = [...ctx.getImageData(16, 16, 1, 1).data]
        video.pause()
        video.srcObject = null
        return pixel
      },
      secondPeer() {
        const member = { id: 'second', metadata: JSON.stringify({ userName: 'second' }) }
        room.members.push(member)
        room.onMemberListChanged.fire()
        const data = { id: 'second-data', publisher: member, contentType: 'data' }
        room.publications.push(data)
        room.onStreamPublished.fire({ publication: data })
        const pub = room.publications.find(p => p.publisher === me && p.contentType === 'data')
        const sub = { id: 'second-call', subscriber: member, publication: pub, contentType: 'data' }
        room.subscriptions.push(sub)
        room.onPublicationSubscribed.fire({ subscription: sub })
      },
      incoming(id) {
        if (!snapshots.has(id)) {
          const pub = room.publications.find(p => p.publisher === me && p.contentType === 'data')
          const sub = { id, subscriber: operator, publication: pub, contentType: 'data' }
          room.subscriptions.push(sub)
          snapshots.set(id, sub)
        }
        room.onPublicationSubscribed.fire({ subscription: snapshots.get(id) })
      },
      depart() {
        room.members = [me]
        room.publications = room.publications.filter(p => p.publisher !== operator)
        room.onMemberLeft.fire({ member: operator })
      },
      rejoin() {
        // Model the SDK callback sequence for a fresh legacy tab with the same display name.
        operator.id = 'member-operator-' + ++sequence
        room.subscriptions = []
        snapshots.clear()
        room.members = [me, operator]
        publication.id = 'operator-data-' + ++sequence
        room.publications.push(publication)
        room.onMemberListChanged.fire()
        room.onStreamPublished.fire({ publication })
      },
      interrupt: () => context.onReconnectStart.fire(),
      resume: () => context.onReconnectSuccess.fire(),
      closeRoom: () => room.onClosed.fire(),
      get listeners() { return link.data.size },
    }
    return room
  },
}
