import type { TokenProvider } from '../../session/room'

// Compatibility for the existing launcher. Obtain a new token for each join or renewal.
export function legacyTokens(appId: string, secret: string, allowTurn = true): TokenProvider {
  if (!appId.trim() || !secret.trim()) throw new Error('Missing SkyWay credentials')
  return async () => {
    const { SkyWayAuthToken, uuidV4, nowInSec } = await import('@skyway-sdk/token')
    const iat = nowInSec()
    const token = new SkyWayAuthToken({
      jti: uuidV4(), iat, exp: iat + 24 * 60 * 60, version: 3,
      scope: {
        appId: appId.trim(),
        rooms: [{ name: '*', methods: ['create', 'close', 'updateMetadata'],
          member: { name: '*', methods: ['publish', 'subscribe', 'updateMetadata'] } }],
        turn: { enabled: allowTurn },
      },
    })
    return token.encode(secret.trim())
  }
}
