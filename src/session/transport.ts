import type { Topology } from '../config/preferences'
import type { Publisher } from '../media/sources'
import type { RoomAdapter, TokenProvider } from './room'

// A transport publishes clones and returns one release callback per publication.
// Capture, device selection and recording remain owned by the application.
export interface MediaPort {
  attach(publisher: Publisher): Promise<void>
  detach(): Promise<void>
}

export interface Transport {
  room(media: MediaPort): RoomAdapter
  token?: TokenProvider
}

export interface LiveProvider {
  readonly id: string
  readonly label: string
  readonly auth: 'app-key' | 'none'
  readonly publicationLimit?: number
  prepare(options: { topology: Topology; allowTurn: boolean; appId: string; apiKey: string }): Transport
}
