'use strict'
// N2H replay player and the local ninjutsu browser build.
const {spawn}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline')
const {pathToFileURL}=require('node:url')
const home=__dirname
const repo=path.resolve(process.env.NINJUTSU_ROOT || path.join(home,'..','github','ninjutsu'))
const from=require('node:module').createRequire(path.join(repo,'package.json'))
const {chromium}=from('playwright')
const sky=process.argv.includes('--skyway')
const testViewer=process.argv.includes('--viewer')?from('./scripts/viewer/measure.cjs'):null
// The launcher verifies this handle against the exact N2H process. The app
// checks it again against the captured track before publishing anything.
const unityWindow=process.argv.find(a=>a.startsWith('--unity-window='))?.split('=')[1]
if(sky&&!/^[1-9][0-9]{0,9}$/.test(unityWindow||''))throw Error('Launch through SkyWay.cmd or SkyWay-Robot.cmd')
async function verifyVideo(op){
  await op.bringToFront()
  const player=op.locator('#main article.received video').first()
  await player.waitFor({state:'visible',timeout:18000})
  const frame=await player.evaluate(video=>new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('No decoded camera frames')),10000)
    video.requestVideoFrameCallback((_,first)=>{
      video.requestVideoFrameCallback((_,next)=>{
        clearTimeout(timeout)
        if(next.presentedFrames<=first.presentedFrames||video.videoWidth<1||video.videoHeight<1)reject(Error('Static stream'))
        else resolve({width:video.videoWidth,height:video.videoHeight,frames:next.presentedFrames})
      })
    })
  }))
  log('Operator received MiracleHuman video',frame)
}
const autoSky=sky&&!process.argv.includes('--setup')
const robotOnly=autoSky&&process.argv.includes('--robot-only')
const origin='http://127.0.0.1:4196'
const room=sky?'n2h-reception-'+require('node:crypto').randomBytes(10).toString('hex'):'n2h-reception'
const delay=t=>new Promise(r=>setTimeout(r,t))
const file=n=>path.join(home,n)
let ctx,server,ros,closed=false
const log=(...a)=>console.log(new Date().toISOString(),...a)
function send(x){if(ros?.stdin.writable)ros.stdin.write(JSON.stringify(x)+'\n')}
let telemetry,latest
async function streamView(){
  const pid=Number(fs.readFileSync(file('player.pid'),'utf8').trim())
  telemetry=require('node:dgram').createSocket('udp4')
  telemetry.on('message',buf=>{
    if(buf.length>1800)return
    try{
      const v=JSON.parse(buf)
      if(v.pid!==pid || !Array.isArray(v.matrix) || v.matrix.length!==16 || Math.abs(Date.now()-v.stamp)>300)return
      if(!latest)log('Unity camera',v.size)
      latest=v
      if(!ros.stdin.writableNeedDrain)send({view:v})
    }catch{}
  })
  await new Promise((resolve,reject)=>{telemetry.once('error',reject);telemetry.bind(19427,'127.0.0.1',resolve)})
}
function rosStart(){
  return new Promise((resolve,reject)=>{
    ros=spawn('wsl.exe',['--distribution',process.env.N2H_DISTRO,'--user',process.env.N2H_USER,'--exec','bash','/home/'+process.env.N2H_USER+'/.config/teleexistence/n2h-reception/run.sh','--replay',...(sky?[room]:[])],{windowsHide:true,stdio:['pipe','pipe',fs.openSync(file('ros.log'),'a')]})
    ros.stdin.on('error',e=>log(e.message))
    ros.on('error',reject)
    ros.once('exit',code=>{log('WSL exit',code); if(!closed)finish(1)})
    const timer=setTimeout(()=>reject(Error('ROS startup timeout')),65000)
    readline.createInterface({input:ros.stdout}).on('line',line=>{
      let msg
      try{msg=JSON.parse(line)}catch{return}
      if(msg.clock)send({clock:Date.now()})
      else if(msg.ready){clearTimeout(timer);log('ROS ready',msg.host);resolve(msg.ready)}
      else log('ROS status')
    })
  })
}
async function finish(code=0){
  if(closed)return
  closed=true
  telemetry?.close()
  if(robotOnly&&fs.existsSync(file('Room.txt'))&&fs.readFileSync(file('Room.txt'),'ascii').trim()===room)fs.writeFileSync(file('Room.txt'),'')
  log('Closing',code)
  send({stop:true})
  // EOF wakes the WSL supervisor even when its buffered reader has already
  // consumed the stop message from the pipe along with a camera update.
  if(ros?.stdin.writable)ros.stdin.end()
  const timeout=setTimeout(()=>process.exit(code),17000)
  try{await ctx?.close()}catch{}
  try{await server?.close()}catch{}
  for(let n=0;ros && ros.exitCode===null && n<120;n++)await delay(100)
  clearTimeout(timeout)
  process.exit(code)
}
async function describe(page,offer){
  return page.evaluate(async offer=>{
    const {pc}=window.link
    if(offer)await pc.setRemoteDescription(offer)
    await pc.setLocalDescription(offer?await pc.createAnswer():await pc.createOffer())
    while(pc.iceGatheringState!=='complete')await new Promise(r=>setTimeout(r,20))
    return pc.localDescription.toJSON()
  },offer)
}
const button=(root,name)=>root.getByRole('button',{name,exact:true})
async function pair(op,bot){
  const assets=path.join(repo,'dist/assets')
  const modules=fs.readdirSync(assets).filter(n=>n.endsWith('.js')&&/\bas SkyWayRoom\b/.test(fs.readFileSync(path.join(assets,n),'utf8')))
  if(modules.length!==1)throw Error('Check the ninjutsu dist build')
  const sdk=origin+'/assets/'+modules[0]
  const body='export {LocalAudioStream, LocalVideoStream} from "'+sdk+'?media";\n'+fs.readFileSync(repo+'/tests/p8/debug-sdk.mjs','utf8')
  await ctx.route('**/*',r=>{
    const url=r.request().url()
    if(url===sdk)return r.fulfill({contentType:'text/javascript',body})
    if(url.startsWith(origin+'/'))return r.continue()
    return r.abort()
  })
  await ctx.addInitScript(()=>{window.BroadcastChannel=undefined})
  for(const [page,user,peer] of [[op,'operator','robot'],[bot,'robot','operator']]){
    const target=user==='robot'?'&robotId=N2H&operators=*&websocketurl=wss%3A%2F%2F127.0.0.1%3A8000%2Fv2%2Fcontrol&mediaProtocol=v2&cameraIds=front&streaming2local=true':'&testMedia=false&robots=robot%3DN2H'
    const url=origin+'/kagebunshin.html#skyway-'+user+'?myroomid='+room+'&myuserid='+user+'&remoteuserid='+peer+'&controlProtocol=v2'+target
    page.on('pageerror',e=>log('page error',e.message))
    await page.goto(url)
    await page.locator('#appId').fill('00000000-0000-4000-8000-000000000001')
    await page.locator('#apiKey').fill('local-only')
    await page.locator('#test-media').check()
    if(await page.locator('#wsockautoconnect').isChecked())await page.locator('#wsockautoconnect').uncheck()
    await page.locator('#step_button').click()
    await page.waitForFunction(()=>document.querySelector('#status')?.textContent.includes('ready'),null,{timeout:15000})
    await page.locator('#debug-toggle').click()
  }
  const ans=await describe(bot,await describe(op))
  await op.evaluate(x=>window.link.pc.setRemoteDescription(x),ans)
  const info=await Promise.all([op,bot].map(async page=>{
    await page.waitForFunction(()=>window.link.channel.readyState==='open')
    return page.evaluate(()=>window.link.snapshot())
  }))
  await bot.evaluate(s=>window.link.announce(s),info[0])
  await op.evaluate(s=>window.link.announce(s),info[1])
  await op.waitForFunction(()=>document.querySelector('#debug-call')?.textContent==='Close')
  await bot.evaluate(()=>window.link.incoming())
  await bot.locator('#websocketbutton').click()
  await bot.waitForFunction(()=>document.querySelector('#socket-status')?.textContent.includes('open'),null,{timeout:12000})
  await openCatalog(op,bot)
}

