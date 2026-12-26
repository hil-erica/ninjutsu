import test from 'node:test'
import assert from 'node:assert/strict'
import { createPage } from './p0/harness.mjs'
import { perform } from './p0/replay.mjs'
import { createChannel } from '../src/control/channel.ts'

function modern(user) {
  const forwarded = []
  const written = []
  const closed = []
  const channel = createChannel({ user, room: 'demo' }, {
    write: line => written.push(JSON.parse(line)),
    bridge: body => { forwarded.push(body); return true },
    permit: () => true,
    display() {},
    close: sender => closed.push(sender.name),
  })
  return { channel, written, forwarded, closed }
}

async function legacy(user) {
  const env = createPage(user)
  const socket = env.openControl()
  const pub = env.sky.addPeer('operator')
  assert.equal(await env.page.callRemoteOne('operator'), true)
  return { env, socket, deliver: packet => env.sky.deliver(pub, packet) }
}

test('T16 | new operator to two legacy receivers, direct mode pair, Say and broadcast', async () => {
  const a = await legacy('A')
  const b = await legacy('B')
  const op = modern('operator')
  op.channel.send({ kind: 'mode', mode: 'manual' }, 'A')
  op.channel.send({ kind: 'say', text: 'test' }, 'B')
  op.channel.send({ kind: 'gesture', gesture: 'hello' })
  for (const packet of op.written) {
    await a.deliver(packet)
    await b.deliver(packet)
  }
  const [start, mode, say, gesture] = op.written.map(packet => packet.body)
  assert.deepEqual(a.socket.sent, [start, mode, gesture])
  assert.deepEqual(b.socket.sent, [say, gesture])
  assert.deepEqual([...a.env.diagnostics, ...b.env.diagnostics], [])
})

test('T16 | legacy operator to new receiver, mode, Say, direct chat and bridge response', async () => {
  const old = createPage('operator')
  const control = old.openControl()
  const pub = old.sky.addPeer('robot')
  await old.page.callRemoteOne('robot')
  const robot = modern('robot')
  const peer = { name: 'operator', memberId: 'member-operator', generation: 1 }
  await perform(old, 'teleopeModeSelected', 'manual')
  await perform(old, 'say', 'こんにちは')
  await perform(old, 'sendChatMessage', { to: 'robot', text: 'hello' })
  for (const { line } of old.sky.sent) robot.channel.fromPeer(peer, line)
  assert.equal(robot.forwarded.length, 4)
  assert.deepEqual(robot.forwarded, old.sky.sent.map(item => JSON.parse(item.line).body))
  robot.channel.fromBridge('extension=  a=b\r\n')
  await old.sky.deliver(pub, robot.written[0])
  assert.deepEqual(control.sent, ['extension=  a=b\r\n'])
})

test('legacy A1/T16 | a remaining legacy subscription still forwards broadcasts after local Close', async () => {
  const robot = await legacy('robot')
  const op = modern('operator')
  await robot.env.page.closeRemote('operator')
  op.channel.send({ kind: 'say', text: 'other' }, 'other')
  op.channel.send({ kind: 'say', text: 'all' })
  for (const packet of op.written) await robot.deliver(packet)
  assert.deepEqual(robot.socket.sent, [op.written[1].body])
})
