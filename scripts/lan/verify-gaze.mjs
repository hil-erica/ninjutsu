// N2H.reception local-debug acceptance. No SkyWay credentials or hardware.
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {mkdirSync,writeFileSync,readFileSync,appendFileSync,existsSync,unlinkSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomBytes,randomUUID} from 'node:crypto'
import {createSocket} from 'node:dgram'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
import {certificate} from '../../tests/lan/certificate.mjs'
import {robotSite,site} from '../../server/signaling/server.mjs'
import {attachSignal} from '../../server/signaling/hub.mjs'
import {createServer} from 'node:https'
import {networkInterfaces} from 'node:os'
import {isIPv4,connect as unityConnect} from 'node:net'
import {report} from './gaze-report.mjs'


const host=process.argv[2], peer=process.argv[3]
const launcherTest=peer==='--test-launcher'
const self=peer==='--self-test' || launcherTest
const adapters=Object.values(networkInterfaces()).flat().filter(i=>i.family==='IPv4')
const local=adapters.find(i=>i.address===host)
const sameLan=ip=>isIPv4(ip) && local.netmask.split('.').every((m,i)=>
  (ip.split('.')[i]&m)===(host.split('.')[i]&m))
assert.ok(local && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host),'Choose this PC’s private LAN IPv4 address')
assert.ok(!peer || self || (sameLan(peer) && !adapters.some(a=>a.address===peer)),'Invalid operator address')
const root=resolve('dist')
const html=readFileSync(join(root,'kagebunshin.html'),'utf8')
const client=readFileSync(new URL('./gaze-client.js',import.meta.url))
const dir=resolve('artifacts','lan-gaze-'+Date.now())
mkdirSync(dir,{recursive:true})
const file=name=>join(dir,name)
const log=(...parts)=>{appendFileSync(file('events.log'),[Date.now(),...parts].join(' ')+'\n');console.log(...parts)}
const invite=randomBytes(24).toString('hex')
const localRead=()=>readFileSync(file('ros.log'),'utf8')
let audit, busy=false, caller, result, recorderTimer, invitePath, aborted=false
const connections=new Set()
async function watchUnity(){
  const c=unityConnect(9100,'127.0.0.1')
  await once(c,'connect')
  let remainder='', active=false, humanAt=0, state,people=new Map(), last=0
  c.on('error',()=>c.destroy())
  const samples=[]
  c.setEncoding('utf8')
  c.on('data',data=>{
    remainder+=data
    let ix
    while((ix=remainder.indexOf('\n'))>=0){
      const line=remainder.slice(0,ix)
      remainder=remainder.slice(ix+1)
      try{
        if(line.startsWith('StateStreamer=')){
          const j=JSON.parse(line.slice(14)).jointstate
          state=Object.fromEntries(j.filter(a=>['Head','LeftEye','RightEye','Spine'].includes(a.jointname)).map(a=>[a.jointname,[a.bodydata.globalposition,a.bodydata.globalrotation]]))
        }else if(line.startsWith('Humans=')){
          const humans=JSON.parse(line.slice(7))
          people=new Map(humans.map(h=>[h.rootName.slice(7),Object.fromEntries(h.root.children.filter(v=>['HumanHead','HumanLeftHand','HumanRightHand'].includes(v.name)).map(v=>[v.name,v.worldPosition]))]))
          humanAt=Date.now()
          if(state && humanAt-last>23){
            last=humanAt
            samples.push({t:last,state,people:Object.fromEntries(people)})
          }
        }
      }catch{}
    }
  })
  await delay(400)
  if(!humanAt){active=true;c.write('sendObjectData=true\n')}
  await delay(900)
  return {people:()=>people,samples,end:async()=>{
    if(active&&!c.destroyed)c.write('sendObjectData=false\n')
    await delay(120)
    c.destroy()
    writeFileSync(file('poses.json'),JSON.stringify(samples))
  }}
}
async function monitorStart() {
  const worker=spawn('wsl.exe',['-d',distro,'-u',user,'--','bash','-lc','source ~/ros2_ws/install/setup.bash && export ROS_DOMAIN_ID=187 ROS_LOCALHOST_ONLY=1 PYTHONDONTWRITEBYTECODE=1 && python3 -B -'],{windowsHide:true,stdio:['pipe','pipe','ignore']})
  worker.stdin.on('error',()=>{})
  const rows=[]
  const lines=createInterface({input:worker.stdout})
  lines.on('line',v=>{
    rows.push(v)
    appendFileSync(file('ros.log'),v+'\n')
  })
  worker.stdin.end(readFileSync('scripts/lan/gaze-monitor.py'))
  for(let n=0;n<100&&!rows.some(x=>x.includes(' subscriptions ready'));n++)await delay(120)
  assert.ok(rows.some(x=>x.includes(' subscriptions ready')),'ROS receiver missing')
  await delay(600)
  log('ROS motion/result monitor ready')
  return worker
}
const room='n2h-reception-'+randomBytes(10).toString('hex')
const token=randomUUID()
const origin='https://'+host+':8443'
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
const tls=certificate(host)
const socket=createSocket('udp4')
let live,robot,ros,browser
function send(data){
  if(ros?.stdin.writable)ros.stdin.write(JSON.stringify(data)+'\n')
}
async function startReplay(){
  // Existing replay-only supervisor checks domain isolation and WSL clock.
  assert.match(user,/^[\w-]+$/)
  ros=spawn('wsl.exe',['--distribution',distro,'--user',user,'--exec','bash',
    '/home/'+user+'/.config/teleexistence/n2h-reception/run.sh','--replay',room],
    {windowsHide:true,stdio:['pipe','pipe','pipe']})
  createInterface({input:ros.stderr}).on('line',l=>{
    if(/^(?:\w*Error|\w*Exception):/.test(l))log('supervisor error',l.replace(/[a-z0-9_-]{18,}/gi,'...').slice(0,110))
  })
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
      if(!ros.stdin.writableNeedDrain)send({view:v})
    }catch{ /* ignore invalid telemetry */ }
  })
  socket.bind(19427,'127.0.0.1')
  await once(socket,'listening')
  return pin
}