const {credentials:configuration}=require('./settings.cjs')
async function livePair(op,bot) {
  const connections=[]
  const guest=process.argv.includes('--verify')?'guest_'+require('node:crypto').randomBytes(4).toString('hex'):'operator'
  for(const [page,user,other] of [[bot,'robot',guest],[op,'operator','robot']]){
    if(robotOnly&&user==='operator')break
    const sockets=new Set()
    page.on('websocket',ws=>{
      const u=new URL(ws.url())
      if(u.protocol==='wss:'&&u.hostname!=='127.0.0.1'&&!sockets.has(u.hostname)){
        sockets.add(u.hostname)
        log('WSS',user,u.hostname)
      }
    })
    page.on('requestfailed',req=>{
      const u=new URL(req.url())
      if(u.protocol==='https:')log('Network error',u.hostname,req.failure()?.errorText?.split(' ')[0])
    })
    const options=user==='robot'?'&unityWindowId='+unityWindow+'&robotId=N2H&operators=*&websocketurl=wss%3A%2F%2F127.0.0.1%3A8000%2Fv2%2Fcontrol&mediaProtocol=v2&cameraIds=front&streaming2local=true':'&testMedia=false&robots=robot%3DN2H'
    await page.goto(origin+'/kagebunshin.html#skyway-'+user+'?myroomid='+room+'&myuserid='+(user==='operator'?guest:user)+'&remoteuserid='+other+'&controlProtocol=v2'+options)
    await page.locator('#step_button').waitFor()
    if(page.url()!==origin+'/kagebunshin.html' || await page.locator('#connection-mode').inputValue()!=='skyway') throw Error('Unexpected setup page')
    await page.locator('#webrtc_topology').selectOption('p2p')
    if(user==='robot'){
      if(!(await page.locator('#notice').textContent())?.includes('MiracleHuman') ||
          await page.locator('#test-media').isChecked())throw Error('Unity video mode is missing from this ninjutsu build')
    }else if(await page.locator('#test-media').isChecked()){
      await page.locator('#test-media').uncheck()
    }
    if(await page.locator('#use-devices').isChecked())throw Error('Physical media is not part of this profile')
    if(await page.locator('#wsockautoconnect').isChecked())await page.locator('#wsockautoconnect').uncheck()
    try {
      await page.evaluate(([id,key,expected])=>{
        if(location.origin!==expected||location.pathname!=='/kagebunshin.html')throw Error()
        for(const [k,v] of [['appId',id],['apiKey',key]]){
          const el=document.getElementById(k)
          el.type='password'
          el.value=v
          el.dispatchEvent(new Event('input',{bubbles:true}))
        }
      },[...configuration(),origin])
    }catch{throw Error('SkyWay setup failed. Check the configured local launcher or use SkyWay-Setup.cmd.')}
    await page.locator('#step_button').click()
    const ok=await page.waitForFunction(()=>{
      if(document.querySelector('#status')?.textContent?.includes('ready'))return 'joined'
      if(document.querySelector('#feedback')?.textContent?.includes('MiracleHuman'))return 'window unavailable'
      if(document.querySelector('#feedback')?.textContent?.includes('開始できませんでした'))return 'failed'
      return false
    },null,{timeout:35000}).then(v=>v.jsonValue()).catch(()=>'timeout')
    if(ok!=='joined')throw Error('SkyWay '+user+' '+ok)
    if(!sockets.size||await page.evaluate(()=>!!window.link))throw Error('Live signaling not confirmed')
    await page.evaluate(()=>{for(const k of ['appId','apiKey']) document.getElementById(k).value=''})
    log('SkyWay joined',user)
    await page.locator('#debug-toggle').click()
    connections.push(page)
    if(page===bot){
      await bot.locator('#websocketbutton').click()
      await bot.waitForFunction(()=>document.querySelector('#socket-status')?.textContent.includes('open'),null,{timeout:12000})
      log('Control WSS open')
      const video=await bot.locator('#outgoing-cameras video').first().count()
      if(video!==1)throw Error('No published camera')
      log('Published MiracleHuman window as camera 0')
    }
  }
  if(robotOnly){
    await op.close()
    await bot.bringToFront()
    await bot.evaluate(()=>{document.title='SkyWay · 影分身 | N2H.reception | ロボット'})
    fs.writeFileSync(file('Room.txt'),room+'\r\n',{encoding:'ascii'})
    bot.on('close',()=>finish())
    log('READY v2 robot. Waiting for remote operator. See Room.txt.')
    return
  }
  for(const page of connections){
    await page.waitForFunction(()=>document.querySelector('#debug-peer')?.textContent.includes('データ接続中'),null,{timeout:35000})
    const role=page===op?'operator':'robot'
    log('Data connected',role)
    await page.waitForFunction(()=>document.querySelectorAll('.traffic-row .route').length>0,null,{timeout:4000}).catch(()=>{})
    log('Media',role,await page.locator('#debug-streams').textContent(),await page.locator('.traffic-row .route').allTextContents())
  }
  await bot.locator('#debug-monitor .tool-close').click()
  await verifyVideo(op)
  await openCatalog(op,bot)
}

