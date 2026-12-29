import type { Traffic } from './metrics'
import type { Identity } from '../protocol/v1/envelope'
import type { Source } from '../protocol/v1/metadata'

export interface Peer { id: string; name: string }
export interface Publication { id: string; publisher: string; source: Source }

export interface Subscription {
  id: string
  track?: MediaStreamTrack
  listen?: (receive: (raw: unknown) => void) => () => void
  unsubscribe: () => Promise<void>
}

export type RoomEvent =
  | { kind: 'members' | 'publications' | 'interrupted' | 'resumed' | 'fatal' | 'renew' | 'closed' }
  | { kind: 'incoming'; memberId: string; dataId?: string }
  | { kind: 'left'; memberId: string }
  | { kind: 'ended'; subscriptionId: string }

export interface Connection {
  selfId: string
  metrics?: () => Promise<Traffic[]>
  peers(): Peer[]
  publications(): Publication[]
  hangup?(memberId: string): void
  incomingData?(memberId: string): string[]
  subscribe(publication: Publication): Promise<Subscription>
  observe(callback: (event: RoomEvent) => void): () => void
  publish(): Promise<void>
  write(line: string): void
  renew(token: string): Promise<void>
  leave(): Promise<void>
}

export interface RoomAdapter {
  cancel?(): void
  join(identity: Identity, token: string): Promise<Connection>
}
export type TokenProvider = (identity: Identity) => Promise<string>
