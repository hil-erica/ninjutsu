import https from 'node:https'
import http from 'node:http'
import {readFileSync, createReadStream, lstatSync} from 'node:fs'
import {extname,resolve,sep,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {attachSignal} from './hub.mjs'

const here=dirname(fileURLToPath(import.meta.url))
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png',
  '.jpg':'image/jpeg','.jpeg':'image/jpeg','.json':'application/json','.webm':'video/webm','.mp4':'video/mp4',
  '.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2','.mp3':'audio/mpeg','.wav':'audio/wav','.gif':'image/gif'}
export function site(root,launch) {
  const dir=resolve(root)
  return (req,res)=>{
    const deny=()=>{res.writeHead(404);res.end()}
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    if (launch && req.url==='/lan-launch' && req.method==='POST' && req.headers.origin===launch.origin &&
        req.headers['x-ninjutsu-launch']===launch.ticket && Date.now()<launch.until) {
      launch.until=0
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({token:launch.token,server:launch.server}))
      return
    }
    if (req.method!=='GET' && req.method!=='HEAD') return deny()
    if (req.url==='/') {res.writeHead(302,{Location:'/kagebunshin.html?mode=lan'});res.end();return}
    let file
    try {file=decodeURIComponent(req.url.split('?')[0]).slice(1)} catch {return deny()}
    if (!/^(?:[\w-]+\.html|(?:assets|docs|pics|sounds|videos)\/[\w /.-]+)$/.test(file)) return deny()
    const path=resolve(dir,file), type=mime[extname(path).toLowerCase()]
    if (!type || !path.startsWith(dir+sep) || file.split('/').some(x=>!x || x.startsWith('.'))) return deny()
    try {
      let current=dir
      for (const part of file.split('/')) {
        current=resolve(current,part)
        if (lstatSync(current).isSymbolicLink()) return deny()
      }
      const stat=lstatSync(path)
      if (!stat.isFile()) return deny()
      res.writeHead(200,{'Content-Type':type,'Content-Length':stat.size})
      if (req.method==='HEAD') return res.end()
      createReadStream(path).on('error',()=>res.destroy()).pipe(res)
    } catch {deny()}
  }
}

export function startServer(config,root=resolve(here,'../../dist')) {
  const {cert,key,host='127.0.0.1',port=8443}=config
  const server=https.createServer({cert:readFileSync(cert),key:readFileSync(key)},site(root))
  const hub=attachSignal(server,config)
  server.listen(port,host)
  server.once('close',hub.stop)
  return {server,hub}
}

// This bootstrap endpoint is never installed on the LAN-facing server.
export function robotSite(config,root=resolve(here,'../../dist')) {
  const {port=4196,server,token,room,user,robotId,unityWindowId,controlUrl='wss://127.0.0.1:8000/v2/control'}=config
  if (!/^wss:\/\/[^/?#@]+\/lan\/v1$/.test(server) || !token || !room || !user || !robotId ||
      !/^wss:\/\/127\.0\.0\.1:\d+\/v2\/control$/.test(controlUrl)) throw Error('Invalid robot LAN config')
  const origin='http://127.0.0.1:'+port
  const launch={origin,token,server,ticket:randomUUID(),until:Date.now()+120000}
  const params=new URLSearchParams({launchid:launch.ticket,myroomid:room,myuserid:user,robotId,operators:'*',
    controlProtocol:'v2',mediaProtocol:'v2',websocketurl:controlUrl,autowebsockconnect:'true',
    cameraIds:config.cameraIds||'front',streaming2local:String(config.streaming===true)})
  if (unityWindowId) params.set('unityWindowId',String(unityWindowId))
  return {server:http.createServer(site(root,launch)).listen(port,'127.0.0.1'),
    url:origin+'/kagebunshin.html#lan-robot?'+params}
}
