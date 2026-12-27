import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createChannel, type Ports } from '../src/control/channel'
import { ControlSocket } from '../src/adapters/bridge/control-socket'
import { readButtons } from '../src/protocol/v1/buttons'
import { decodeIncoming, type Envelope } from '../src/protocol/v1/envelope'
import { classify, joinOptions, memberName, publishOptions } from '../src/protocol/v1/metadata'
import type { Operation, Point, Target } from '../src/protocol/v1/operations'

type Payload = Omit<Envelope, 'id' | 'ts'>
type ActionInputs = {
  click: Point
  doubleClick: Point & { hand: string }
  dragFromPreviousDoubleClick: Point & { hand: string; to: [number, number] }
  chooseBehavior: Target & { pointid: string; behaviordata: string }
  playGesture: { gesture: string }
  analogGesture: { side: 'left' | 'right'; hand: string; start: [number, number]; move: [number, number] }
  teleopeModeSelected: 'manual' | 'auto' | 'semi-auto'
  faceSelected: 'positive' | 'negative' | 'auto'
  sendEmotion: [number, number]
  sendAttractiveness: number
  optionalButton: { file: string; buttonId: string }
  say: string
  sendChatMessage: { to: string; text: string }
  selectBehavior: { from: string; requestid: string; inputvalue?: string }
  cancelRequest: { from: string }
  closeRemote: string
  skywayReceive: Payload
  skywaySequence: Payload[]
  wsReceive: string
}
type Input = { [K in keyof ActionInputs]: { action: K; input: ActionInputs[K] } }[keyof ActionInputs]
type Sample = Input & { id: string; as: string; skyway: Payload[]; ws: string[] }
const samples: Sample[] = JSON.parse(readFileSync('docs/compatibility/v1-samples.json', 'utf8')).cases
const epoch = 1700000000000
const sender = { name: 'robot', memberId: 'member-robot', generation: 1 }

function capture(user = 'operator', overrides: Partial<Ports> = {}) {
  const skyway: Payload[] = []
  const ws: string[] = []
  const display: string[] = []
  const closed: string[] = []
  const channel = createChannel({ room: 'demo', user }, {
    id: () => 'id-' + skyway.length, now: () => epoch,
    write(line) {
      const { id, ts, ...payload } = JSON.parse(line)
      assert.equal(id, 'id-' + skyway.length)
      assert.equal(ts, epoch)
      skyway.push(payload)
    },
    permit: () => true,
    bridge(body) { ws.push(body); return true },
    display(peer, body) { display.push(peer.name + '/' + body) },
    close(peer) { closed.push(peer.memberId) },
    ...overrides,
  })
  return { skyway, ws, display, closed, channel }
}

// Translate recorded stimuli to production operations. Neither the expected frames
// nor the P0 VM are passed into the new implementation.
function drive(channel: ReturnType<typeof createChannel>, { action, input }: Input) {
  const send = (op: Operation) => channel.send(op)
  function receive(packet: Payload, index: number) {
    channel.fromPeer({ ...sender, name: packet.from, memberId: 'member-' + packet.from },
      JSON.stringify({ ...packet, id: 'in-' + index, ts: epoch + index }))
  }
  switch (action) {
    case 'click': return send({ kind: 'click', point: input })
    case 'doubleClick': return send({ kind: 'double', point: input, hand: input.hand })
    case 'dragFromPreviousDoubleClick': {
      const { hand, to: [x, y] } = input
      send({ kind: 'drag', point: input, hand })
      send({ kind: 'drag', point: { ...input, x, y }, hand })
      return send({ kind: 'dragEnd', point: { ...input, x, y }, hand })
    }
    case 'chooseBehavior': return send({ kind: 'behavior', target: input, pointid: input.pointid, behaviordata: input.behaviordata })
    case 'playGesture': return send({ kind: 'gesture', gesture: input.gesture })
    case 'analogGesture': {
      const { side, hand, start, move } = input
      send({ kind: 'analog', phase: 'Start', position: start, hand, side })
      send({ kind: 'analog', phase: 'Move', position: move, hand, side })
      return send({ kind: 'analog', phase: 'End', hand, side })
    }
    case 'teleopeModeSelected': return send({ kind: 'mode', mode: input })
    case 'faceSelected': return send({ kind: 'face', face: input })
    case 'sendEmotion': return send({ kind: 'emotion', arousal: input[0], valence: input[1] })
    case 'sendAttractiveness': return send({ kind: 'interest', value: input })
    case 'optionalButton': {
      const buttons = readButtons([JSON.parse(readFileSync('public/docs/' + input.file, 'utf8'))])
      const button = buttons.find(b => b.id === input.buttonId)
      assert.ok(button)
      return send({ kind: 'optional', button })
    }
    case 'say': return send({ kind: 'say', text: input })
    case 'sendChatMessage': return send({ kind: 'chat', text: input.text, recipient: input.to === 'all' ? undefined : input.to })
    case 'selectBehavior': return send({ kind: 'select', to: input.from, selection: input.requestid, extra: input.inputvalue })
    case 'cancelRequest': return send({ kind: 'cancel', to: input.from })
    case 'closeRemote': return send({ kind: 'close', to: input })
    case 'wsReceive': return channel.fromBridge(input)
    case 'skywayReceive': return receive(input, 0)
    case 'skywaySequence': return input.forEach(receive)
    default: throw new Error('Unmapped action')
  }
}

