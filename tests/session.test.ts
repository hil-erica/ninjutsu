import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { Session } from '../src/session/session'
import type { Connection, Publication, RoomEvent, Subscription } from '../src/session/room'
import type { Sender } from '../src/control/route'

class MockRoom implements Connection {
  selfId = 'self'
  people = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
  pubs: Publication[] = [
    { id: 'pub1', publisher: 'a', source: { kind: 'data' } },
    { id: 'pub2', publisher: 'b', source: { kind: 'data' } },
  ]
  subscribed: string[] = []
  released: string[] = []
  detached: string[] = []
  inbound: string[] = []
  incomingData() { return this.inbound }
  published = 0
  left = 0
  renewed: string[] = []
  listeners: Array<(value: unknown) => void> = []
  notifications?: (event: RoomEvent) => void
  subscribeFail = new Set<string>()
  releaseFail = new Set<string>()
  delay?: Promise<void>
  peers() { return this.people }
  publications() { return this.pubs }
  async subscribe(pub: Publication): Promise<Subscription> {
    const id = 'sub-' + pub.id + '-' + this.subscribed.length
    this.subscribed.push(pub.id)
    await this.delay
    if (this.subscribeFail.has(pub.id)) throw new Error('subscribe')
    return {
      id,
      listen: fn => {
        this.listeners.push(fn) // retain for late events even after disposal
        return () => { this.detached.push(id) }
      },
      unsubscribe: async () => {
        this.released.push(id)
        if (this.releaseFail.has(pub.id)) throw new Error('unsubscribe')
      },
    }
  }
  observe(callback: (e: RoomEvent) => void) {
    this.notifications = callback
    return () => { this.notifications = undefined }
  }
  async publish() { this.published++ }
  write() {}
  async renew(token: string) { this.renewed.push(token) }
  async leave() { this.left++ }
}

function harness(room = new MockRoom()) {
  const errors: string[] = []
  const packets: Sender[] = []
  const tokens: string[] = []
  let seq = 0
  const adapter = { async join(_identity: unknown, token: string) {
    tokens.push(token)
    return room
  } }
  const session = new Session({ user: 'me', room: 'demo' }, adapter, async () => 'mock-' + ++seq, {
    change() {}, failure: stage => errors.push(stage), data: peer => packets.push(peer),
  })
  return { room, session, packets, errors, tokens, adapter }
}

test('T03 | single in-flight Ready, cleanup after publish failure, retry', async () => {
  const { room, session, errors } = harness()
  room.publish = async () => { throw new Error('test') }
  const first = session.ready()
  assert.equal(session.ready(), first)
  await first
  assert.equal(session.state, 'failed')
  assert.equal(room.left, 1)
  assert.equal(room.notifications, undefined)
  assert.deepEqual(errors, ['publish'])
  room.publish = MockRoom.prototype.publish
  await session.ready()
  assert.equal(session.state, 'ready')
  assert.equal(room.published, 1)
})

test('Incoming media subscription while publishing does not allow commands until data is ready', async () => {
  const { session, room } = harness()
  const pending = Promise.withResolvers<void>()
  room.publish = () => pending.promise
  const joining = session.ready()
  await tick()
  assert.equal(session.state, 'publishing')
  room.notifications!({ kind: 'incoming', memberId: 'a' })
  await tick()
  const peer = session.connections[0]!
  assert.deepEqual(room.subscribed, ['pub1'])
  assert.equal(session.accepts(peer), false)
  assert.throws(() => session.write('before-ready'), /unavailable/)
  pending.resolve()
  await joining
  assert.equal(session.accepts(peer), true)
  session.write('after-ready')
  assert.deepEqual(room.subscribed, ['pub1'])
  await session.leave()
})

test('T05 | only a new and still active data subscription can reopen a closed call', async () => {
  const { room, session } = harness()
  await session.ready()
  room.inbound = ['original']
  await session.call('a')
  await session.close('a')
  for (const dataId of ['original', 'stale', undefined]) room.notifications!({ kind: 'incoming', memberId: 'a', dataId })
  await tick()
  assert.equal(session.status('a'), 'closed')
  room.inbound = ['new']
  room.notifications!({ kind: 'incoming', memberId: 'a', dataId: 'new' })
  await tick()
  assert.equal(session.status('a'), 'connected')
  assert.deepEqual(room.subscribed, ['pub1', 'pub1'])
})

test('T06 | room closure does not recreate an intentionally closed room', async () => {
  const { room, session, tokens } = harness()
  await session.ready()
  room.notifications!({ kind: 'closed' })
  await tick()
  assert.equal(session.state, 'failed')
  assert.equal(room.left, 1)
  assert.equal(tokens.length, 1)
})

