import type { Topology } from '../../config/preferences'
import { jsonObject } from './envelope'

export interface Member { id: string; metadata?: string; name?: string }
export type Source = { kind: 'data' | 'audio' | 'share_audio' | 'share_display' } | { kind: 'camera'; track: number }

export const joinOptions = (userName: string) => ({ metadata: JSON.stringify({ userName }) })

export function memberName(member: Member) {
  const user = jsonObject(member.metadata ?? '')?.userName
  return typeof user === 'string' && user ? user : member.name || member.id
}

export function publishOptions(source: Source, id: string, userName: string, topology: Topology) {
  const name = source.kind
  if (name === 'share_audio' || name === 'share_display') {
    return { metadata: JSON.stringify({ label: name, userId: id, userName }) }
  }
  if (name === 'data') {
    return { type: 'p2p' as const, metadata: JSON.stringify({ label: 'data', id, userName }) }
  }
  const track = source.kind === 'camera' ? source.track : 0
  if (!Number.isSafeInteger(track) || track < 0) throw new Error('Invalid camera index')
  const label = name === 'audio' ? 'local_audio' : 'localVideo_' + track
  return { type: topology, metadata: JSON.stringify({ label, track, id, userName }) }
}

export function classify(contentType: 'data' | 'audio' | 'video', metadata = ''): Source {
  const { label, track } = jsonObject(metadata) ?? {}
  if (contentType === 'data') return { kind: 'data' }
  if (contentType === 'audio') return { kind: label === 'share_audio' ? 'share_audio' : 'audio' }
  if (label === 'share_display') return { kind: 'share_display' }
  return { kind: 'camera', track: typeof track === 'number' && Number.isSafeInteger(track) && track >= 0 ? track : 0 }
}
