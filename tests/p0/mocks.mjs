import assert from 'node:assert/strict'

export function createSockets() {
  const sockets = []
  class WebSocket {
    readyState = 0
    sent = []
    constructor(url) {
      this.url = url
      sockets.push(this)
    }
    open() {
      this.readyState = 1
      this.onopen?.({})
    }
    receive(data) {
      assert.equal(this.readyState, 1)
      return this.onmessage({ data })
    }
    send(data) {
      assert.equal(this.readyState, 1)
      this.sent.push(data)
    }
    close() {
      this.readyState = 3
      this.onclose?.({})
    }
  }
  return { sockets, WebSocket }
}

function createEvent() {
  const listeners = new Set()
  return {
    add(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    remove: fn => listeners.delete(fn),
    get size() { return listeners.size },
    async emit(value) {
      for (const fn of [...listeners]) await fn(value)
    },
  }
}

export function createSkyWay(name, clock) {
  const sent = []
  const dataStream = {
    kind: 'data',
    write(line) { sent.push({ line, time: clock.globals.Date.now() }) },
  }
  const unsubscribed = []
  const published = []
  const microphones = []
  const me = {
    id: 'member-' + name,
    subscriptions: [],
    async subscribe(id) {
      const publication = room.publications.find(pub => pub.id === id)
      assert.ok(publication, id)
      const stream = { onData: createEvent() }
      const subscription = { id: 'sub-' + id, publication, stream }
      this.subscriptions.push(subscription)
      return { stream, subscription }
    },
    async unsubscribe(id) {
      unsubscribed.push(id)
      const index = this.subscriptions.findIndex(s => s.id === id)
      assert.notEqual(index, -1)
      this.subscriptions.splice(index, 1)
    },
    async publish(stream, options) {
      published.push({ kind: stream.kind, type: options.type })
      return { onConnectionStateChanged: createEvent() }
    },
  }
  const room = {
    name: 'demo',
    members: [me],
    publications: [],
    joins: [],
    async join({ metadata }) {
      this.joins.push(JSON.parse(metadata).userName)
      return me
    },
    onMemberJoined: createEvent(),
    onMemberLeft: createEvent(),
    onMemberListChanged: createEvent(),
    onStreamPublished: createEvent(),
    onStreamUnpublished: createEvent(),
  }
  function addPeer(userName, contentType = 'data') {
    const id = 'member-' + userName
    let publisher = room.members.find(m => m.id === id)
    if (!publisher) {
      publisher = { id, metadata: JSON.stringify({ userName }) }
      room.members.push(publisher)
    }
    const publication = { id: 'pub-' + room.publications.length, contentType, publisher }
    room.publications.push(publication)
    return publication
  }
  async function deliver(publication, packet) {
    for (const sub of me.subscriptions.filter(s => s.publication === publication)) {
      await sub.stream.onData.emit(JSON.stringify(packet))
    }
  }
  const context = { onFatalError: createEvent(), dispose() {} }
  const sdk = {
    SkyWayContext: { Create: async () => context },
    SkyWayRoom: { FindOrCreate: async () => room },
    SkyWayStreamFactory: {
      createMicrophoneAudioStream: async constraints => {
        microphones.push(['skyway', constraints.deviceId?.exact])
        return { kind: 'mic' }
      },
      createDataStream: async () => dataStream,
    },
  }
  return { sdk, room, me, context, dataStream, sent, addPeer, deliver, published, unsubscribed, microphones }
}