async function endAudit() {
  clearTimeout(recorderTimer)
  const recorder=audit
  audit=undefined
  if (recorder) await recorder.end()
  return recorder
}
const assets=site(root)
async function handle(req,res) {
  const ip=req.socket.remoteAddress
  const deny=(code=403)=>{res.writeHead(code);res.end()}
  res.setHeader('Cache-Control','no-store')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Permissions-Policy','camera=(), microphone=(), display-capture=()')
  res.setHeader('X-Content-Type-Options','nosniff')
  if(req.headers.host!==host+':8443') return deny()
  if(req.url==='/check.html?mode=lan' && req.method==='GET'){
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.setHeader('X-Frame-Options','DENY')
    res.end(html.replace('<head>','<head><script src="/check-client.js"></script>'))
    return
  }
  if(req.url==='/check-client.js' && req.method==='GET'){
    res.setHeader('Content-Type','text/javascript; charset=utf-8')
    res.end(client)
    return
  }
  if(!req.url.startsWith('/check/')) return assets(req,res)
  if(req.method!=='POST'||req.headers.origin!==origin||req.headers['x-test-invite']!==invite ||
     (caller && caller!==ip) || (self ? ip!==host : adapters.some(a=>a.address===ip))) return deny()
  const reply=body=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body))}
  if(req.url==='/check/join'&&!busy&&!result){
    caller=ip
    log(self?'Self-test join':'Operator join from a different address',ip)
    return reply({room,serverTime:Date.now()})
  }
  if(caller!==ip) return deny()
  if(req.url==='/check/abort'){
    let raw=''
    for await(const chunk of req){
      raw+=chunk
      if(raw.length>500)return deny(413)
    }
    const info=JSON.parse(raw)
    const stage = String(info.step).replace(/[^\p{L}\d 　]/gu,'').slice(0,48)
    log('Operator aborted',stage,'viewer',String(info.viewer||'').replace(/[^\p{L}\d ]/gu,'').slice(0,72),
      'tags',Number(info.tags),'hub',JSON.stringify(live.hub.counts()))
    aborted=true
    await endAudit()
    return reply({launcherTest})
  }
  if(!connections.size || aborted) return deny()
  if(req.url==='/check/start' && !busy && live.hub.counts().calls===1){
    busy=true
    await monitorStart()
    audit=await watchUnity()
    recorderTimer=setTimeout(()=>void endAudit(),60000)
    const people = [...audit.people().keys()].filter(id=>audit.samples.length>=10 &&
      audit.samples.every(s=>['HumanHead','HumanLeftHand','HumanRightHand'].every(part=>s.people[id]?.[part])))
    log('Stable Unity IDs',people.join(','))
    return reply({ids:people})
  }
  if(!audit)return deny(409)
  if(req.url==='/check/phase'){
    const lines=localRead().trim().split(/\r?\n/)
    const match=lines.at(-2)?.match(/ motion gaze_track (Human\w+) (\d+) body controller$/)
    const ok=match && lines.at(-1).endsWith(' result SENT 4')
    log('Tracking',ok?match[1]+' '+match[2]:'missing')
    return reply(ok?{part:match[1],id:match[2]}:{})
  }
  if(req.url!=='/check/finish')return deny(404)
  let body=''
  for await(const chunk of req){
    body+=chunk
    if(body.length>1000)return deny(413)
  }
  const {local,remote,protocol,channels,servers,frames,id}=JSON.parse(body)
  if(![channels,servers,frames].every(Number.isSafeInteger)||!/^\d{1,12}$/.test(id)||
     ![local,remote,protocol].every(s=>typeof s==='string'&&/^[a-z]{2,8}$/.test(s))) return deny(400)
  const data=await endAudit()
  result=report(localRead(),data.samples,{local,remote,protocol,channels,servers,frames,id},
    !adapters.some(a=>a.address===ip))
  writeFileSync(file('result.json'),JSON.stringify(result,null,2))
  log('Result',result.ok,'different address',result.differentHost,'decoded',frames)
  return reply({ok:result.ok,message:result.message,launcherTest})
}