test('T03 | a late join must leave after cancellation', async () => {
  const { room, adapter, session } = harness()
  const deferred = Promise.withResolvers<MockRoom>()
  adapter.join = () => deferred.promise
  const task = session.ready()
  await tick()
  await session.leave()
  deferred.resolve(room)
  await task
  assert.equal(room.left, 1)
  assert.equal(room.published, 0)
  assert.equal(session.state, 'idle')
})

test('T04 | simultaneous incoming, manual Call, added publication and removal', async () => {
  const { room, session } = harness()
  await session.ready()
  const call = session.call('a')
  room.notifications!({ kind: 'incoming', memberId: 'a' })
  room.pubs.push({ id: 'pub3', publisher: 'a', source: { kind: 'audio' } })
  room.notifications!({ kind: 'publications' })
  assert.equal(await call, 'connected')
  assert.deepEqual(room.subscribed, ['pub1', 'pub3'])
  room.pubs.pop()
  room.notifications!({ kind: 'publications' })
  await tick()
  assert.deepEqual(room.released, ['sub-pub3-1'])
  assert.equal(session.status('a'), 'connected')
})

test('T04 | all failed, partial, retry only missing subscriptions', async () => {
  const { room, session } = harness()
  room.pubs.push({ id: 'pub3', publisher: 'a', source: { kind: 'camera', track: 1 } })
  room.subscribeFail = new Set(['pub1', 'pub3'])
  await session.ready()
  assert.equal(await session.call('a'), 'failed')
  room.subscribeFail.delete('pub1')
  assert.equal(await session.call('a'), 'partial')
  room.subscribeFail.clear()
  assert.equal(await session.call('a'), 'connected')
  assert.deepEqual(room.subscribed, ['pub1', 'pub3', 'pub1', 'pub3', 'pub3'])
})

test('T05 | synchronous revocation, other peer, stale events and explicit recall', async () => {
  const { room, session, packets } = harness()
  await session.ready()
  await session.call('a')
  await session.call('b')
  room.listeners[0]!('hello')
  const first = packets[0]!
  assert.ok(session.accepts(first))
  const done = session.close('a')
  assert.ok(!session.accepts(first))
  room.listeners[0]!('stale')
  room.listeners[1]!('still active')
  room.notifications!({ kind: 'incoming', memberId: 'a' })
  await Promise.all([done, session.close('a')])
  assert.deepEqual(room.released, ['sub-pub1-0'])
  assert.deepEqual(room.detached, room.released)
  assert.equal(session.status('a'), 'closed')
  await session.call('a')
  room.listeners[0]!('stale')
  room.listeners[2]!('new')
  assert.deepEqual(packets.map(p => p.memberId), ['a', 'b', 'a'])
  assert.ok(!session.accepts(first))
  assert.ok(session.accepts(packets[2]!))
  room.people = []
  room.notifications!({ kind: 'left', memberId: 'b' })
  assert.equal(session.status('b'), 'closed')
  await session.leave()
  assert.equal(room.released.length, 3)
})

test('T05 | late result is released without installing a listener', async () => {
  const { room, session } = harness()
  const pending = Promise.withResolvers<void>()
  room.delay = pending.promise
  await session.ready()
  const task = session.call('a')
  await session.close('a')
  pending.resolve()
  assert.equal(await task, 'closed')
  assert.deepEqual(room.released, ['sub-pub1-0'])
  assert.equal(room.listeners.length, 0)
})

test('T05 | unsubscribe failure does not stop remaining cleanup or restore delivery', async () => {
  const { room, session, errors, packets } = harness()
  room.pubs.push({ id: 'pub3', publisher: 'a', source: { kind: 'data' } })
  await session.ready()
  await session.call('a')
  room.releaseFail.add('pub1')
  await session.close('a')
  room.listeners.forEach(fn => fn('late'))
  assert.deepEqual(packets, [])
  assert.deepEqual(errors, ['unsubscribe'])
  assert.equal(room.released.length, 2)
  room.releaseFail.clear()
  await session.leave()
  assert.deepEqual(room.released, ['sub-pub1-0', 'sub-pub3-1', 'sub-pub1-0'])
})

test('T06 | interrupt, resume, token renewal and fatal recovery invalidate old callbacks', async () => {
  const { room, session, packets, tokens } = harness()
  await session.ready()
  await session.call('a')
  const notify = room.notifications!
  notify({ kind: 'interrupted' })
  room.listeners[0]!('stale')
  assert.throws(() => session.write('during outage'))
  assert.equal(packets.length, 0)
  notify({ kind: 'resumed' })
  await tick()
  assert.equal(session.state, 'ready')
  assert.equal(room.subscribed.length, 1)
  notify({ kind: 'renew' })
  notify({ kind: 'renew' })
  await tick()
  assert.deepEqual(room.renewed, ['mock-2'])
  room.listeners[0]!('ok')
  notify({ kind: 'fatal' })
  notify({ kind: 'fatal' })
  await tick()
  assert.deepEqual(tokens, ['mock-1', 'mock-3'])
  assert.equal(room.left, 1)
  assert.equal(room.published, 2)
  assert.equal(room.subscribed.length, 2)
  notify({ kind: 'interrupted' })
  assert.equal(session.state, 'ready')
  room.listeners[0]!('stale')
  room.listeners[1]!('new')
  assert.equal(packets.length, 2)
  assert.notEqual(packets[0]!.generation, packets[1]!.generation)
})

