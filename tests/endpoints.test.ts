import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { createEndpoint } from '../src/app/endpoint'
import { createLocalRoom } from '../src/adapters/local/room'
import { ControlSocket } from '../src/adapters/bridge/control-socket'
import type { Point } from '../src/protocol/v1/operations'

const point: Point = { remotepeerid: 'robot', trackid: 1, width: 640, height: 360, x: 320, y: 90 }

function lab() {
  const room = createLocalRoom()
  return async (user: string) => {
    const ws: string[] = []
    const errors: string[] = []
    const messages: string[] = []
    const socket = Object.assign(new EventTarget(), {
      readyState: 1, send: (text: string) => ws.push(text), close() {},
    })
    const bridge = new ControlSocket(() => {}, () => {}, () => socket)
    bridge.connect('wss://mock.invalid')
    const endpoint = createEndpoint({
      identity: { room: 'demo', user }, room, token: async () => 'mock',
      bridge: body => bridge.send(body), display: (_, body) => messages.push(body),
      change() {}, failure: reason => errors.push(reason),
      authorize: () => true, showRequests: true,
    })
    await endpoint.session.ready()
    return { ...endpoint, ws, errors, messages, id: endpoint.session.selfId! }
  }
}

test('P4 | Ready → Call → canvas click → socket → Close → Call delivers 1 → 0 → 1', async () => {
  const join = lab()
  const op = await join('operator')
  const robot = await join('robot')
  const counts = []
  for (const active of [true, false, true]) {
    if (active) {
      await op.session.call(robot.id)
      await tick()
      assert.equal(robot.session.status(op.id), 'connected')
      robot.allow(op.id, true)
    } else {
      await Promise.all([op.close(robot.id), op.close(robot.id)])
      assert.equal(robot.session.status(op.id), 'closed')
      assert.equal(robot.allowed(op.id), false)
    }
    op.send({ kind: 'click', point })
    counts.push(robot.ws.length)
    if (active) assert.equal(JSON.parse(robot.ws[0]!).clickevent.xratio, 0.5)
    robot.ws.length = 0
  }
  assert.deepEqual(counts, [1, 0, 1])
  assert.deepEqual([op.errors, robot.errors], [[], []])
})

test('P4 | mutual subscribe, grants do not survive a new call and broadcasts remain unchanged', async () => {
  const join = lab()
  const op = await join('operator')
  const a = await join('robot')
  const b = await join('other')
  await op.session.call(a.id)
  await op.session.call(b.id)
  await tick()
  assert.equal(a.session.status(op.id), 'connected')
  a.allow(op.id, true)
  op.send({ kind: 'click', point })
  assert.equal(a.ws.length, 1)
  assert.equal(b.ws.length, 0)
  assert.equal(b.messages.length, 1)
  await op.close(a.id)
  b.allow(op.id, true)
  op.send({ kind: 'mode', mode: 'manual' })
  assert.equal(b.ws.length, 2)
  assert.equal(a.ws.length, 1)
  await op.session.call(a.id)
  await tick()
  assert.equal(a.session.status(op.id), 'connected')
  op.send({ kind: 'say', text: 'test' })
  assert.equal(a.ws.length, 1)
  assert.equal(b.ws.length, 3)
  await op.session.leave()
  assert.equal(a.session.status(op.id), 'closed')
  assert.equal(b.allowed(op.id), false)
})

test('T16 | 20 one-sided calls, direct addressing, Close, no duplicate or stale deliveries', async () => {
  const join = lab()
  const operator = await join('operator')
  const a = await join('robot')
  const b = await join('other')
  await operator.session.call(b.id)
  b.allow(operator.id, true)
  for (let i = 1; i <= 20; i++) {
    await operator.session.call(a.id)
    await tick()
    assert.equal(a.session.status(operator.id), 'connected')
    a.allow(operator.id, true)
    const selected = operator.session.connections.find(s => s.memberId === a.id)!
    assert.equal(operator.send({ kind: 'say', text: 'round ' + i }, selected), true)
    assert.equal(a.ws.length, i)
    assert.equal(b.ws.length, i - 1)
    await operator.close(a.id)
    assert.equal(operator.send({ kind: 'say', text: 'stale' }, selected), false)
    assert.equal(operator.send({ kind: 'chat', text: 'test' }), true)
    assert.equal(a.ws.length, i)
    assert.equal(b.ws.length, i)
    assert.equal(a.session.connections.length, 0)
  }
  await operator.session.leave()
  assert.equal(b.session.connections.length, 0)
})

test('P4 | two operators, per-member relay and reverse WebSocket path', async () => {
  const join = lab()
  const robot = await join('robot')
  const a = await join('A')
  const b = await join('B')
  await robot.session.call(a.id)
  await robot.session.call(b.id)
  await tick()
  robot.allow(a.id, true)
  a.send({ kind: 'chat', text: 'yes' })
  b.send({ kind: 'chat', text: 'no' })
  assert.deepEqual(robot.ws, ['chat=yes'])
  robot.fromBridge('extension=  a=b\r\n')
  assert.deepEqual(a.messages, ['extension=  a=b\r\n'])
  assert.deepEqual(b.messages, a.messages)
  robot.allow(a.id, false)
  robot.fromBridge('do not replay')
  assert.equal(b.messages.length, 1)
})
