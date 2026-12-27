import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { readLaunch } from '../src/config/launch'
import { readPreferences } from '../src/config/preferences'
import { initialPublications, MediaSources, PublicationLimitError } from '../src/media/sources'

function track(kind: string) {
  return Object.assign(new EventTarget(), {
    kind, enabled: true, stopped: false, stop() { this.stopped = true },
  })
}

function configure(micId = 'default', limit?: number) {
  const { setup } = readLaunch('?capturesize=720', readPreferences())
  setup.micId = micId
  setup.cameras = ['A', 'B'].map(label => ({ label, videoid: label }))
  const tracks: Array<ReturnType<typeof track>> = []
  const requests: MediaStreamConstraints[] = []
  const published: string[] = []
  const released: string[] = []
  const devices = {
    async getUserMedia(c: MediaStreamConstraints = {}) {
      requests.push(c)
      const fake = track(c.audio ? 'audio' : 'video')
      tracks.push(fake)
      return { getAudioTracks: () => [fake], getVideoTracks: () => [fake] } as unknown as MediaStream
    },
  }
  const media = new MediaSources(setup, () => {}, () => {}, limit)
  const publisher = { async publish(input: { key: string }) {
    published.push(input.key)
    return async () => { released.push(input.key) }
  } }
  return { media, setup, devices, tracks, requests, publisher, published, released }
}

test('Live microphone swap retains publication, mute state and device on failure', async () => {
  const { media, setup, devices, tracks, requests } = configure('one', 4)
  const keys: string[] = []
  let fail = false
  const changed: MediaStreamTrack[] = []
  await media.open(devices)
  await media.attach({ async publish(input) {
    keys.push(input.key)
    return Object.assign(async () => {}, { replaceAudio(track: MediaStreamTrack) {
      if (fail) throw new Error('rejected')
      changed.push(track)
    } })
  } })
  await media.changeMicrophone(devices, 'two', 'system')
  assert.equal(changed[0], tracks[3])
  assert.ok(tracks[0]!.stopped)
  assert.equal(setup.micId, 'two')
  assert.equal((requests.at(-1)!.audio as { echoCancellationType: string }).echoCancellationType, 'system')
  assert.deepEqual(keys, ['mic', 'camera-0', 'camera-1'])
  tracks[0]!.dispatchEvent(new Event('ended'))
  fail = true
  await assert.rejects(media.changeMicrophone(devices, 'bad', false), /rejected/)
  assert.ok(tracks[4]!.stopped && !tracks[3]!.stopped)
  assert.equal(setup.micId, 'two')
  assert.equal(setup.echo, 'system')
  await media.enable('mic', false)
  fail = false
  await media.changeMicrophone(devices, 'three', true)
  assert.equal(changed.length, 2)
  assert.equal(tracks[5]!.enabled, false)
  assert.equal(media.publicationCount, 4)
  await media.enable('mic', true)
  assert.equal(media.publicationCount, 4)
  const pending = media.changeMicrophone(devices, 'late', false)
  await Promise.all([media.dispose(), assert.rejects(pending, /Stale/)])
  assert.ok(tracks.every(t => t.stopped))
})

test('T08 | control, selected cameras, microphone and test inputs count by publication', async () => {
  const { setup, media, requests, devices, publisher, published, tracks } = configure('default', 8)
  setup.cameras = Array.from({ length: 7 }, (_, i) => ({ label: String(i), videoid: String(i) }))
  assert.equal(initialPublications(setup), 1)
  assert.equal(initialPublications({ ...setup, testMedia: true }), 3)
  setup.useDevices = true
  assert.equal(initialPublications(setup), 9)
  await assert.rejects(media.open(devices), { count: 9, limit: 8 })
  assert.equal(requests.length, 0)
  assert.equal(initialPublications({ ...setup, micId: 'none' }), 8)
  setup.micOn = false
  assert.equal(initialPublications(setup), 9)
  setup.cameras.pop()
  await media.open(devices)
  await media.attach(publisher)
  assert.equal(published.length, 7)
  assert.equal(media.publicationCount, 8)
  assert.equal(tracks[0]!.enabled, false)
  await media.enable('mic', true)
  assert.equal(published.filter(key => key === 'mic').length, 1)
  assert.equal(tracks[0]!.enabled, true)
  assert.equal(media.publicationCount, 8)
  await media.dispose()
})

