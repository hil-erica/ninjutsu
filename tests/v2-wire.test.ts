import { test } from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {decode, encode} from '../src/protocol/v2/wire'

test('v2 shared examples, UTF-8 bounds and duplicate keys', () => {
  const examples = JSON.parse(readFileSync('docs/protocol/v2/examples.json','utf8'))
  for (const p of [...examples.trace,...examples.mediaTrace,...examples.catalog,...examples.catalogTrace]) {
    assert.deepEqual(decode(encode(p)),p)
  }
  for (const {packet} of examples.invalid) assert.equal(decode(JSON.stringify(packet)),undefined)
  const packet = JSON.stringify(examples.trace[0])
  assert.equal(decode(packet.replace('{"v"', '{"\\u0076":2,"v"')),undefined)
  assert.equal(decode(' '.repeat(32769)+packet),undefined)
  assert.equal(decode(new Uint8Array([0xff])),undefined)
})
