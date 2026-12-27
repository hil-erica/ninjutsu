import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSkyWayAdapter } from '../src/adapters/skyway/room'

function event<T>() {
  const callbacks = new Set<(value: T) => void>()
  return {
    add(fn: (value: T) => void) {
      callbacks.add(fn)
      return { removeListener: () => callbacks.delete(fn) }
    },
    fire(value: T) { for (const fn of callbacks) fn(value) },
    size: () => callbacks.size,
  }
}

test('T03/T05 | SDK adapter uses nested subscription ID, removes listeners and disposes the room', async () => {
  const cleanup: string[] = []
  const data = event<string>()
  const listen = event<unknown>()
  const pub = { id: 'p', contentType: 'data', publisher: { id: 'a', metadata: '{"userName":"Alice"}' } }
  const me = {
    id: 'local',
    async subscribe(id: string) {
      assert.equal(id, pub.id)
      return { stream: { contentType: 'data', onData: data }, subscription: { id: 'inner', publication: pub } }
    },
    async unsubscribe(id: string) { cleanup.push(id) },
    async publish(_: unknown, opts: { type: string }) { assert.equal(opts.type, 'p2p') },
  }
  const room = {
    members: [me, pub.publisher], publications: [pub],
    onMemberListChanged: listen, onMemberMetadataUpdated: listen, onMemberLeft: listen,
    onStreamPublished: listen, onStreamUnpublished: listen, onPublicationSubscribed: listen,
    onPublicationUnsubscribed: listen, onClosed: listen,
    async join(options: { metadata: string }) {
      assert.equal(options.metadata, '{"userName":"op"}')
      return me
    },
    async leave() { cleanup.push('leave') },
    async dispose() { cleanup.push('room') },
  }
  const context = {
    onTokenUpdateReminder: listen, onTokenExpired: listen, onFatalError: listen,
    onReconnectStart: listen, onReconnectSuccess: listen,
    dispose() { cleanup.push('context') },
  }
  const sdk = {
    SkyWayContext: { Create: async () => context },
    SkyWayRoom: { FindOrCreate: async () => room },
    SkyWayStreamFactory: { createDataStream: async () => ({}) },
  }
  const adapter = createSkyWayAdapter(async () => sdk as unknown as typeof import('@skyway-sdk/room'))
  const connection = await adapter.join({ user: 'op', room: 'demo' }, 'test')
  const stop = connection.observe(() => {})
  assert.ok(listen.size() > 0)
  await connection.publish()
  assert.deepEqual(connection.peers(), [{ id: 'a', name: 'Alice' }])
  const sub = await connection.subscribe(connection.publications()[0]!)
  const received: unknown[] = []
  const remove = sub.listen!(line => received.push(line))
  data.fire('one')
  remove()
  await sub.unsubscribe()
  data.fire('late')
  assert.deepEqual(received, ['one'])
  assert.equal(data.size(), 0)
  stop()
  assert.equal(listen.size(), 0)
  await connection.leave()
  assert.deepEqual(cleanup, ['inner', 'leave', 'room', 'context'])
})

test('Leaving while the last data publication is pending detaches media and disposes once', async () => {
  const pending = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const actions: string[] = []
  const sdk = {
    SkyWayContext: { Create: async () => ({ dispose() { actions.push('context') } }) },
    SkyWayRoom: { FindOrCreate: async () => ({
      join: async () => ({ id: 'me', async publish() { started.resolve(); await pending.promise } }),
      async leave() { actions.push('leave') },
      async dispose() { actions.push('room') },
    }) },
    SkyWayStreamFactory: { createDataStream: async () => ({}) },
  }
  const adapter = createSkyWayAdapter(async () => sdk as unknown as typeof import('@skyway-sdk/room'), {
    async attach() { actions.push('attach') }, async detach() { actions.push('detach') },
  })
  const connection = await adapter.join({ user: 'op', room: 'trial' }, 'fake')
  const publication = connection.publish()
  await started.promise
  await Promise.all([connection.leave(), connection.leave()])
  pending.resolve()
  await assert.rejects(publication, /closed/)
  assert.throws(() => connection.write('stale'))
  assert.deepEqual(actions, ['attach', 'detach', 'leave', 'room', 'context'])
})
