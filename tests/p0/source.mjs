import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Script } from 'node:vm'

const base = new URL('../fixtures/ninjutsu2/', import.meta.url)
export const inventory = JSON.parse(readFileSync(new URL('inventory.json', base), 'utf8'))
export const source = inventory.repository + '@' + inventory.revision + '/' + inventory.directory

// Check the original Git blob, including line endings, before executing any script.
const files = new Map()
for (const path of inventory.fixtures) {
  assert.match(path, /^(?:js\/|docs\/)?[\w.-]+\.(?:js|html|json)$/)
  const entry = inventory.entries.find(e => e.path === path)
  assert.ok(entry, path)
  const bytes = readFileSync(new URL(path + '.txt', base))
  assert.equal(bytes.length, entry.bytes, path)
  const hash = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes)
  assert.equal(hash.digest('hex'), entry.blob, path)
  files.set(path, bytes.toString('utf8'))
}

export const html = files.get('kagebunshin.html').replace(/<!--[\s\S]*?-->/g, '')
const scriptPaths = [...html.matchAll(/<script\s+src="\.\/(js\/[^"]+)"/g)].map(match => match[1])
assert.equal(scriptPaths.length, 17)
assert.deepEqual(scriptPaths, inventory.fixtures.filter(name => name.endsWith('.js')))
export const scripts = scriptPaths.map(filename => new Script(files.get(filename), { filename }))
export const elementIds = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])

export function getButtons(filename) {
  const json = files.get('docs/' + filename)
  assert.ok(json, 'Unknown button definition: ' + filename)
  return JSON.parse(json).buttons
}
