import type { Source } from '../protocol/v1/metadata'

export interface Traffic {
  // An SFU upload is shared by all recipients, even if none have subscribed.
  peerId?: string
  direction: 'send' | 'receive'
  mode: 'p2p' | 'sfu'
  path: 'direct' | 'relay' | 'unknown'
  rttMs?: number
  bytes?: number
  bitsPerSecond?: number
  lossPercent?: number
  videos: { source: Source; fps?: number }[]
}