async function openCatalog(op,bot){
  await op.bringToFront()
  await op.locator('#debug-monitor .tool-close').click()
  await op.locator('#control-toggle').click()
  if(!await op.locator('#teleop').isChecked())await op.locator('#teleop').check()
  const panel=op.locator('#control-panel .v2-controls')
  await button(panel,'接続').click()
  const manage=panel.getByRole('button',{name:/動作を管理/})
  await manage.click({timeout:12000})
  const dialog=op.getByRole('dialog',{name:'動作の管理'})
  await dialog.getByText(/N2H\.reception/).first().waitFor()
  log('catalog ready')
  if(await op.evaluate(()=>!localStorage.getItem('ninjutsu.v2.favorites.["N2H","N2H.reception"]')&&!localStorage.getItem('N2H-initialized'))){
    for(const name of ['nod','handsup','bothhand_base']){
      const search=dialog.getByPlaceholder('動作名を検索')
      await search.fill(name)
      const list=dialog.getByLabel('動作一覧')
      const i=await list.locator('option').evaluateAll((options,n)=>options.findIndex(o=>o.innerText.endsWith('· '+n)),name)
      if(i>=0){
        await list.selectOption({index:i})
        await button(dialog,'登録').click()
      }
    }
    await op.evaluate(()=>localStorage.setItem('N2H-initialized','1'))
  }
  await button(dialog,'閉じる').click()
  await op.bringToFront()
  await op.evaluate(prefix=>{document.title=prefix+'影分身 | N2H.reception | 操作者'},sky?'SkyWay · ':'')
  await bot.evaluate(prefix=>{document.title=prefix+'影分身 | N2H.reception | ロボット'},sky?'SkyWay · ':'')
  const summary='v2 connected'
  await op.locator('#control-panel .tool-close').click()
  await panel.waitFor({state:'hidden'})
  if(testViewer){
    try{await testViewer.run({op,log,dir:file('verification-unity'),delay,view:()=>latest})}
    catch(e){
      log('Viewer failed',String(e).split('\n')[0],String(e.stack).split('\n').find(s=>s.includes('measure.cjs')))
      await op.screenshot({path:file('verification-unity/viewer-failed.png')})
    }
  }else if(process.argv.includes('--verify')){
    try{await require('./replay-test.cjs')({op,bot,log,file,view:()=>latest,delay})}
    catch(e){log('Verification failed',String(e).split('\n')[0]);await op.screenshot({path:file('verification-unity/replay-failed.png')})}
  }
  log('READY',summary);op.on('close',()=>finish());bot.on('close',()=>finish())
}
async function main(){
  process.chdir(repo)
  const vite=await import(pathToFileURL(repo+'/node_modules/vite/dist/node/index.js').href)
  server=await vite.preview({root:repo,preview:{host:'127.0.0.1',port:4196,strictPort:true}})
  fs.writeFileSync(file('session.pid'),String(process.pid))
  setInterval(()=>{if(fs.existsSync(file('stop.flag')))finish()},500)
  const pin=await rosStart()
  if(sky)await streamView()
  if(!/^[A-Za-z0-9+/]{43}=$/.test(pin))throw Error('Invalid local certificate')
  ctx=await chromium.launchPersistentContext(path.join(process.env.LOCALAPPDATA,'N2H-reception',sky?'SkyWay':'Local'),{
    headless:false,channel:'chrome',viewport:null,locale:'ja-JP',serviceWorkers:'block',
    args:[...(sky?['--auto-select-window-capture-source-by-title=MiracleHuman']:[]),'--window-size=1280,850','--ignore-certificate-errors-spki-list='+pin,'--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding'],
  })
  ctx.on('close',()=>finish())
  const op=ctx.pages()[0]??await ctx.newPage()
  for(const page of ctx.pages().slice(1))await page.close()
  const bot=await ctx.newPage()
  if(testViewer){
    await testViewer.install(op)
    op.on('console',msg=>{const s=msg.text();if(/^(THREE|WebGL|GL_INVALID|WebGLRenderer)/.test(s))log('viewerGL',s.slice(0,116))})
  }
  if(process.argv.includes('--verify'))await op.addInitScript(()=>{
    const old=CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText=function(text,x,y,...rest){
      if(/^ID [0-9]+$|^reception_anchor$/.test(text)){
        this.canvas.targets??={}
        this.canvas.targets[text]={x,y:y-4,t:Date.now()}
      }
      return old.call(this,text,x,y,...rest)
    }
  })
  if(process.argv.includes('--verify'))for(const page of [op,bot])page.on('pageerror',e=>log('Browser error',e.name,e.message.slice(0,100)))
  if(autoSky)await livePair(op,bot)
  else if(sky){
    await bot.goto(origin+'/kagebunshin.html#skyway-robot?myroomid='+room+'&unityWindowId='+unityWindow+'&myuserid=robot&remoteuserid=operator&controlProtocol=v2&robotId=N2H&operators=*&mediaProtocol=v2&cameraIds=front&streaming2local=true&websocketurl=wss%3A%2F%2F127.0.0.1%3A8000%2Fv2%2Fcontrol')
    await op.goto(origin+'/kagebunshin.html#skyway-operator?myroomid='+room+'&myuserid=operator&remoteuserid=robot&controlProtocol=v2&testMedia=false&robots=robot%3DN2H')
    await op.bringToFront()
    await op.locator('#test-media').uncheck()
    log('Waiting for SkyWay credentials in the UI')
  }else await pair(op,bot)
}
process.on('SIGINT',()=>finish())
process.on('SIGTERM',()=>finish())
main().catch(e=>{console.error('Session failed:',e.name);finish(1)})
