import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { category, createReceiver } from './receiver.mjs'

// Only serve files in the static build, never the tool, tests, source or dependencies.
const types = {
  '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.bat': 'application/octet-stream',
}
const root = fileURLToPath(new URL('../../dist/', import.meta.url))
const files = new Map()
for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
  const type = types[extname(entry.name)]
  if (!entry.isFile() || !type) continue
  const path = join(entry.parentPath, entry.name)
  const key = '/' + relative(root, path).split(sep).join('/')
  files.set(key, { type, data: readFileSync(path) })
}
if (!files.has('/kagebunshin.html')) throw new Error('Build missing')
const site = createServer((request, response) => {
  let file
  if (request.headers.host === new URL(origin).host && ['GET', 'HEAD'].includes(request.method)) {
    try { file = files.get(decodeURIComponent(request.url.split('?')[0])) } catch { /* invalid path */ }
  }
  if (!file) { response.writeHead(404).end(); return }
  response.writeHead(200, {
    'Content-Type': file.type, 'Content-Length': file.data.length, 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  })
  response.end(request.method === 'HEAD' ? undefined : file.data)
})
site.listen(0, '127.0.0.1')
await once(site, 'listening')
const origin = 'http://127.0.0.1:' + site.address().port
const receiver = await createReceiver(origin)
const room = 'p8-' + randomUUID().slice(0, 12)
const query = new URLSearchParams({
  myroomid: room, myuserid: 'robot', remoteuserid: 'operator',
  websocketurl: receiver.url, autowebsockconnect: 'false',
})
const ready = origin + '/kagebunshin.html?' + query
let total = 0
let connections = 0
receiver.server.on('connection', socket => {
  const index = ++connections
  console.log('接続 #' + index)
  socket.on('error', () => console.warn('受信エラー #' + index))
  socket.on('message', (data, binary) => {
    console.log(++total, '#' + index, binary ? 'binary' : category(data.toString()), data.length + ' bytes')
  })
  socket.on('close', () => console.log('切断 #' + index))
})
console.log('P8 試験用受信器（この PC のみ、実機への転送なし）')
console.log('Room ID  ' + room)
console.log('制御 WebSocket  ' + receiver.url)
console.log(ready)
console.log('試験時は接続先を確認し、手動で Connect を押します。count で合計、drop で切断、quit で終了します。')
const cli = createInterface({ input: process.stdin, terminal: false })
cli.on('line', line => {
  if (line === 'count') console.log('合計 ' + total + ' 件、現在 ' + receiver.server.clients.size + ' 接続')
  if (line === 'drop') for (const socket of receiver.server.clients) socket.terminate()
  if (line === 'quit') cli.close()
})
process.once('SIGINT', () => cli.close())
cli.once('close', async () => {
  await receiver.close()
  site.close()
  site.closeAllConnections()
})