function serve(){
  const server=createServer({cert:readFileSync(tls.cert),key:readFileSync(tls.key)},(req,res)=>{
    handle(req,res).catch(e=>{log('Check request failed',e.name);res.destroy()})
  })
  server.on('connection',s=>{
    const ip=s.remoteAddress
    if(ip!==host && (self || !sameLan(ip) || (peer && peer!==ip))) s.destroy()
  })
  server.on('upgrade',(req,s)=>{
    if(req.headers.origin!==origin || s.remoteAddress!==caller)return
    connections.add(s)
    s.once('close',()=>connections.delete(s))
  })
  const hub=attachSignal(server,{origins:[origin],robotOrigins:[robotOrigin],rooms:[
    {id:room,robots:[{user:'robot',robotId:'N2H',token}]}]})
  server.listen(8443,host)
  return {server,hub}
}

function operatorCmd(url) {
  // Pin the test endpoint only in a disposable, isolated browser profile.
  const lines=['@echo off','setlocal','set "browser="',
    'for %%P in ("%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe") do if not defined browser if exist "%%~P" set "browser=%%~P"',
    'if not defined browser (echo Chrome or Edge required. & pause & exit /b 1)',
    'echo N2H.reception - the test will operate the virtual robot in the 3DViewer.',
    'set "profile=%TEMP%\\N2H-Gaze-%RANDOM%-%RANDOM%-%RANDOM%"',
    'set "privacy=--incognito"',
    'if /i "%browser:~-10%"=="msedge.exe" set "privacy=--inprivate"',
    'start "" "%browser%" --user-data-dir="%profile%" --no-first-run --no-default-browser-check %privacy% --lang=ja --window-size=1280,850 --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --autoplay-policy=no-user-gesture-required --ignore-certificate-errors-spki-list="'+tls.pin+'" "'+url+'"']
  return lines.join('\r\n')+'\r\n'
}

