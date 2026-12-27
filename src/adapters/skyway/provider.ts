import type { LiveProvider } from '../../session/transport'
import { legacyTokens } from '../auth/legacy'
import { createSkyWayAdapter } from './room'

export const skyway: LiveProvider = {
  id: 'skyway',
  label: 'SkyWay',
  auth: 'app-key',
  publicationLimit: 8,
  prepare({ topology, allowTurn, appId, apiKey }) {
    return {
      token: legacyTokens(appId, apiKey, allowTurn),
      room: media => createSkyWayAdapter(undefined, media, topology, allowTurn),
    }
  },
}
