import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Room } from '@skyway-sdk/room'
import { type Link, WebRTCStats } from '../src/adapters/webrtc/stats'
import { roomMetrics } from '../src/adapters/skyway/metrics'

function connection(local = 'host', remote = 'srflx') {
  const rows = new Map<string, Record<string, unknown>>()
  function put(id: string, type: string, values: Record<string, unknown>) {
    rows.set(id, { id, type, ...values })
  }
  put('t', 'transport', { selectedCandidatePairId: 'pair' })
  put('pair', 'candidate-pair', { localCandidateId: 'l', remoteCandidateId: 'r', currentRoundTripTime: 0.023 })
  put('l', 'local-candidate', { candidateType: local })
  put('r', 'remote-candidate', { candidateType: remote })
  let reads = 0
  const pc = {
    async getStats() { reads++; return new Map(rows) },
    getTransceivers: () => [{ mid: '5', receiver: { track: { id: 'b' } } }],
  } as unknown as RTCPeerConnection
  return { pc, put, rows, reads: () => reads }
}

test('one read per connection, separate RTP and data totals, RTCP feedback and per-camera FPS', async () => {
  const { pc, put, reads } = connection()
  const base = { pc, peerId: 'robot', mode: 'p2p' } as const
  const links: Link[] = [
    { ...base, direction: 'send', source: { kind: 'camera', track: 1 }, trackId: 'a' },
    { ...base, direction: 'send', source: { kind: 'data' } },
    { ...base, direction: 'receive', source: { kind: 'camera', track: 4 }, trackId: 'b' },
    { ...base, direction: 'receive', source: { kind: 'share_display' }, trackId: 'screen' },
    { ...base, direction: 'receive', source: { kind: 'data' } },
  ]
  put('src', 'media-source', { trackIdentifier: 'a' })
  put('rtcp', 'remote-inbound-rtp', { localId: 'out', packetsLost: 3 })
  put('unrelated', 'inbound-rtp', { kind: 'video', trackIdentifier: 'old', bytesReceived: 9000 })
  function update(timestamp: number, n: number) {
    put('out', 'outbound-rtp', { timestamp, kind: 'video', mediaSourceId: 'src', bytesSent: 10 * n,
      framesEncoded: 12 * n, packetsSent: 100, transportId: 't' })
    put('in', 'inbound-rtp', { timestamp, kind: 'video', mid: '5', bytesReceived: 16 * n,
      packetsLost: 2, packetsReceived: 38, framesPerSecond: 20 })
    put('share', 'inbound-rtp', { timestamp, kind: 'video', trackIdentifier: 'screen',
      bytesReceived: 4 * n, framesDecoded: 7 * n, packetsLost: 0, packetsReceived: 60 })
    put('dc', 'data-channel', { timestamp, bytesSent: n, bytesReceived: 2 * n })
  }
  const stats = new WebRTCStats()
  update(500, 1)
  const first = await stats.sample(links)
  assert.equal(first[0]?.bitsPerSecond, undefined)
  update(1500, 2)
  const [send, receive] = await stats.sample(links)
  assert.equal(reads(), 2)
  assert.equal(send?.path, 'direct')
  assert.equal(send?.rttMs, 23)
  assert.equal(send?.bytes, 22)
  assert.equal(send?.bitsPerSecond, 88)
  assert.equal(send?.lossPercent, 3)
  assert.equal(send?.videos[0]?.fps, 12)
  assert.equal(receive?.bytes, 44)
  assert.equal(receive?.bitsPerSecond, 176)
  assert.equal(receive?.lossPercent, 2)
  assert.deepEqual(receive?.videos.map(v => v.fps), [20, 7])
  update(2500, 1)
  assert.equal((await stats.sample(links))[0]?.bitsPerSecond, undefined)
  update(8500, 2)
  assert.equal((await stats.sample(links))[1]?.videos[1]?.fps, undefined)
})

test('relay on either end, unresolved candidates and unavailable reports', async () => {
  const stats = new WebRTCStats()
  const link: Link = { direction: 'receive', peerId: 'b', mode: 'p2p', source: { kind: 'camera', track: 0 } }
  const read = async (pc?: RTCPeerConnection) => (await stats.sample([{ ...link, pc }]))[0]!
  assert.equal((await read(connection('relay').pc)).path, 'relay')
  assert.equal((await read(connection('host', 'relay').pc)).path, 'relay')
  const { rows, pc } = connection()
  rows.delete('r')
  assert.equal((await read(pc)).path, 'unknown')
  rows.delete('t')
  assert.equal((await read(pc)).rttMs, undefined)
  pc.getStats = async () => { throw new Error('closed') }
  const unavailable = await read(pc)
  assert.deepEqual(unavailable, await read())
  assert.equal(unavailable.path, 'unknown')
  assert.equal(unavailable.lossPercent, undefined)
  assert.equal(unavailable.videos[0]?.fps, undefined)
})

test('SFU upload counted once and shared downlink attributed by publisher track', async () => {
  const { pc, put, reads } = connection()
  const pub = (id: string) => ({ publisher: { id }, type: 'sfu', contentType: 'video',
    stream: { track: { id } }, getRTCPeerConnection: () => pc })
  const upload = pub('self')
  const subscriptions = ['a', 'b'].flatMap(id => [
    { subscriber: { id }, publication: upload },
    { subscriber: { id: 'self' }, publication: pub(id), stream: { track: { id } }, getRTCPeerConnection: () => pc },
  ])
  const sample = roomMetrics({ subscriptions, publications: [upload] } as unknown as Room, 'self')
  put('up', 'outbound-rtp', { kind: 'video', trackIdentifier: 'self', bytesSent: 75 })
  put('down1', 'inbound-rtp', { kind: 'video', trackIdentifier: 'a', bytesReceived: 50 })
  put('down2', 'inbound-rtp', { kind: 'video', trackIdentifier: 'b', bytesReceived: 25 })
  const rows = await sample()
  assert.equal(reads(), 1)
  assert.deepEqual(rows.map(row => [row.peerId, row.direction, row.bytes]),
    [['a', 'receive', 50], ['b', 'receive', 25], [undefined, 'send', 75]])
})