async function run(){
  log('Evidence directory',dir)
  live=serve()
  robot=robotSite({user:'robot',room,robotId:'N2H',token,server:'wss://'+host+':8443/lan/v1',
    streaming:true,unityWindowId:player.hwnd})
  await Promise.all([once(live.server,'listening'),once(robot.server,'listening')])
  const pin=await startReplay()
  assert.deepEqual(checkPlayer(),player)
  browser=await chromium.launch({headless:false,channel:'chrome',args:[
    '--auto-select-window-capture-source-by-title=MiracleHuman','--window-size=1280,850',
    '--ignore-certificate-errors-spki-list='+pin+','+tls.pin,'--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']})
  const bot=await browser.newPage({viewport:null,locale:'ja-JP',serviceWorkers:'block'})
  await bot.route('**/*',r=>new URL(r.request().url()).origin===robotOrigin?r.continue():r.abort())
  await bot.goto(robot.url)
  assert.equal(await bot.locator('#connection-mode').inputValue(),'lan')
  await bot.waitForFunction(addr=>document.querySelector('#lan-server').value===addr,host+':8443')
  assert.match(await bot.locator('#notice').innerText(),/MiracleHuman/)
  await bot.locator('#step_button').click()
  await bot.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('ready'))
  await bot.waitForFunction(()=>document.querySelector('#socket-status')?.textContent.includes('open'))
  const url=origin+'/check.html?mode=lan#'+invite
  log('N2H ready',origin,self?'local rehearsal only':'awaiting a different operator PC')
  if(self && !launcherTest){
    const operator=await browser.newPage({viewport:null,locale:'ja-JP',serviceWorkers:'block'})
    operator.on('console',m=>{if(m.text().startsWith('LAN check'))log(m.text())})
    operator.on('pageerror',e=>log('operator error',e.name))
    await operator.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
    await operator.goto(url)
    const outcome=operator.locator('#gaze-result')
    await outcome.waitFor({timeout:115000})
    log((await outcome.innerText()).slice(0,170))
    await operator.screenshot({path:file('result.png')})
    assert.ok(result?.ok && !result.differentHost)
    return
  }
  const cmdPath=file('N2H-Operator.cmd')
  writeFileSync(cmdPath,operatorCmd(url),{flag:'wx'})
  invitePath=cmdPath
  log('Operator launcher',cmdPath)
  if(!self)log('Copy only this file to the operator PC. Session ends in 30 minutes.')
  if(launcherTest){
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      'Start-Process -FilePath $env:N2H_TEST_LAUNCHER -WindowStyle Hidden'],
      {env:{...process.env,N2H_TEST_LAUNCHER:cmdPath},windowsHide:true})
  }
  const deadline=Date.now()+(launcherTest?120:1800)*1000
  let emptySince
  while(!existsSync(file('stop.flag')) && !bot.isClosed() && ros.exitCode===null && Date.now()<deadline){
    if(aborted || (launcherTest && result)){await delay(4000);break}
    if(result && !connections.size){
      emptySince??=Date.now()
      if(Date.now()-emptySince>5000)break
    }else emptySince=undefined
    await delay(500)
  }
  if(launcherTest){
    assert.ok(result?.ok && !result.differentHost)
    log('Operator launcher rehearsal passed')
    return
  }
  log('Test finished',result?.ok && result.differentHost?'PASS':'unconfirmed')
  if(!result?.ok || !result.differentHost)process.exitCode=1
}

process.once('SIGINT',()=>writeFileSync(file('stop.flag'),'stop'))
try {await run()}
catch(e){log('Failed',e.name,e.code||'',e.stack?.split('\n').filter(s=>s.includes('verify-gaze.mjs:')).map(s=>s.split('verify-gaze.mjs:')[1]).join(','));process.exitCode=1}
finally {
  await endAudit()
  if(invitePath && existsSync(invitePath))unlinkSync(invitePath)
  await browser?.close()
  try{socket.close()}catch{}
  send({stop:true})
  ros?.stdin.end()
  live?.hub.stop();live?.server.close();robot?.server.close()
  tls.dispose()
  if(ros?.exitCode===null)await Promise.race([once(ros,'exit'),delay(17000,undefined,{ref:false})])
  log('Session closed')
}
