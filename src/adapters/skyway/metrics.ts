import type { Room, RoomPublication, RoomSubscription } from '@skyway-sdk/room'
import { classify } from '../../protocol/v1/metadata'
import { type Link, WebRTCStats } from '../webrtc/stats'

// The SDK owns each RTCPeerConnection. Only read getStats and track IDs.
export function roomMetrics(room: Room, self: string) {
  const reader = new WebRTCStats()
  return () => {
    const links: Link[] = []
    function add(publication: RoomPublication, peerId?: string, received?: RoomSubscription) {
      const stream = received ? received.stream : publication.stream
      let pc: RTCPeerConnection | undefined
      try {
        pc = received ? received.getRTCPeerConnection() : publication.getRTCPeerConnection(peerId ?? self)
      } catch { /* Still negotiating, or already detached. */ }
      links.push({
        pc, peerId, direction: received ? 'receive' : 'send',
        mode: publication.type === 'sfu' ? 'sfu' : 'p2p',
        source: classify(publication.contentType, publication.metadata),
        trackId: stream && 'track' in stream ? stream.track?.id : undefined,
      })
    }
    for (const sub of room.subscriptions) {
      const pub = sub.publication
      if (sub.subscriber.id === self) add(pub, pub.publisher.id, sub)
      else if (pub.publisher.id === self && pub.type === 'p2p') add(pub, sub.subscriber.id)
    }
    // SFU uploads terminate at the server. Counting them for every listener
    // would inflate usage and imply that we measured the downstream hop.
    for (const pub of room.publications) {
      if (pub.publisher.id === self && pub.type === 'sfu') add(pub)
    }
    return reader.sample(links)
  }
}
