import type { Traffic } from '../../session/metrics'
import type { Source } from '../../protocol/v1/metadata'

export interface Link extends Pick<Traffic, 'peerId' | 'mode' | 'direction'> {
  pc?: RTCPeerConnection
  source: Source
  trackId?: string
}

// Chrome can omit fields until a track starts or the first RTCP report arrives.
interface Stat extends RTCStats {
  transportId?: string
  kind?: string
  mid?: string
  trackIdentifier?: string
  mediaSourceId?: string
  remoteId?: string
  localId?: string
  bytesSent?: number
  bytesReceived?: number
  packetsSent?: number
  packetsReceived?: number
  packetsLost?: number
  framesPerSecond?: number
  framesEncoded?: number
  framesDecoded?: number
}

function route(report: RTCStatsReport, transportId?: string): Pick<Traffic, 'path' | 'rttMs'> {
  const transport = transportId ? report.get(transportId) :
    [...report.values()].find(row => row.type === 'transport' && row.selectedCandidatePairId)
  const pair = report.get(transport?.selectedCandidatePairId)
  if (!pair) return { path: 'unknown' }
  const types = [pair.localCandidateId, pair.remoteCandidateId].map(id => report.get(id)?.candidateType)
  const path = types.includes('relay') ? 'relay'
    : types.every(type => ['host', 'srflx', 'prflx'].includes(type)) ? 'direct' : 'unknown'
  return { path, rttMs: Number.isFinite(pair.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : undefined }
}

function rate(now: Stat, last: Stat | undefined, key: 'bytesSent' | 'bytesReceived' | 'framesEncoded' | 'framesDecoded') {
  if (!last || now[key] === undefined || last[key] === undefined) return
  const elapsed = now.timestamp - last.timestamp
  const delta = now[key] - last[key]
  if (elapsed > 0 && elapsed <= 5000 && delta >= 0) return delta * 1000 / elapsed
}

function empty(group: Link[]): Traffic {
  const { peerId, direction, mode } = group[0]!
  const videos = group.filter(({ source }) => source.kind === 'camera' || source.kind === 'share_display')
    .map(({ source }) => ({ source }))
  return { peerId, direction, mode, path: 'unknown', videos }
}

// A peer connection can carry many tracks. Read its report once, then attribute
// each RTP stream by track ID (or transceiver MID for browsers omitting IDs).
export class WebRTCStats {
  private previous = new WeakMap<RTCPeerConnection, RTCStatsReport>()

  async sample(links: Link[]): Promise<Traffic[]> {
    const groups = new Map<RTCPeerConnection | undefined, Link[]>()
    for (const link of links) {
      const group = groups.get(link.pc) ?? []
      group.push(link)
      groups.set(link.pc, group)
    }
    const rows = await Promise.all([...groups].map(async ([pc, group]) => {
      if (pc && pc.connectionState !== 'closed') {
        try {
          const report = await pc.getStats()
          const previous = this.previous.get(pc)
          this.previous.set(pc, report)
          return summarize(group, report, previous, pc.getTransceivers())
        } catch { /* A publication can be removed while polling. */ }
      }
      return split(group).map(empty)
    }))
    return rows.flat()
  }
}

function split(links: Link[]) {
  const groups = new Map<string, Link[]>()
  for (const link of links) {
    const key = JSON.stringify([link.peerId, link.direction, link.mode])
    const set = groups.get(key) ?? []
    set.push(link)
    groups.set(key, set)
  }
  return [...groups.values()]
}

function summarize(links: Link[], report: RTCStatsReport, previous: RTCStatsReport | undefined,
  transceivers: RTCRtpTransceiver[]) {
  const stats: Stat[] = [...report.values()]
  return split(links).map(group => {
    const row = empty(group)
    const send = row.direction === 'send'
    const bytesKey = send ? 'bytesSent' : 'bytesReceived'
    const frameKey = send ? 'framesEncoded' : 'framesDecoded'
    let packets = 0, lost = 0
    let transport: string | undefined
    const addBytes = (stat: Stat) => {
      if (stat[bytesKey] === undefined) return
      row.bytes = (row.bytes ?? 0) + stat[bytesKey]
      const perSecond = rate(stat, previous?.get(stat.id), bytesKey)
      if (perSecond !== undefined) row.bitsPerSecond = (row.bitsPerSecond ?? 0) + perSecond * 8
    }
    for (const stat of stats) {
      if (stat.type === 'data-channel' && group.some(link => link.source.kind === 'data')) addBytes(stat)
      if (stat.type !== (send ? 'outbound-rtp' : 'inbound-rtp')) continue
      const transceiver = transceivers.find(t => t.mid === stat.mid)
      const id = stat.trackIdentifier ?? report.get(stat.mediaSourceId ?? '')?.trackIdentifier ??
        (send ? transceiver?.sender.track?.id : transceiver?.receiver.track?.id)
      const candidates = links.filter(link => link.direction === row.direction &&
        (stat.kind === 'video' ? ['camera', 'share_display'] : ['audio', 'share_audio']).includes(link.source.kind))
      const owner = candidates.find(c => c.trackId && c.trackId === id) ??
        (candidates.length === 1 && (!id || !candidates[0]?.trackId) ? candidates[0] : undefined)
      if (!owner || !group.includes(owner)) continue
      transport ??= stat.transportId
      addBytes(stat)
      // Loss of outgoing media comes from the receiver's RTCP feedback.
      const reception: Stat | undefined = send
        ? report.get(stat.remoteId ?? '') ?? stats.find(s => s.type === 'remote-inbound-rtp' && s.localId === stat.id)
        : stat
      if (reception?.packetsLost !== undefined) {
        const n = Math.max(0, reception.packetsLost)
        const total = reception.packetsReceived === undefined ? stat.packetsSent : reception.packetsReceived + n
        if (total && total >= n) { packets += total; lost += n }
      }
      if (stat.kind === 'video') {
        const video = row.videos.find(v => v.source === owner.source)
        const fps = stat.framesPerSecond ?? rate(stat, previous?.get(stat.id), frameKey)
        // Simulcast encodings represent the same video, not additional cameras.
        if (video && fps !== undefined) video.fps = Math.max(video.fps ?? 0, fps)
      }
    }
    if (packets > 0) row.lossPercent = 100 * lost / packets
    return Object.assign(row, route(report, transport))
  })
}
