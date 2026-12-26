import assert from 'node:assert/strict'
import test from 'node:test'
import { Requests } from '../src/control/requests'
import { encodeOperation, type Operation } from '../src/protocol/v1/operations'

const a = { memberId: '01', name: 'A', generation: 1 }
const b = { memberId: '02', name: 'B', generation: 2 }
const text = 'request={"inputobjs":[{"id":"name"},{"id":"__proto__"}]}'
const choice = 'request={"selectobjs":[{"id":"stop","type":"input"}],"timeout":2}'
const ack = 'someoneanswered=cancelrequest'

function fixture() {
  const online = new Set([a, b])
  const sent: Operation[] = []
  const warnings: string[] = []
  const requests = new Requests(peer => online.has(peer), op => { sent.push(op); return true },
    () => {}, message => warnings.push(message))
  return { requests, online, sent, warnings }
}

test('T11 | a free-text answer is escaped, directed and submitted once', () => {
  const { requests, sent } = fixture()
  requests.receive(a, text)
  const form = requests.current!
  assert.equal(requests.submit(form, { values: [] }), false)
  const result = { values: ['"a\nb"', '佐藤'] }
  assert.equal(requests.submit(form, result), true)
  assert.equal(requests.submit(form, result), false)
  assert.equal(sent.length, 1)
  const [reply] = encodeOperation('op', sent[0]!)
  assert.deepEqual(reply, {
    message: { type: 'direct', to: 'A', body: 'answerrequest={"answerdata":[{"name":"\\"a\\nb\\""},{"__proto__":"佐藤"}]}' },
    copyToBridge: true,
  })
})

test('T11 | foreign, ambiguous and delayed acknowledgements cannot advance the wrong request', () => {
  const { requests, warnings, sent } = fixture()
  requests.receive(a, text)
  const first = requests.current
  requests.receive(b, text)
  requests.receive(b, ack)
  requests.receive(a, text)
  requests.receive(a, ack)
  assert.equal(warnings.length, 1)
  assert.equal(requests.current, first)
  requests.submit(first!, 'cancel')
  const next = requests.current
  assert.equal(next?.sender, a)
  requests.receive(a, ack)
  assert.equal(requests.current, next)
  requests.receive(a, ack)
  assert.equal(requests.current, undefined)
  assert.deepEqual(sent, [{ kind: 'cancel', to: 'A' }])
})

test('T11 | start each timeout on display and release callbacks on disconnect and leave', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { requests, online, sent } = fixture()
  requests.receive(a, choice)
  requests.receive(b, choice)
  t.mock.timers.tick(1999)
  requests.submit(requests.current!, { choice: 'stop', extra: '確認' })
  t.mock.timers.tick(1999)
  assert.equal(sent.length, 1)
  t.mock.timers.tick(1)
  requests.receive(a, choice)
  online.delete(a)
  requests.prune()
  assert.equal(requests.current, undefined)
  requests.receive(b, choice)
  requests.clear()
  t.mock.timers.tick(5000)
  assert.deepEqual(sent, [{ kind: 'select', to: 'A', selection: 'stop', extra: '確認' }, { kind: 'cancel', to: 'B' }])
})