test('T14 | sharing preflights video and rolls back only the new capture when audio exceeds the budget', async () => {
  const { media, devices, publisher, published, tracks } = configure('default', 4)
  await media.open(devices)
  await media.attach(publisher)
  let prompts = 0
  const video = track('video'), audio = track('audio')
  const picker = { async getDisplayMedia() {
    prompts++
    return { getVideoTracks: () => [video], getAudioTracks: () => [audio],
      getTracks: () => [video, audio] } as unknown as MediaStream
  } }
  await assert.rejects(media.share(picker), PublicationLimitError)
  assert.equal(prompts, 0)
  await media.enable('camera-1', false)
  await assert.rejects(media.share(picker), { count: 5, limit: 4 })
  assert.equal(prompts, 1)
  assert.ok(video.stopped && audio.stopped)
  assert.ok(tracks.every(t => !t.stopped))
  assert.equal(media.publicationCount, 3)
  assert.deepEqual(published, ['mic', 'camera-0', 'camera-1'])
  await media.dispose()
})

test('T08 | one microphone, stable track numbers, mute and republish without recapture', async () => {
  const lab = configure()
  const { media, devices, publisher, published, requests, released } = lab
  await media.open(devices)
  await media.attach(publisher)
  assert.equal(requests.filter(c => c.audio).length, 1)
  assert.deepEqual((requests[1]!.video as MediaTrackConstraints).height, { min: 360, ideal: 720 })
  assert.deepEqual(published, ['mic', 'camera-0', 'camera-1'])
  await media.enable('mic', false)
  media.adjust(2, 0.2)
  assert.equal(lab.tracks[0]!.enabled, false)
  await media.enable('camera-0', false)
  assert.equal(lab.tracks[1]!.enabled, false)
  assert.deepEqual(released, ['camera-0'])
  assert.deepEqual(media.inputs.get('camera-1')!.source, { kind: 'camera', track: 1 })
  await media.enable('camera-0', true)
  await media.detach()
  await media.attach(publisher)
  assert.deepEqual(published.slice(-2), ['camera-0', 'camera-1'])
  assert.equal(requests.length, 3)
  await media.dispose()
  assert.ok(lab.tracks.every(t => t.stopped))
})

test('T08 | release all publications and stop every input even if one unpublish fails', async () => {
  const { media, devices, tracks } = configure()
  const closed: string[] = []
  await media.open(devices)
  await media.attach({ async publish(input) {
    return async () => {
      closed.push(input.key)
      if (input.key === 'mic') throw new Error('unpublish failed')
    }
  } })
  await media.dispose()
  assert.deepEqual(closed, ['mic', 'camera-0', 'camera-1'])
  assert.ok(tracks.every(track => track.stopped))
})

test('T08 | no microphone, no cameras, no acquisition', async () => {
  const { media, devices, requests, setup } = configure('none')
  setup.cameras = []
  await media.open(devices)
  assert.deepEqual(requests, [])
  await media.dispose()
})

test('T08 | device rejection releases the inputs already obtained', async () => {
  const { media, devices, tracks } = configure()
  await assert.rejects(media.open({ getUserMedia: async c => {
    if (c?.video) throw new Error('denied')
    return devices.getUserMedia(c)
  } }))
  assert.ok(tracks[0]!.stopped)
  assert.equal(media.inputs.size, 0)
})

test('T14 | display video and audio end together, regular calls survive', async () => {
  const { media, devices, publisher, published, released } = configure()
  const video = track('video')
  const audio = track('audio')
  await media.open(devices)
  await media.attach(publisher)
  await assert.rejects(media.share({ getDisplayMedia: async () => { throw new Error('cancel') } }))
  await media.share({ getDisplayMedia: async () => ({
    getVideoTracks: () => [video], getAudioTracks: () => [audio],
  }) as unknown as MediaStream })
  assert.deepEqual(published.slice(-2), ['display', 'display-audio'])
  video.dispatchEvent(new Event('ended'))
  await tick()
  assert.deepEqual(released, ['display', 'display-audio'])
  assert.ok(video.stopped && audio.stopped)
  assert.equal(media.inputs.size, 3)
  await media.dispose()
})
