import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Script } from 'node:vm'
import { getButtons, html, inventory, source } from './source.mjs'
import { replay } from './replay.mjs'
import { samples, scenario } from './samples.mjs'

const byId = new Map(samples.cases.map(sample => [sample.id, sample]))

test('P0 | source revision, inventory, entry page and all button definitions', () => {
  assert.equal(source, samples.source)
  assert.equal(samples.room, 'demo')
  assert.deepEqual(samples.omittedEnvelopeFields, ['id', 'ts'])
  assert.equal(samples.cases.length, 49)
  assert.equal(byId.size, 49)
  assert.equal(inventory.fixtures.length, 20)
  const paths = new Set(inventory.entries.map(entry => entry.path))
  assert.equal(paths.size, 98)
  assert.equal(Object.keys(inventory.pages).length, 8)
  for (const references of Object.values(inventory.pages)) {
    for (const path of references) {
      if (!path.startsWith('https://')) assert.ok(paths.has(path), path)
    }
  }
  for (const [, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    new Script(code, { filename: 'kagebunshin.html' })
  }
  const buttons = inventory.fixtures.filter(file => file.endsWith('.json')).flatMap(path => {
    const file = path.slice('docs/'.length)
    return getButtons(file).map(button => ({ file, buttonId: button.id }))
  })
  assert.equal(buttons.length, 9)
  assert.deepEqual(samples.cases.filter(s => s.action === 'optionalButton').map(s => s.input), buttons)
})

for (const sample of samples.cases) {
  test('v1 | ' + sample.id, async () => {
    const actual = await replay(scenario(sample))
    assert.deepEqual(actual, { skyway: sample.skyway, ws: sample.ws })
  })
}

test('T02 | changing the click input changes the coordinates and ratio', async () => {
  const sample = byId.get('click')
  const changed = scenario(sample)
  changed.input.x = 160
  const { skyway } = await replay(changed)
  assert.notDeepEqual(skyway, sample.skyway)
  assert.equal(skyway.length, 1)
  const click = JSON.parse(skyway[0].body).clickevent
  assert.equal(click.x, 160)
  assert.equal(click.xratio, 0.25)
  assert.equal(sample.input.x, 320)
})

test('T02 | changing only the recipient delivers the previously filtered chat', async () => {
  const changed = scenario(byId.get('data-other'))
  assert.deepEqual((await replay(changed)).ws, [])
  changed.input.to = changed.as
  assert.deepEqual(await replay(changed), { skyway: [], ws: [changed.input.body] })
})

for (const id of ['click', 'mode-manual', 'select-A', 'cancel']) {
  test('T02 | operator → robot → control WebSocket | ' + id, async () => {
    const sender = await replay(scenario(byId.get(id)))
    const receiver = byId.get('robot-' + id)
    assert.deepEqual(sender.skyway, receiver.input)
    const actual = await replay({ ...scenario(receiver), input: sender.skyway })
    assert.deepEqual(actual.ws, sender.skyway.map(packet => packet.body))
    assert.deepEqual(actual.skyway, receiver.skyway)
  })
}
