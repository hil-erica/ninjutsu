import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captureSources, RecordingBatch, type Capture, type Feed } from '../src/media/capture'
import { MediaSockets, maxPendingBytes } from '../src/adapters/bridge/media-socket'

const fake = (id: string) => ({ id, readyState: 'live' }) as MediaStreamTrack
const camera = (key: string, remote = false): Capture => ({
  key, remote, video: true, file: key + '_0.webm', tracks: [fake(key)],
})

function lab(prepare: (source: Capture, signal: AbortSignal) => Promise<void> = async () => {}) {
  const sockets: Array<ReturnType<typeof newSocket>> = []
  const recorders: Array<ReturnType<typeof newRecorder>> = []
  const messages: string[] = []
  const warn = (message?: string) => { if (message) messages.push(message) }
  function newSocket(url: string) {
    return {
      url, readyState: 1, bufferedAmount: 0, sent: [] as Blob[], closed: false,
      onopen() {}, onclose() {}, send(data: Blob) { this.sent.push(data) }, close() { this.closed = true },
    }
  }
  function newRecorder() {
    return {
      state: 'inactive', mimeType: 'video/webm', interval: 0,
      start(ms: number) { this.interval = ms; this.state = 'recording' },
      stop() { this.state = 'inactive' }, onstop() {},
      ondataavailable(_event: { data: Blob }) {},
      emit(value: string) { this.ondataavailable?.({ data: new Blob([value]) }) },
    }
  }
  function create() {
    const instance = newRecorder()
    recorders.push(instance)
    return instance as unknown as MediaRecorder
  }
  const settings = { live: true, streaming: true, streamVp9: false, mediaUrl: 'wss://127.0.0.1', localPort: 8100, remotePort: 8200 }
  const streams = new MediaSockets(settings, warn, url => {
    const socket = newSocket(url)
    sockets.push(socket)
    return socket as unknown as WebSocket
  }, create, prepare)
  const batch = new RecordingBatch(warn, create)
  return { streams, batch, messages, recorders, sockets, settings }
}

test('T12 | per-member audio, audio-only, muted camera and shared audio isolation', () => {
  const a = { memberId: 'a', name: 'A', generation: 1 }
  const b = { memberId: 'b', name: 'B', generation: 2 }
  const feeds: Feed[] = [
    { key: 'mic', track: fake('raw'), source: { kind: 'audio' } },
    { key: 'cam', track: fake('cam'), source: { kind: 'camera', track: 0 }, previewIndex: 2 },
    { key: 'off', enabled: false, track: fake('off'), source: { kind: 'camera', track: 0 } },
    { key: 'a1', track: fake('a1'), sender: a, source: { kind: 'share_audio' } },
    { key: 'a2', track: fake('a2'), sender: a, source: { kind: 'camera', track: 1 } },
    { key: 'b1', track: fake('b1'), sender: b, source: { kind: 'audio' } },
    { key: 'a3', track: fake('a3'), sender: a, source: { kind: 'audio' } },
  ]
  const sources = captureSources(feeds, 'me', () => fake('processed'))
  assert.deepEqual(sources.map(s => [s.file, ...s.tracks.map(t => t.id)]), [
    ['me_2.webm', 'cam', 'processed'], ['A_1.webm', 'a2', 'a3'], ['B_audioonly_0.webm', 'b1'],
  ])
})

test('T12 | late join and changing audio finish distinct WebM segments, wait for all final events', async () => {
  const { batch, recorders } = lab()
  const local = camera('local')
  const remote = camera('remote', true)
  batch.sync([local])
  batch.sync([local, remote])
  batch.sync([local, { ...remote, tracks: [...remote.tracks, fake('mic')] }])
  assert.equal(recorders.length, 3)
  assert.equal(recorders[1]!.state, 'inactive')
  let done = false
  const finishing = batch.finish().then(files => { done = true; return files })
  recorders[1]!.emit('last')
  recorders[1]!.onstop()
  await Promise.resolve()
  assert.equal(done, false)
  for (const i of [2, 0]) { recorders[i]!.emit('segment' + i); recorders[i]!.onstop() }
  const files = await finishing
  assert.deepEqual(files.map(f => f.file), ['local_0.webm', 'remote_0.webm', 'remote_0_2.webm'])
  assert.deepEqual(await Promise.all(files.map(f => f.blob.text())), ['segment0', 'last', 'segment2'])
})

test('T12/T13 | ten older chunks stay local, stopping recording does not stop streaming, late events ignored', async () => {
  const { batch, recorders, streams, sockets } = lab()
  const a = camera('a')
  batch.sync([a])
  const rec = recorders[0]!
  for (let i = 0; i < 10; i++) rec.emit(String(i))
  streams.start(a)
  assert.equal(recorders.length, 1)
  const socket = sockets[0]!
  await socket.onopen()
  const output = recorders[1]!
  assert.equal(output.interval, 10)
  output.emit('10')
  const done = batch.finish()
  rec.emit('end')
  rec.onstop()
  assert.equal(await (await done)[0]!.blob.text(), '0123456789end')
  output.emit('11')
  const late = output.ondataavailable
  streams.stop('a')
  streams.start(a)
  late({ data: new Blob(['12']) })
  assert.deepEqual(await Promise.all(socket.sent.map(s => s.text())), ['10', '11'])
  assert.ok(socket.closed)
  assert.equal(streams.status('a')?.port, 8100)
  streams.dispose()
})

test('T13 | OFF during frame warmup aborts preparation and cannot create a recorder', async () => {
  const ready = Promise.withResolvers<void>()
  let canceled = false
  const { streams, recorders, sockets } = lab(async (_source, signal) => {
    signal.addEventListener('abort', () => { canceled = true })
    await ready.promise
  })
  streams.start(camera('a'))
  const started = sockets[0]!.onopen()
  streams.stop('a')
  ready.resolve()
  await started
  assert.ok(canceled)
  assert.equal(recorders.length, 0)
  assert.ok(sockets[0]!.closed)
})

test('T13 | per-camera ports, backlog stop, pending open after OFF, no automatic retry', async () => {
  const { streams, recorders, sockets, messages, settings } = lab()
  const a = camera('a')
  const b = camera('b')
  const c = camera('c', true)
  settings.live = false
  streams.start(a)
  assert.equal(sockets.length, 0)
  settings.live = true
  for (const item of [a, b, c, a]) streams.start(item)
  assert.deepEqual(sockets.map(s => s.url), ['wss://127.0.0.1:8100/', 'wss://127.0.0.1:8101/', 'wss://127.0.0.1:8200/'])
  const late = sockets[2]!.onopen
  streams.stop('c')
  late()
  assert.equal(recorders.length, 0)
  await sockets[0]!.onopen()
  await sockets[1]!.onopen()
  sockets[0]!.bufferedAmount = maxPendingBytes
  recorders[0]!.emit('over')
  recorders[1]!.emit('ok')
  streams.sync([a, b, c])
  assert.equal(sockets[0]!.sent.length, 0)
  assert.equal(sockets[1]!.sent.length, 1)
  assert.equal(sockets.length, 3)
  assert.ok(!streams.status('a') && streams.status('b')?.sending)
  assert.equal(messages.length, 1)
  streams.sync([])
  assert.ok(sockets.every(s => s.closed))
})
