import { once } from 'node:events'
import { WebSocketServer } from 'ws'

// Only accept the verification page on this PC. No forwarding, persistence or network discovery.
export async function createReceiver(origin, path = '/control') {
  const address = new URL(origin)
  if (address.hostname !== '127.0.0.1' || address.protocol !== 'http:') throw new Error('Local HTTP origin required')
  const server = new WebSocketServer({
    host: '127.0.0.1', port: 0, path, maxPayload: 4 * 1024 * 1024,
    verifyClient: ({ origin }) => origin === address.origin,
  })
  await once(server, 'listening')
  return {
    url: 'ws://127.0.0.1:' + server.address().port + path,
    server,
    async close() {
      for (const client of server.clients) client.terminate()
      await new Promise(resolve => server.close(resolve))
    },
  }
}

// Do not print user-supplied strings, IDs, command parameters, credentials or media.
export function category(text) {
  const prefix = /^(tts|chat|optionalcommand|answerrequest|request|drawoncanvas|sound|bgm|someoneanswered)=/.exec(text)
  if (prefix) return prefix[1]
  if (text === 'cancelrequest' || text === 'communication=close') return text
  try {
    const data = JSON.parse(text)
    for (const key of ['clickevent', 'dblclickevent', 'dragevent', 'dragendevent', 'selectbehaivorevent', 'playgesture']) {
      if (Object.hasOwn(data, key)) return key
    }
  } catch { /* unknown extension */ }
  return 'other'
}
