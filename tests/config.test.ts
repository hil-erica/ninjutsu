import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readLaunch } from '../src/config/launch'
import { readPreferences, savePreferences, storageKey } from '../src/config/preferences'
import { restoreCameras } from '../src/config/devices'

function store(entries: Record<string, string>): Storage {
  const data = new Map(Object.entries(entries))
  return {
    get length() { return data.size },
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => { data.delete(key) },
    clear: () => data.clear(),
  }
}
const defaults = readPreferences()

test('T01 | launch defaults', () => {
  const { setup } = readLaunch('', defaults)
  assert.deepEqual([setup.topology, setup.resolution, setup.micOn, setup.teleop, setup.answer],
    ['p2p', '1080', true, false, true])
  assert.equal(setup.controlUrl, 'wss://127.0.0.1:8000')
  assert.equal(setup.mediaUrl, 'wss://127.0.0.1')
  assert.ok(!setup.autoConnect && !setup.streaming)
})

test('T01 | preserve literal plus, encoded delimiters, Japanese, legacy aliases and contacts', () => {
  const { setup, cleanSearch, invalid } = readLaunch(
    '?myuserid=東京+1%26%23&remoteuserid=A,B;;C&remoteuserid=D&myroomid=部屋=1&appid=A&skywaykey=a%2Bb%3D%3D' +
    '&&micdelay=0.35&speechhistoryurl=https%3A%2F%2Fexample.invalid%2F%3Fid%3Da%3Db&answerrequest=false&rosframeid=x&vcodec=H264', defaults)
  assert.equal(setup.user, '東京+1&#')
  assert.equal(setup.room, '部屋=1')
  assert.deepEqual(setup.contacts, ['A,B', 'C', 'D'])
  assert.equal(setup.apiKey, 'a+b==')
  assert.equal(setup.externalUrl, 'https://example.invalid/?id=a=b')
  assert.equal(setup.delay, 0.35)
  assert.equal(setup.answer, false)
  assert.doesNotMatch(cleanSearch!, /appid|skywaykey/)
  assert.deepEqual(invalid, [])
})

test('T01 | robot fragment is isolated, clears the address and only selects the Setup mode', () => {
  const result = readLaunch('?websocketurl=wss://other.invalid&autowebsockconnect=true&myroomid=wrong', defaults,
    '#robot?myuserid=robot&myroomid=test%20room&remoteuserid=A%3BB&appid=app&apikey=one%2B%26%23%3D')
  const { setup, cleanSearch, cleanHash } = result
  assert.equal(setup.live, true)
  assert.deepEqual([setup.user, setup.room, setup.contacts], ['robot', 'test room', ['A', 'B']])
  assert.equal(setup.apiKey, 'one+&#=')
  assert.equal(setup.controlUrl, 'wss://127.0.0.1:8000')
  assert.ok(!setup.autoConnect && !setup.streaming && !setup.useDevices)
  assert.equal(cleanSearch, '')
  assert.equal(cleanHash, '')
  assert.equal(readLaunch('', defaults, '#other').setup.live, true)
  assert.equal(readLaunch('?mode=local', defaults).setup.live, false)
  assert.equal(readLaunch('?appid=abc', defaults, '#other').cleanHash, '#other')
})

test('T01 | invalid entries do not break unrelated settings or retarget auto-connect', () => {
  const { setup, invalid } = readLaunch('?myuserid=%GG&capturesize=900&micdelay=1.5&websocketurl=bad' +
    '&autowebsockconnect=true&streamingwebsocketurl=file:/test&streaming2local=TRUE&externalwebsiteurl=javascript:alert(1)&teleopemode=True',
    { ...defaults, resolution: '360' })
  assert.equal(invalid.length, 6)
  assert.equal(setup.resolution, '360')
  assert.equal(setup.delay, 0)
  assert.equal(setup.teleop, true)
  assert.ok(!setup.autoConnect && !setup.streaming)
})

test('T01 | saved preferences, URL, edits and namespaced writes', () => {
  const legacy = store({
    webrtc_topology: 'sfu', CameraResolution: '360', useMic: 'mic 2', useSpeaker: 'speaker 3',
    useCameraList: JSON.stringify([{ label: 'cam', index: 0, videoid: 'c' }]),
  })
  const saved = readPreferences(legacy)
  assert.deepEqual(saved, { topology: 'sfu', allowTurn: true, resolution: '360', mic: 'mic 2', speaker: 'speaker 3',
    cameras: [{ label: 'cam', videoid: 'c' }] })
  const { setup } = readLaunch('?capturesize=720&apikey=secret&myuserid=operator', saved)
  assert.equal(setup.resolution, '720')
  setup.resolution = '1080'
  setup.cameras = []
  setup.allowTurn = false
  assert.ok(savePreferences(legacy, setup))
  assert.doesNotMatch(legacy.getItem(storageKey)!, /apiKey|secret|operator/)
  assert.equal(legacy.getItem('CameraResolution'), '360')
  assert.deepEqual(readPreferences(legacy), { ...saved, allowTurn: false, resolution: '1080', cameras: [] })
})

test('T01 | damaged preferences fall back to camera_N, storage errors are recoverable', () => {
  const saved = readPreferences(store({ [storageKey]: '{', useCameraList: '{', camera_2: 'null',
    camera_1: '{"name":"local_camera_view_abc_2"}', camera_0: '{"name":"local_camera_view_abc_1"}' }))
  assert.deepEqual(saved.cameras?.map(c => c.videoid), ['abc_1', 'abc_2'])
  const blocked = new Proxy(store({}), { get() { throw new Error('denied') } })
  assert.deepEqual(readPreferences(blocked), defaults)
  assert.equal(savePreferences(blocked, defaults), false)
})

test('T01 | camera order and duplicate labels', () => {
  const cameras = ['a', 'b', 'c'].map(videoid => ({ videoid, label: 'Camera' }))
  const selected = restoreCameras(cameras, [{ label: 'Camera', videoid: 'c' }])
  assert.deepEqual(selected.map(c => [c.videoid, c.checked]), [['c', true], ['a', false], ['b', false]])
  assert.deepEqual(selected.map(c => c.previewIndex), [2, 0, 1])
})
