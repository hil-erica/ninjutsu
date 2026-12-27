import assert from 'node:assert/strict'
import test from 'node:test'
import { createChannel } from '../src/control/channel'
import { Requests } from '../src/control/requests'
import { readSignal, encodeSignal, type Attempt, type Signal } from '../src/control/request-link'
import type { Sender } from '../src/control/route'
import type { Envelope } from '../src/protocol/v1/envelope'
import type { Operation } from '../src/protocol/v1/operations'

const a = { memberId: '01', generation: 1, name: 'robotA' }
const b = { memberId: '02', generation: 2, name: 'robotB' }
const operator = { memberId: '03', generation: 3, name: 'operator' }
const text = 'request={"inputobjs":[{"id":"memo"}]}'

function controller() {
  const frames: string[] = []
  const received: Envelope[] = []
  const signals: Signal[] = []
  let state = 'offline'
  const channel = createChannel({ user: a.name, room: 'room' }, {
    bridgeOpen: () => state !== 'offline',
    bridge(body) {
      if (state === 'throw') throw new Error('socket closed')
      if (state === 'offline') return false
      frames.push(body)
      return true
    },
    write(line) { received.push(JSON.parse(line)) },
    signal(peer, signal) { assert.equal(peer, operator); signals.push(signal) },
    permit: () => true, forward: () => state !== 'deny', display() {}, close() {},
  })
  return { channel, frames, received, signals, setState: (value: string) => { state = value } }
}

for (const body of ['answerrequest={"selectdata":"yes"}', 'cancelrequest']) {
  test('relay only confirms successful writes and refuses duplicate replies: ' + body, () => {
    const c = controller()
    c.channel.fromBridge(text)
    const [request] = c.received.splice(0)
    assert.equal(request!.body, text)
    assert.equal(request!.requestId, request!.id)
    const send = (id: string, requestId?: string) => c.channel.fromPeer(operator, {
      v: 1, room: 'room', from: operator.name, to: a.name, ts: 1, id, body, requestId, type: 'direct',
    })
    send('legacy')
    assert.equal(c.signals.length, 0)
    for (const state of ['offline', 'throw', 'deny']) {
      c.setState(state)
      send(state, request!.id)
      assert.deepEqual(c.signals.at(-1), { kind: 'rejected', id: state, reason: state === 'offline' ? 'offline' : 'failed' })
    }
    assert.deepEqual(c.frames, [])
    assert.equal(c.received.length, 0)
    c.setState('open')
    send('retry', request!.id)
    send('replayed', request!.id)
    assert.deepEqual(c.frames, [body])
    assert.equal(c.received.length, 1)
    assert.equal(c.received[0]!.body, 'someoneanswered=' + body)
    assert.equal(c.received[0]!.requestId, request!.id)
    assert.equal(c.received[0]!.to, '*')
    assert.deepEqual(c.signals.at(-1), { kind: 'rejected', id: 'replayed', reason: 'obsolete' })
  })
}

test('probes target one member and cannot be interpreted as legacy commands', () => {
  const self = { user: operator.name, room: 'demo' }
  const probe: Signal = { kind: 'probe', id: 'n1' }
  const frame = JSON.parse(encodeSignal({ user: a.name, room: 'demo' }, operator, probe))
  assert.ok(!('to' in frame) && !('body' in frame))
  assert.deepEqual(readSignal(self, a, frame), probe)
  for (const invalid of [{ from: b.name }, { peer: '*' }, { room: 'other' }, { to: '*' }, { id: '' }]) {
    assert.equal(readSignal(self, a, { ...frame, ...invalid }), undefined)
  }
})

function operatorState() {
  const probes = new Map<Sender, string>()
  const attempts: Array<{ op: Operation; attempt?: Attempt }> = []
  const lost: Sender[] = []
  const confirmed: boolean[] = []
  const requests = new Requests(() => true, (op, _, attempt) => {
    attempts.push({ op, attempt })
    return true
  }, () => {}, () => {}, undefined, {
    signal(peer, msg) { probes.set(peer, msg.id) },
    lost(peer) { lost.push(peer) },
    confirmed(cancel) { confirmed.push(cancel) },
  })
  const status = (peer: Sender, id = probes.get(peer)!) => requests.signal(peer, { kind: 'status', id, open: true })
  return { requests, attempts, probes, lost, confirmed, status }
}

test('rejection preserves the reply, recovery requires a manual retry, and unrelated acknowledgements cannot consume it', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  const { requests, attempts, probes, status, confirmed } = operatorState()
  requests.receive(a, text, 'first')
  requests.receive(b, text, 'other')
  requests.submit(requests.current!, { values: ['入力した回答'] })
  const id = attempts[0]!.attempt!.id
  const reject: Signal = { kind: 'rejected', id, reason: 'offline' }
  requests.signal(b, reject)
  assert.equal(requests.failures.length, 0)
  requests.signal(a, reject)
  const failed = requests.failures[0]!
  assert.equal(requests.current?.sender, b)
  assert.equal(requests.retry(failed), false)
  const old = probes.get(a)
  t.mock.timers.tick(1000)
  status(a, old)
  assert.equal(requests.canRetry(failed), false)
  status(a)
  assert.equal(attempts.length, 1)
  assert.equal(requests.retry(failed), true)
  assert.equal(requests.retry(failed), false)
  assert.deepEqual(attempts[0]!.op, attempts[1]!.op)
  assert.notEqual(id, attempts[1]!.attempt!.id)
  requests.signal(a, reject)
  assert.equal(requests.failures.length, 0)
  requests.receive(b, 'someoneanswered=cancelrequest', 'first')
  assert.equal(requests.current?.sender, b)
  assert.deepEqual(confirmed, [])
  requests.receive(a, 'someoneanswered=answerrequest={}', 'first')
  assert.deepEqual(confirmed, [false])
  requests.clear()
})

test('the ten-second deadline affects only silent peers and old signals cannot resurrect their drafts', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  const { requests, lost, status, probes, attempts } = operatorState()
  requests.receive(a, text, '1')
  requests.receive(b, text, '2')
  const delayed = probes.get(b)!
  t.mock.timers.tick(2000)
  status(b, delayed)
  t.mock.timers.tick(7999)
  assert.equal(requests.current?.sender, a)
  t.mock.timers.tick(1)
  assert.deepEqual(lost, [a])
  assert.equal(requests.current?.sender, b)
  status(a)
  assert.equal(requests.waiting.length, 0)
  assert.equal(attempts.length, 0)
  requests.clear()
  t.mock.timers.tick(15000)
  assert.deepEqual(lost, [a])
})

test('a lost cancellation confirmation cannot cause automatic retries, even after discarding', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  const { requests, attempts, status, lost } = operatorState()
  requests.receive(a, text, '1')
  requests.submit(requests.current!, 'cancel')
  t.mock.timers.tick(5000)
  const failed = requests.failures[0]!
  assert.equal(failed.error, 'unconfirmed')
  t.mock.timers.tick(1000)
  status(a)
  requests.discard(failed)
  assert.equal(requests.retry(failed), false)
  t.mock.timers.tick(12000)
  assert.equal(attempts.length, 1)
  assert.deepEqual(lost, [])
})
