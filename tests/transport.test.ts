import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createLocalRoom } from '../src/adapters/local/room'
import { Workspace } from '../src/app/workspace'
import { prepare } from '../src/app/prepare'
import { readLaunch } from '../src/config/launch'
import { readPreferences } from '../src/config/preferences'
import type { LiveProvider } from '../src/session/transport'

test('Switching providers preserves bilateral v1 operations without SDK credentials', async () => {
  const bus = createLocalRoom()
  const provider: LiveProvider = {
    id: 'alternate', label: 'Alternate', auth: 'none',
    prepare({ appId, apiKey }) {
      assert.equal(appId, '')
      assert.equal(apiKey, '')
      return { room: () => bus }
    },
  }
  function endpoint(user: string, peer: string) {
    const { setup } = readLaunch('?appid=unused&apikey=unused', readPreferences())
    const binding = prepare({ ...setup, live: true, user, room: 'trial', contacts: [peer] }, provider)
    assert.ok(!('apiKey' in binding.settings))
    assert.ok(!('appId' in binding.settings))
    return new Workspace(binding, () => {}, () => {})
  }
  const operator = endpoint('operator', 'robot')
  const robot = endpoint('robot', 'operator')
  try {
    await operator.start()
    await robot.start()
    await operator.toggle(robot.endpoint.session.selfId!)
    await tick()
    operator.setMain(operator.recipients)
    robot.setMain(robot.recipients)
    assert.equal(operator.send({ kind: 'say', text: 'sent' }), true)
    assert.equal(robot.received, 1)
    assert.equal(robot.send({ kind: 'say', text: 'received' }), true)
    assert.equal(operator.received, 1)
    await robot.toggle(operator.endpoint.session.selfId!)
    assert.equal(operator.send({ kind: 'say', text: 'closed' }), false)
    assert.equal(robot.received, 1)
  } finally { await Promise.all([operator.dispose(), robot.dispose()]) }
})

test('Main routes once per peer, preserves explicit broadcast and blocks Sub-only speech', async () => {
  const bus = createLocalRoom()
  const provider: LiveProvider = {
    id: 'test', label: 'Test', auth: 'none', prepare: () => ({ room: () => bus }),
  }
  const { setup } = readLaunch('', readPreferences())
  function workspace(user: string) {
    const prepared = prepare({ ...setup, live: true, user, room: 'trial' }, provider)
    return new Workspace(prepared, () => {}, () => {})
  }
  const op = workspace('operator'), a = workspace('A'), b = workspace('B'), c = workspace('C')
  const peers = [a, b, c]
  try {
    await op.start()
    for (const peer of peers) {
      await peer.start()
      await op.toggle(peer.endpoint.session.selfId!)
      await tick()
    }
    const first = op.recipients.find(p => p.name === 'A')!
    const other = op.recipients.find(p => p.name === 'B')!
    const say = () => op.send({ kind: 'say', text: 'ok' })
    const counts = () => peers.map(p => p.received)
    assert.equal(say(), false)
    op.setMain([first, first, other])
    assert.equal(say(), true)
    assert.deepEqual(counts(), [1, 1, 0])
    op.send({ kind: 'mode', mode: 'manual' })
    assert.deepEqual(counts(), [3, 3, 0])
    op.choose(String(other.generation))
    op.send({ kind: 'face', face: 'auto' })
    assert.deepEqual(op.commandStatus, [{ name: 'B', mode: 'manual', face: 'auto' }])
    assert.deepEqual(counts(), [3, 4, 0])
    op.choose('*')
    say()
    assert.deepEqual(counts(), [4, 5, 1])
    op.setMain([], true)
    assert.equal(say(), false)
    op.choose('*')
    assert.equal(say(), false)
    op.send({ kind: 'click', point: { remotepeerid: 'C', trackid: 1, x: 12, y: 12, width: 80, height: 80 } })
    assert.deepEqual(counts(), [4, 5, 2])
    op.setMain([first])
    await op.toggle(first.memberId)
    assert.deepEqual(op.commandStatus, [])
    assert.equal(say(), false)
    assert.deepEqual(counts(), [4, 5, 2])
    await op.toggle(first.memberId)
    await tick()
    op.setMain([op.recipients.find(p => p.name === 'A')!])
    assert.deepEqual(op.commandStatus, [{ name: 'A' }])
  } finally { await Promise.all([op, ...peers].map(peer => peer.dispose())) }
})

test('Local and paired sessions never initialize a live provider', () => {
  const provider: LiveProvider = {
    id: 'test', label: 'Test', auth: 'app-key', prepare: () => { throw new Error('Live transport selected') },
  }
  const { setup } = readLaunch('?mode=local&myuserid=op&remoteuserid=bot&apikey=unused', readPreferences())
  assert.ok(prepare(setup, provider))
  assert.ok(prepare({ ...setup, paired: true }, provider))
  assert.throws(() => prepare({ ...setup, live: true, paired: true }, provider), /Conflicting/)
})
