import { createContext, runInContext } from 'node:vm'
import { elementIds, scripts } from './source.mjs'
import { createClock } from './clock.mjs'
import { createSkyWay, createSockets } from './mocks.mjs'

const noop = () => {}
class SilentMedia { play() {} }

function makeElement(id) {
  return {
    id, value: '', style: {}, options: [{}, {}, {}], children: [],
    appendChild: noop, click: noop, addEventListener: noop, setAttribute: noop, getContext: noop,
  }
}

export function syntheticId(seq) {
  return '00000000-0000-4000-8000-' + String(seq).padStart(12, '0')
}

// Load the trusted, pinned classic scripts in page order. Never load CDN code.
export function createPage(name = 'operator', { joined = true } = {}) {
  const clock = createClock()
  const sky = createSkyWay(name, clock)
  const { sockets, WebSocket } = createSockets()
  const elements = Object.fromEntries(elementIds.map(id => [id, makeElement(id)]))
  elements.myuserid.value = name
  const storage = new Map()
  const diagnostics = []
  const connections = []
  const removed = []
  let serial = 0
  const page = createContext({
    ...clock.globals,
    window: null, pageXOffset: 0, pageYOffset: 0, addEventListener: noop,
    document: {
      location: { search: '' },
      getElementById: id => elements[id] ?? null,
      getElementsByName: () => [],
      getElementsByClassName: () => [],
      createElement: () => makeElement(''),
    },
    myuserid: elements.myuserid,
    navigator: { mediaDevices: {} },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    console: {
      log: noop,
      warn: (...args) => diagnostics.push(args.join(' ')),
      error: (...args) => diagnostics.push(args.join(' ')),
    },
    alert: message => diagnostics.push(message),
    Audio: SilentMedia, Image: SilentMedia, Howl: SilentMedia,
    WebSocket, skyway_room: sky.sdk, crypto: { randomUUID: () => syntheticId(++serial) },
  })
  page.window = page
  for (const script of scripts) script.runInContext(page)
  const run = code => runInContext(code, page)

  // control.js overrides sleep with a busy wait, which would never end on a frozen clock.
  page.sleep = clock.advance
  page.addInformation = noop
  const chat = {
    '#tochatselect': { options: [{ value: 'all' }, { value: 'robot' }], selectedIndex: 0 },
    '#chatresult': makeElement('chatresult'),
  }
  page.userFrame = { $: selector => chat[selector] }
  page.openChatView = noop
  page.setGestureIconOnRunning = noop
  page.connectClick = (...args) => connections.push(args)
  page.removeRemoteVideo = user => removed.push(user)
  page.requestBehavor = () => run('currentRequest = requestQueu[0]')
  if (joined) {
    page.testSession = { name, room: sky.room, me: sky.me, stream: sky.dataStream }
    run('gRoom = testSession.room; gMe = testSession.me; gMyName = testSession.name; gMyDataStream = testSession.stream')
    delete page.testSession
  }
  function openControl() {
    page.websocketConnect('wss://control.invalid')
    page.wSocket.open()
    return page.wSocket
  }
  return { page, run, elements, clock, sky, sockets, openControl, diagnostics, connections, removed }
}
