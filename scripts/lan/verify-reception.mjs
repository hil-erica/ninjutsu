// N2H.reception local-debug acceptance. No SkyWay credentials or hardware.
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {createSocket} from 'node:dgram'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
import {certificate} from '../../tests/lan/certificate.mjs'
import {robotSite,startServer} from '../../server/signaling/server.mjs'
import viewer from '../viewer/measure.cjs'

const dir=resolve('artifacts','lan-reception-'+Date.now())
mkdirSync(dir,{recursive:true})
const log=(...parts)=>console.log(new Date().toISOString(),...parts)
const room='n2h-reception-'+randomBytes(10).toString('hex')
const token=randomUUID()
const origin='https://127.0.0.1:18447'
const robotOrigin='http://127.0.0.1:4196'
const distro=process.env.N2H_DISTRO||'WorldTracker-22.04'
const user=process.env.N2H_USER||'erica'

function checkPlayer(){
  const ps=[
    "$w=@(Get-Process | Where-Object { $_.MainWindowTitle -ceq 'MiracleHuman' })",
    'if ($w.Count -ne 1 -or !$w[0].MainWindowHandle) { exit 1 }',
    '$p=Get-CimInstance Win32_Process -Filter "ProcessId=$($w[0].Id)"',
    "if ($p.Name -ne 'MiracleHuman.exe' -or $p.CommandLine -notlike '*-localdebug -selectrobot N2H -env reception*' -or $p.CommandLine -notlike '*-tele-view 19427*') { exit 1 }",
    '@{pid=$p.ProcessId; hwnd=$w[0].MainWindowHandle.ToInt64()} | ConvertTo-Json -Compress'
  ].join('; ')
  return JSON.parse(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],
    {windowsHide:true,encoding:'utf8'}))
}
const player=checkPlayer()
const tls=certificate()
const socket=createSocket('udp4')
let live,robot,ros,browser,latest
function send(data){
  if(ros?.stdin.writable)ros.stdin.write(JSON.stringify(data)+'\n')
}
async function startReplay(){
  // Existing replay-only supervisor checks domain isolation and WSL clock.
  assert.match(user,/^[\w-]+$/)
  ros=spawn('wsl.exe',['--distribution',distro,'--user',user,'--exec','bash',
    '/home/'+user+'/.config/teleexistence/n2h-reception/run.sh','--replay',room],
    {windowsHide:true,stdio:['pipe','pipe','ignore']})
  ros.stdin.on('error',()=>{})
  const {promise,resolve,reject}=Promise.withResolvers()
  const timer=setTimeout(()=>reject(Error('Replay not ready')),65000)
  ros.once('error',reject)
  ros.once('exit',()=>reject(Error('Replay stopped')))
  createInterface({input:ros.stdout}).on('line',raw=>{
    let m
    try{m=JSON.parse(raw)}catch{return}
    if(m.clock)send({clock:Date.now()})
    if(m.ready)resolve(m.ready)
    if(m.catalog)log(m.catalog,m.count)
  })
  let pin
  try{pin=await promise}finally{clearTimeout(timer)}
  assert.match(pin,/^[A-Za-z0-9+/]{43}=$/)
  socket.on('message',bytes=>{
    if(bytes.length>1800)return
    try{
      const v=JSON.parse(bytes)
      if(v.pid!==player.pid||!Array.isArray(v.matrix)||v.matrix.length!==16||Math.abs(Date.now()-v.stamp)>300)return
      latest=v
      if(!ros.stdin.writableNeedDrain)send({view:v})
    }catch{ /* ignore invalid telemetry */ }
  })
  socket.bind(19427,'127.0.0.1')
  await once(socket,'listening')
  return pin
}
async function instrument(op){
  await viewer.install(op)
  await op.addInitScript(()=>{
    const old=CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...rest){
      if(/^ID [0-9]+$|^reception_anchor$/.test(text)){
        this.canvas.targets??={}
        this.canvas.targets[text]={x,y:y-4,t:Date.now()}
      }
      return old.call(this,text,x,y,...rest)
    }
    const data=window.latency={accepted:[],final:[],pending:new Map()}
    const original=RTCPeerConnection.prototype.createDataChannel
    RTCPeerConnection.prototype.createDataChannel=function(...args){
      const ch=original.apply(this,args)
      const send=ch.send.bind(ch)
      ch.send=raw=>{
        const msg=JSON.parse(raw)
        if(['gaze.select','gaze.clear','face.play','emotion.set','interest.set','motion.stop','catalog.play'].includes(msg.type))data.pending.set(msg.id,performance.now())
        send(raw)
      }
      ch.addEventListener('message',e=>{
        const r=JSON.parse(e.data)
        if(r.type==='command.result' && data.pending.has(r.replyTo)){
          const accepted=r.payload.status==='accepted'
          data[accepted?'accepted':'final'].push(performance.now()-data.pending.get(r.replyTo))
          if(!accepted)data.pending.delete(r.replyTo)
        }
      })
      return ch
    }
  })
}
async function verify(){
  live=startServer({...tls,port:18447,origins:[origin],robotOrigins:[robotOrigin],
    rooms:[{id:room,robots:[{user:'robot',robotId:'N2H',token}]}]})
  robot=robotSite({user:'robot',room,robotId:'N2H',token,server:'wss://127.0.0.1:18447/lan/v1',unityWindowId:player.hwnd})
  await Promise.all([once(live.server,'listening'),once(robot.server,'listening')])
  const pin=await startReplay()
  assert.deepEqual(checkPlayer(),player)
  browser=await chromium.launch({headless:false,channel:'chrome',args:[
    '--auto-select-window-capture-source-by-title=MiracleHuman','--window-size=1280,850',
    '--ignore-certificate-errors-spki-list='+pin+','+tls.pin,'--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling','--disable-renderer-backgrounding']})
  const opts={viewport:null,locale:'ja-JP',serviceWorkers:'block'}
  const bot=await browser.newPage(opts),op=await browser.newPage(opts)
  await instrument(op)
  let external=0
  for(const page of [bot,op]){
    page.setDefaultTimeout(18000)
    page.on('websocket',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')external++})
    await page.route('**/*',route=>{
      if(new URL(route.request().url()).hostname==='127.0.0.1')return route.continue()
      external++;return route.abort()
    })
    await page.goto(page===op?origin:robot.url)
    assert.equal(await page.locator('#connection-mode').inputValue(),'lan')
    if(page===bot){
      await page.waitForFunction(()=>document.querySelector('#lan-server').value==='127.0.0.1:18447')
      assert.match(await page.locator('#notice').innerText(),/MiracleHuman/)
    }else{
      await page.locator('#myroomid').fill(room)
      await page.locator('#myuserid').fill('operator')
      await page.locator('#remoteuserid').fill('robot')
    }
    await page.locator('#step_button').click()
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('ready'))
    if(page===bot)await page.waitForFunction(()=>document.querySelector('#socket-status')?.textContent.includes('open'))
  }
  await op.locator('nav [data-panel=contact]').click()
  await op.frameLocator('iframe[src$="usercontact.html"]').getByRole('button',{name:'Call',exact:true}).click()
  await op.locator('#contact-panel .tool-close').click()
  await op.waitForFunction(()=>document.querySelector('#main article.received video')?.videoWidth>0)
  await op.locator('#control-toggle').click()
  const panel=op.locator('#control-panel .v2-controls')
  await panel.getByRole('button',{name:'接続',exact:true}).click()
  await panel.getByRole('button',{name:/動作を管理/}).click()
  const dialog=op.getByRole('dialog',{name:'動作の管理'})
  await dialog.getByText(/N2H\.reception/).first().waitFor()
  log((await dialog.innerText()).slice(0,64))
  await dialog.getByRole('button',{name:'閉じる',exact:true}).click()
  await op.locator('#control-panel .tool-close').click()
  await viewer.run({op,log,dir,delay,view:()=>latest})
  const latency=await op.evaluate(()=>({accepted:window.latency.accepted,final:window.latency.final,unknown:window.latency.pending.size}))
  writeFileSync(join(dir,'latency.json'),JSON.stringify({external,...latency},null,2))
  assert.equal(external,0)
  assert.ok(latency.final.length>0 && !latency.unknown)
  log('LAN verification passed',dir)
}

try {await verify()}
finally {
  await browser?.close()
  try {socket.close()}catch{ /* never bound */ }
  send({stop:true})
  ros?.stdin.end()
  live?.hub.stop()
  live?.server.close()
  robot?.server.close()
  tls.dispose()
}
