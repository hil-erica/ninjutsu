import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SkyWayAuthToken } from '@skyway-sdk/token'
import { legacyTokens } from '../src/adapters/auth/legacy'

test('T03/T06 | launcher credentials issue distinct v3 tokens on demand', async () => {
  const appId = '00000000-0000-4000-8000-000000000001'
  const provider = legacyTokens(appId, 'test-only')
  const identity = { user: 'operator', room: 'demo' }
  const one = SkyWayAuthToken.Decode(await provider(identity))
  const two = SkyWayAuthToken.Decode(await provider(identity))
  assert.equal(one.version, 3)
  assert.equal(one.exp - one.iat, 86400)
  assert.notEqual(one.jti, two.jti)
  assert.ok('appId' in one.scope && one.scope.appId === appId)
  assert.throws(() => legacyTokens(appId, ' '))
})