test('T06 | a second interruption invalidates an in-flight recovery', async () => {
  const { room, session, packets } = harness()
  await session.ready()
  await session.call('a')
  const pending = Promise.withResolvers<void>()
  room.delay = pending.promise
  room.pubs.push({ id: 'other', publisher: 'a', source: { kind: 'data' } })
  room.notifications!({ kind: 'interrupted' })
  room.notifications!({ kind: 'resumed' })
  room.notifications!({ kind: 'interrupted' })
  pending.resolve()
  await tick()
  assert.equal(session.state, 'recovering')
  room.listeners[0]!('after obsolete resume')
  assert.equal(packets.length, 0)
  room.notifications!({ kind: 'resumed' })
  await tick()
  assert.equal(session.state, 'ready')
  room.listeners[0]!('current')
  assert.equal(packets.length, 1)
})

test('T06 | identity change after fatal failure requires reselection', async () => {
  const { room, session, errors } = harness()
  await session.ready()
  await session.call('a')
  room.people = [{ id: 'a2', name: 'A' }]
  room.notifications!({ kind: 'fatal' })
  await tick()
  assert.deepEqual(errors, ['reselect'])
  assert.equal(session.status('a2'), 'closed')
})

test('T07 | duplicate display names block relay', async () => {
  const { room, session, packets } = harness()
  await session.ready()
  await session.call('a')
  room.listeners[0]!('hello')
  room.people.push({ id: 'c', name: 'A' })
  assert.ok(!session.accepts(packets[0]!))
})

test('T06 | immediate Call waits for all previous releases for that peer only', async () => {
  const { room, session } = harness()
  room.pubs.push({ id: 'video', publisher: 'a', source: { kind: 'camera', track: 0 } })
  const release = Promise.withResolvers<void>()
  const subscribe = room.subscribe.bind(room)
  room.subscribe = async pub => {
    const sub = await subscribe(pub)
    if (pub.id === 'video') sub.unsubscribe = () => release.promise
    return sub
  }
  await session.ready()
  await session.call('a')
  const close = session.close('a')
  const recall = session.call('a')
  room.notifications!({ kind: 'publications' })
  assert.equal(await session.call('b'), 'connected')
  assert.deepEqual(room.subscribed, ['pub1', 'video', 'pub2'])
  assert.equal(session.status('a'), 'pending')
  release.resolve()
  await close
  assert.equal(await recall, 'connected')
  assert.deepEqual(room.subscribed, ['pub1', 'video', 'pub2', 'pub1', 'video'])
  await session.leave()
})

test('T06 | a superseded Call cannot subscribe after its predecessor finishes', async () => {
  const { room, session } = harness()
  const first = Promise.withResolvers<void>()
  room.delay = first.promise
  await session.ready()
  const pending = session.call('a')
  await session.close('a')
  const recall = session.call('a')
  await session.close('a')
  first.resolve()
  assert.equal(await pending, 'closed')
  assert.equal(await recall, 'closed')
  assert.deepEqual(room.subscribed, ['pub1'])
  assert.deepEqual(room.released, ['sub-pub1-0'])
  assert.equal(room.listeners.length, 0)
  await session.leave()
})

for (const resumeFirst of [true, false]) {
  test('T06 | Ready waits for both recovery and publication, resume first = ' + resumeFirst, async () => {
    const { room, session } = harness()
    const publish = Promise.withResolvers<void>()
    room.publish = () => publish.promise
    const starting = session.ready()
    await tick()
    room.notifications!({ kind: 'interrupted' })
    const resume = () => room.notifications!({ kind: 'resumed' })
    if (resumeFirst) resume()
    else publish.resolve()
    await tick()
    assert.throws(() => session.write('too early'))
    if (resumeFirst) publish.resolve()
    else resume()
    await starting
    session.write('ready')
    await session.leave()
  })
}

test('T06 | Leave cancels a pending recovery during publication', async () => {
  const { room, session } = harness()
  const publish = Promise.withResolvers<void>()
  room.publish = () => publish.promise
  const starting = session.ready()
  await tick()
  room.notifications!({ kind: 'interrupted' })
  publish.resolve()
  await tick()
  await session.leave()
  await starting
  assert.equal(room.left, 1)
  assert.equal(session.state, 'idle')
})
