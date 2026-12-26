import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPage } from './harness.mjs'

function setupReady() {
  const env = createPage('operator', { joined: false })
  const { elements, page, sky } = env
  for (const list of [elements.mic_list, elements.speaker_list]) {
    list.selectedIndex = 0
    list.options = [{ value: 'default', label: 'fake' }]
  }
  elements.echocancelselector.value = 'none'
  elements.appId.value = 'test'
  elements.apiKey.value = 'test'
  elements.myroomid.value = sky.room.name
  elements.webrtc_topology.value = 'sfu'
  elements.mutecheckbox.checked = true

  page.AudioContext = class {
    createDelay() { return { delayTime: {}, connect() {} } }
    createGain() { return { gain: {}, connect() {} } }
    createMediaStreamSource() { return { connect() {} } }
    createMediaStreamDestination() { return { stream: {} } }
  }
  page.navigator.mediaDevices.getUserMedia = async constraints => {
    sky.microphones.push(['local', constraints.audio.deviceId?.exact])
    return { getAudioTracks: () => [] }
  }
  page.createToken = () => 'mock'
  for (const method of ['closeSetupModal', 'fadeInBodyImg', 'initializeCommunication', 'initializeInformation',
    'initializeOption', 'initializeShareScreen', 'initializeSetting', 'updateLoginInfo']) {
    page[method] = () => {}
  }
  return env
}

test('legacy B3/T08 | first Ready requests both microphone sources twice', async () => {
  const { page, sky } = setupReady()
  await page.gotoStandby()
  // The default device has no exact deviceId constraint. Check counts, not scheduling.
  const calls = sky.microphones.map(([source]) => source)
  assert.deepEqual(calls.sort(), ['local', 'local', 'skyway', 'skyway'])
})

test('legacy B3/T08 | selecting no microphone requests a device named none', async () => {
  const { page, elements, sky } = setupReady()
  elements.mic_list.options[0].value = 'none'
  await page.getSelectedMicStream()
  assert.deepEqual(sky.microphones, [['local', 'none'], ['skyway', 'none']])
})

test('legacy B1/T03 | context creation error leaves Ready disabled', async () => {
  const { page, elements, sky } = setupReady()
  sky.sdk.SkyWayContext.Create = async () => { throw new Error('simulated context failure') }
  await assert.rejects(page.gotoStandby(), /simulated context failure/)
  assert.equal(elements.step_button.disabled, true)
  assert.deepEqual(sky.published, [])
})

test('legacy B2/T06 | fatal error rejoins without republishing mic or data', async () => {
  const { page, sky } = setupReady()
  await page.gotoStandby()
  assert.deepEqual(sky.published, [{ kind: 'mic', type: 'sfu' }, { kind: 'data', type: 'p2p' }])
  assert.equal(sky.context.onFatalError.size, 1)
  sky.published.length = 0
  await sky.context.onFatalError.emit()
  assert.deepEqual(sky.room.joins, ['operator', 'operator'])
  assert.deepEqual(sky.published, [])
})

test('legacy A4/T13 | streaming after recording sends ten pre-start chunks', () => {
  const { page, elements, sockets } = createPage()
  page.MediaRecorder = class { start() {} }
  const video = {
    id: 'v', srcObject: {},
    getAttribute: key => ({ id: 'v', trackid: '0', videoid: 'dev1' })[key] ?? null,
  }
  page.document.getElementsByName = name => name === 'local_camera_video' ? [video] : []
  elements.mediastream_socket_url.value = 'wss://media.invalid'
  page.mediastream_socket_url = elements.mediastream_socket_url
  elements.local_mediastream_socket_port.value = '8100'
  elements.local_camera_streaming_checkBox_dev1 = { checked: true }

  page.startstoprecord()
  // Numbered chunks isolate queue behavior. This test does not parse or decode WebM.
  page.mapVideoId2WebmHeaderCunks.set('v', {})
  const emit = data => page.mapVideoId2Recorder.get('v').ondataavailable({ data })
  const old = Array.from({ length: 10 }, (_, i) => i)
  old.forEach(emit)
  assert.deepEqual([...page.mapVideoId2Chunks.get('v')], old)
  assert.deepEqual([...page.mapVideoId2streamingdataqueue.get('v')], old)
  assert.equal(sockets.length, 0)

  page.mediaStreamingStartStop()
  assert.equal(sockets.length, 1)
  const [media] = sockets
  assert.equal(media.url, 'wss://media.invalid:8100/')
  media.open()
  emit(10)
  assert.deepEqual(media.sent, [...old, 10])
  assert.deepEqual([...page.mapVideoId2Chunks.get('v')], [...old, 10])
})
