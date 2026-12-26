import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { readLaunch } from '../src/config/launch'
import { readPreferences } from '../src/config/preferences'
import { MediaSources } from '../src/media/sources'

function track(kind: string) {
  return Object.assign(new EventTarget(), {
    kind, enabled: true, stopped: false, stop() { this.stopped = true },
  })
}

function configure(micId = 'default') {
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
  const media = new MediaSources(setup, () => {}, () => {})
  const publisher = { async publish(input: { key: string }) {
    published.push(input.key)
    return async () => { released.push(input.key) }
  } }
  return { media, setup, devices, tracks, requests, publisher, published, released }
}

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
  assert.deepEqual(released, ['mic', 'camera-0'])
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
