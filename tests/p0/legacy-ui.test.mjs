import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPage } from './harness.mjs'
import { html } from './source.mjs'

test('legacy B4/T11 | the free-text Send handler is a boolean', () => {
  const { page, run, sky, openControl } = createPage()
  const control = openControl()
  assert.match(html, /onclick="answerRequest\(\)">Send/)
  assert.equal(typeof page.answerRequest, 'boolean')
  assert.throws(() => run('answerRequest()'), { name: 'TypeError', message: 'answerRequest is not a function' })
  assert.deepEqual(sky.sent, [])
  assert.deepEqual(control.sent, [])
})

test('legacy B4/T11 | B answering removes A from the request queue', () => {
  const { page, run } = createPage()
  const queue = () => Array.from(run('requestQueu'), request => request.userid)
  for (const peer of ['A', 'B']) {
    page.getData(peer, 'request=' + JSON.stringify({ description: peer, selectobjs: [] }))
  }
  assert.deepEqual(queue(), ['A', 'B'])
  page.getData('B', 'someoneanswered=cancelrequest')
  assert.deepEqual(queue(), ['B'])
})

test('legacy A4/T08 | changing a camera after Ready references an old connection map', () => {
  const { page, run } = createPage()
  run('isReady = true')
  page.makeLocalStream = () => {}
  assert.throws(() => page.localCameraSelectEvent.call({ id: 'camera' }), {
    name: 'ReferenceError', message: 'remotePeerIDMediaConMap is not defined',
  })
})

test('legacy A4/T13 | switching an individual stream off references videoObj', () => {
  const { page } = createPage()
  const checkbox = { id: 'stream', checked: false, getAttribute: () => 'v' }
  assert.throws(() => page.streamingLocalCheckBoxChanged.call(checkbox), {
    name: 'ReferenceError', message: 'videoObj is not defined',
  })
})