for (const sample of samples) {
  test('P2 v1 | ' + sample.id, () => {
    const result = capture(sample.as)
    drive(result.channel, sample)
    assert.deepEqual(result.skyway, sample.skyway)
    assert.deepEqual(result.ws, sample.ws)
    assert.deepEqual(result.closed, sample.id === 'data-close' ? ['member-robot'] : [])
    if (sample.id === 'data-other' || sample.id === 'data-close') assert.deepEqual(result.display, [])
  })
}

test('T02 | preserve special characters in Say, free text and event fields', () => {
  const text = '引用"と\\改行\r\n=テスト'
  const { channel, skyway, ws } = capture('op"1')
  channel.send({ kind: 'say', text })
  channel.send({ kind: 'answer', to: 'robot', fields: [{ key: 'name', value: text }] })
  channel.send({ kind: 'behavior', target: { remotepeerid: 'r"1', trackid: 1 }, pointid: '', behaviordata: text })
  assert.equal(JSON.parse(skyway[0]!.body.slice(4)).tts, text)
  assert.deepEqual(JSON.parse(skyway[1]!.body.slice(14)), { answerdata: [{ name: text }] })
  assert.deepEqual(ws, [skyway[1]!.body])
  const fields = JSON.parse(skyway[2]!.body)
  assert.equal(fields.peerid, 'op"1')
  assert.equal(fields.selectbehaivorevent.behaviordata, text)
})

const packet: Envelope = { v: 1, id: 'in', ts: epoch, type: 'broadcast', from: 'robot', room: 'demo', to: '*', body: 'request={}' }

test('T07 | reject malformed envelopes, spoofed and cross-room messages without side effects', () => {
  const { channel, skyway, ws, display, closed } = capture()
  for (const raw of ['{', null, {}, new Uint8Array([255]), ...[
    { v: 2 }, { ts: null }, { id: '' }, { to: 'operator' }, { type: 'direct' }, { room: 'elsewhere' },
    { from: 'other' }, { body: null }, { from: 'other', body: 'chat=forcelogout=operator' },
  ].map(value => ({ ...packet, ...value }))]) {
    assert.equal(channel.fromPeer(sender, raw).kind, 'drop')
  }
  assert.deepEqual([skyway, ws, display, closed], [[], [], [], []])
  assert.deepEqual(decodeIncoming(new TextEncoder().encode(JSON.stringify(packet))), packet)
})

test('T07 | deliver legacy command text intact and do not render malformed JSON', () => {
  const { channel, ws, display } = capture()
  for (const body of ['request={', 'chat=forcelogout=operator']) channel.fromPeer(sender, { ...packet, body })
  assert.deepEqual(ws, ['request={', 'chat=forcelogout=operator'])
  assert.equal(display.length, 1)
})

test('P4 | directing a mode operation changes only destination and type on both frames', () => {
  const { channel, skyway } = capture()
  channel.send({ kind: 'mode', mode: 'manual' }, 'robot')
  const reference = samples.find(entry => entry.id === 'mode-manual')!.skyway
  assert.deepEqual(skyway, reference.map(packet => ({ ...packet, type: 'direct', to: 'robot' })))
})

