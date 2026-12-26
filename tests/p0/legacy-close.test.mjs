// These assertions preserve evidence about the old implementation only. See docs/P0.md.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPage } from './harness.mjs'
import { perform } from './replay.mjs'
import { samples } from './samples.mjs'

function setup() {
  const operator = createPage()
  const robot = createPage('robot')
  const control = robot.openControl()
  const pub = robot.sky.addPeer('operator')
  const { action, input } = samples.cases.find(sample => sample.id === 'click')

  async function click() {
    const before = control.sent.length
    await perform(operator, action, input)
    assert.equal(operator.sky.sent.length, 1)
    const packet = JSON.parse(operator.sky.sent.shift().line)
    assert.ok(JSON.parse(packet.body).clickevent)
    await robot.sky.deliver(pub, packet)
    assert.deepEqual(control.sent.slice(before), [packet.body])
    return control.sent.length - before
  }
  return { ...robot, pub, control, click }
}

test('legacy A1/T05 | Close leaves the listener installed and Call cannot resubscribe', async () => {
  const { page, run, pub, sky, click, removed } = setup()
  assert.equal(await page.callRemoteOne('operator'), true)
  assert.equal(run('subsByPubId.size'), 1)
  const rec = page.getSub(pub.id)
  assert.equal(rec.subscription.id, undefined)
  assert.equal(rec.subscription.subscription, sky.me.subscriptions[0])
  const before = await click()
  await page.closeRemote('operator')
  assert.deepEqual(removed, ['operator'])
  assert.deepEqual(sky.unsubscribed, [])
  assert.equal(run('subsByPubId.size'), 1)
  assert.equal(rec.stream.onData.size, 1)
  const afterClose = await click()
  assert.equal(await page.callRemoteOne('operator'), false)
  const afterRecall = await click()
  assert.deepEqual([before, afterClose, afterRecall], [1, 1, 1])
})

test('legacy A1/T05 | a pending subscription completes after Close', async () => {
  const { page, sky, run, click } = setup()
  const entered = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const subscribe = sky.me.subscribe.bind(sky.me)
  sky.me.subscribe = async id => {
    entered.resolve()
    await resume.promise
    return subscribe(id)
  }
  const call = page.callRemoteOne('operator')
  await entered.promise
  await page.closeRemote('operator')
  assert.equal(run('subsByPubId.size'), 0)
  resume.resolve()
  assert.equal(await call, true)
  assert.equal(run('subsByPubId.size'), 1)
  assert.deepEqual(sky.unsubscribed, [])
  assert.equal(await click(), 1)
})

test('legacy A1/T05 | another peer stays connected, the closed peer also still forwards', async () => {
  const { page, sky, control, click, run } = setup()
  const other = sky.addPeer('other')
  assert.equal(await page.callRemoteOne('operator'), true)
  assert.equal(await page.callRemoteOne('other'), true)
  await page.closeRemote('operator')
  await sky.deliver(other, { v: 1, id: 'second', type: 'direct', from: 'other', to: 'robot',
    room: 'demo', ts: 1700000000000, body: 'extension=second' })
  assert.deepEqual(control.sent, ['extension=second'])
  assert.equal(run('subsByPubId.size'), 2)
  assert.equal(await click(), 1)
})

test('legacy A1/T05 | injected unsubscribe failure masks the error and skips the second publication', async () => {
  const { page, sky, pub, run, removed, control } = setup()
  const second = sky.addPeer('operator')
  assert.equal(await page.callRemoteOne('operator'), true)
  // Only here, unwrap the two records to reach the normally skipped cleanup loop.
  for (const publication of [pub, second]) {
    const rec = page.getSub(publication.id)
    rec.subscription = rec.subscription.subscription
  }
  const attempts = []
  sky.me.unsubscribe = async id => {
    attempts.push(id)
    throw new Error('simulated unsubscribe failure')
  }
  await assert.rejects(page.closeRemote('operator'), { name: 'ReferenceError', message: 'pid is not defined' })
  assert.deepEqual(attempts, [sky.me.subscriptions[0].id])
  assert.deepEqual(removed, ['operator'])
  assert.equal(run('subsByPubId.size'), 2)
  assert.deepEqual(sky.me.subscriptions.map(s => s.stream.onData.size), [0, 1])
  await sky.deliver(second, { v: 1, id: 'late', type: 'broadcast', from: 'operator', to: '*',
    room: 'demo', ts: 1700000000000, body: 'extension=late' })
  assert.deepEqual(control.sent, ['extension=late'])
})

test('legacy B1/T04 | a failed video-only Call reports success', async () => {
  const { page, sky, run, diagnostics } = createPage()
  sky.addPeer('robot', 'video')
  sky.me.subscribe = async () => { throw new Error('simulated video failure') }
  assert.equal(await page.callRemoteOne('robot'), true)
  assert.match(diagnostics.join(' '), /simulated video failure/)
  assert.equal(run('subsByPubId.size'), 0)
})
