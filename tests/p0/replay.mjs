import assert from 'node:assert/strict'
import { createPage, syntheticId } from './harness.mjs'
import { getButtons } from './source.mjs'
import { epoch } from './clock.mjs'

function attributes(values) {
  return {
    getAttribute: key => Object.hasOwn(values, key) ? String(values[key]) : null,
    hasAttribute: key => Object.hasOwn(values, key),
  }
}

function makeCanvas(input) {
  const context = {
    clearRect() {}, drawImage() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  }
  return {
    ...attributes({ trackid: input.trackid, peerid: input.remotepeerid }),
    id: 'canvas', offsetWidth: input.width, offsetHeight: input.height,
    getContext: () => context,
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  }
}

function gesture({ page, clock, sky }, action, input) {
  const canvas = makeCanvas(input)
  const mouse = { pageX: input.x, pageY: input.y, preventDefault() {} }
  page.currenthandgesture = input.hand ?? 'palmup'
  const click = () => {
    page.canvasMouseDown.call(canvas, mouse)
    page.canvasMouseUp.call(canvas, mouse)
  }

  click()
  if (action === 'click') {
    clock.advance(299)
    assert.equal(sky.sent.length, 0)
    clock.advance(1)
    return
  }
  click()
  if (action === 'doubleClick') {
    clock.advance(300) // no late single click
    return
  }

  // Establish the previous double click without relying on another test's state.
  assert.equal(sky.sent.length, 1)
  assert.ok(JSON.parse(JSON.parse(sky.sent[0].line).body).dblclickevent)
  page.canvasMouseDown.call(canvas, mouse)
  clock.advance(input.holdMs)
  const next = { ...mouse, pageX: input.to[0], pageY: input.to[1] }
  page.canvasMouseMove.call(canvas, next)
  page.canvasMouseUp.call(canvas, next)
}

async function receive({ page, sky }, packets) {
  const publications = new Map()
  for (const [index, packet] of packets.entries()) {
    if (!publications.has(packet.from)) {
      const pub = sky.addPeer(packet.from)
      await page.subscribeData(pub)
      publications.set(packet.from, pub)
    }
    await sky.deliver(publications.get(packet.from), { ...packet, id: 'in-' + index, ts: epoch + index })
  }
}

// Inputs alone drive the legacy code. Assertions on expected frames live in the tests.
export async function perform(env, action, input, control) {
  const { page, elements, sky } = env
  switch (action) {
    case 'click':
    case 'doubleClick':
    case 'dragFromPreviousDoubleClick':
      return gesture(env, action, input)
    case 'chooseBehavior':
      return page.clickBevhaiorDropDownButton.call({ buttonObj: attributes(input), canvasObj: makeCanvas(input) })
    case 'playGesture':
      return page.gestureSelected.call(attributes(input))
    case 'analogGesture': {
      assert.ok(['left', 'right'].includes(input.side))
      page.currenthandgesture = input.hand
      const key = input.side + 'HandAnalogGesture'
      page[key + 'Start'](...input.start)
      page[key + 'Move'](...input.move)
      return page[key + 'End']()
    }
    case 'teleopeModeSelected': return page.teleopeModeSelected(input)
    case 'faceSelected': return page.faceSelected(input)
    case 'sendEmotion': return page.sendEmotion(...input)
    case 'sendAttractiveness': return page.sendAttractiveness(input)
    case 'optionalButton': {
      const button = getButtons(input.file).find(b => b.id === input.buttonId)
      assert.ok(button, input.buttonId)
      return page.optionalButtonClicked.call(attributes({ jsondata: JSON.stringify(button) }))
    }
    case 'say':
      elements.saytext.value = input
      return page.clickSay()
    case 'sendChatMessage': {
      const select = page.userFrame.$('#tochatselect')
      select.selectedIndex = select.options.findIndex(option => option.value === input.to)
      assert.notEqual(select.selectedIndex, -1)
      return page.sendChatMessage(input.text)
    }
    case 'selectBehavior':
      page.currentRequest = { userid: input.from }
      return page.selectBehavior(attributes(input))
    case 'cancelRequest':
      page.currentRequest = { userid: input.from }
      return page.canncelSelectRequest()
    case 'closeRemote':
      sky.addPeer(input)
      return page.closeRemote(input)
    case 'wsReceive': return control.receive(input)
    case 'skywayReceive': return receive(env, [input])
    case 'skywaySequence': return receive(env, input)
    default: throw new Error('Unknown action: ' + action)
  }
}

export async function replay({ as, action, input }) {
  const env = createPage(as)
  const control = env.openControl()
  await perform(env, action, input, control)
  assert.deepEqual(env.diagnostics, [])
  assert.deepEqual(env.connections, action === 'skywayReceive' && input.body === 'communication=close'
    ? [[input.from, 'disconnect']] : [])
  assert.equal(env.sockets.length, 1)
  const setupMessages = action === 'dragFromPreviousDoubleClick' ? 1 : 0
  const skyway = env.sky.sent.map(({ line, time }, index) => {
    assert.equal(typeof line, 'string')
    const { id, ts, ...packet } = JSON.parse(line)
    assert.equal(id, syntheticId(index + 1))
    assert.equal(ts, time)
    assert.equal(typeof packet.body, 'string')
    return packet
  })
  return { skyway: skyway.slice(setupMessages), ws: control.sent }
}