test('T11 | hiding a request keeps its permitted bridge delivery', () => {
  const { channel, ws, display } = capture()
  channel.fromPeer(sender, packet, false)
  assert.deepEqual(ws, ['request={}'])
  assert.deepEqual(display, [])
})

test('T02 | invalid input and partial writes are not retried', () => {
  let writes = 0
  const { channel } = capture('op', { write() { if (++writes === 2) throw new Error('fail') } })
  assert.throws(() => channel.send({ kind: 'mode', mode: 'manual' }), /fail/)
  channel.fromBridge(new Uint8Array([1]))
  channel.send({ kind: 'say', text: 'debug=local' })
  assert.equal(writes, 2)
  assert.throws(() => readButtons([{ buttons: [{ id: 'a' }] }]))
})

test('T02 | metadata and topology including shares', () => {
  assert.equal(samples.length, 49)
  assert.equal(memberName({ id: '1', ...joinOptions('r') }), 'r')
  assert.equal(memberName({ id: '1', metadata: 'bad', name: 'fallback' }), 'fallback')
  assert.deepEqual(publishOptions({ kind: 'data' }, '1', 'r', 'sfu'), { type: 'p2p', metadata: '{"label":"data","id":"1","userName":"r"}' })
  assert.deepEqual(publishOptions({ kind: 'audio' }, '1', 'r', 'sfu'), { type: 'sfu', metadata: '{"label":"local_audio","track":0,"id":"1","userName":"r"}' })
  const camera = publishOptions({ kind: 'camera', track: 2 }, '1', 'r', 'p2p')
  assert.equal(camera.metadata, '{"label":"localVideo_2","track":2,"id":"1","userName":"r"}')
  assert.deepEqual(classify('video', camera.metadata), { kind: 'camera', track: 2 })
  for (const kind of ['share_display', 'share_audio'] as const) {
    const share = publishOptions({ kind }, '1', 'r', 'sfu')
    assert.deepEqual(share, { metadata: JSON.stringify({ label: kind, userId: '1', userName: 'r' }) })
    assert.deepEqual(classify(kind === 'share_audio' ? 'audio' : 'video', share.metadata), { kind })
  }
})

test('T06 | socket retries once after ten seconds, manual stop and old events cannot restart it', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  class Fake extends EventTarget {
    readyState = 1
    sent: string[] = []
    send(body: string) { this.sent.push(body) }
    close() { this.readyState = 3; this.dispatchEvent(new Event('close')) }
    message(data: unknown) { this.dispatchEvent(new MessageEvent('message', { data })) }
  }
  const sockets: Fake[] = []
  const out = capture()
  const bridge = new ControlSocket(out.channel.fromBridge, () => {}, () => {
    const socket = new Fake()
    sockets.push(socket)
    return socket
  })
  bridge.schedule('wss://control.invalid')
  t.mock.timers.tick(9999)
  assert.equal(sockets.length, 0)
  bridge.setRetry(false)
  t.mock.timers.tick(10000)
  assert.equal(sockets.length, 0)
  bridge.schedule('wss://control.invalid')
  t.mock.timers.tick(9999)
  assert.equal(sockets.length, 0)
  t.mock.timers.tick(1)
  assert.equal(sockets.length, 1)
  sockets[0]!.message('extension= =\r\n')
  assert.equal(bridge.send('a=b'), true)
  assert.deepEqual(sockets[0]!.sent, ['a=b'])
  sockets[0]!.close()
  assert.equal(bridge.send('missed'), false)
  t.mock.timers.tick(9999)
  assert.equal(sockets.length, 1)
  t.mock.timers.tick(1)
  assert.equal(sockets.length, 2)
  assert.deepEqual(sockets[1]!.sent, [])
  sockets[0]!.readyState = 1
  sockets[0]!.message('stale')
  sockets[1]!.message(new Uint8Array([1]))
  assert.deepEqual(out.skyway.map(p => p.body), ['extension= =\r\n'])
  sockets[1]!.close()
  bridge.disconnect()
  t.mock.timers.tick(20_000)
  assert.equal(sockets.length, 2)
  bridge.schedule('wss://control.invalid')
  bridge.connect('wss://control.invalid', true)
  assert.equal(sockets.length, 3)
  t.mock.timers.tick(20_000)
  assert.equal(sockets.length, 3)
  bridge.disconnect()
})
