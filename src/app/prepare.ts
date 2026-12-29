import { createLocalRoom } from '../adapters/local/room'
import { createPairRoom } from '../adapters/local/pair'
import type { Setup } from '../config/launch'
import type { LiveProvider, Transport } from '../session/transport'

export interface Prepared {
  settings: Omit<Setup, 'appId' | 'apiKey'>
  label: string
  transport: Transport
  publicationLimit?: number
}

// Select once per Ready. Only the configured live adapter can see launcher keys.
export function prepare(setup: Setup, provider: LiveProvider): Prepared {
  const { appId, apiKey, ...settings } = setup
  if (settings.live && settings.paired) throw new Error('Conflicting connection modes')
  if (settings.lan && (!settings.live || provider.id !== 'lan' || settings.controlProtocol !== 'v2' ||
      settings.mediaProtocol !== 'v2' || settings.invalidProtocol)) throw new Error('Invalid LAN config')
  if (settings.live) {
    const auth = provider.auth === 'app-key' ? { appId, apiKey } : { appId: '', apiKey: '' }
    const transport = provider.prepare({ topology: settings.topology, allowTurn: settings.allowTurn, ...auth })
    return { settings, label: provider.label, transport, publicationLimit: provider.publicationLimit }
  }
  if (settings.paired) {
    const [peer] = settings.contacts
    if (!peer || settings.contacts.length !== 1 || peer === settings.user) throw new Error('Expected one peer')
    return { settings, label: '2画面デバッグ', transport: { room: () => createPairRoom(peer) } }
  }
  return { settings, label: 'ローカル確認', transport: { room: createLocalRoom } }
}
