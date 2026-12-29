import {test,expect} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import {startServer,robotSite} from '../../server/signaling/server.mjs'
import {certificate} from '../lan/certificate.mjs'

test('LAN | actual signaling and P2P, media and repeated Close', async ({playwright,channel})=>{
  test.setTimeout(90000)
  const tls=certificate(), token=randomUUID()
  const origin='https://127.0.0.1:18443'
  const bot=robotSite({user:'robot',room:'reception',robotId:'N2H',token,server:'wss://127.0.0.1:18443/lan/v1',port:18444})
  const live=startServer({...tls,port:18443,origins:[origin],robotOrigins:['http://127.0.0.1:18444'],
    rooms:[{id:'reception',robots:[{user:'robot',robotId:'N2H',token}]}]})
  const browser=await playwright.chromium.launch({channel,args:['--ignore-certificate-errors-spki-list='+tls.pin,
    '--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']})
  try {
    const op=await browser.newPage({locale:'ja-JP'}), robot=await browser.newPage({locale:'ja-JP'})
    // Use two moving sources with different aspect ratios. Chromium's
    // second native fake device can be a depth stream with no video frames.
    await robot.addInitScript(()=>{
      const devices=navigator.mediaDevices
      const enumerate=devices.enumerateDevices.bind(devices)
      const capture=devices.getUserMedia.bind(devices)
      devices.enumerateDevices=async()=>[
        ...(await enumerate()).filter(d=>d.kind!=='videoinput'),
        ...['wide','square'].map(label=>({kind:'videoinput',label,deviceId:label})),
      ]
      devices.getUserMedia=async constraints=>{
        if(!constraints.video)return capture(constraints)
        const c=document.createElement('canvas'),g=c.getContext('2d')
        c.width=constraints.video.deviceId?.exact==='wide'?480:270
        c.height=270
        let x=0
        const stream=c.captureStream(15)
        const timer=setInterval(()=>{
          if(!stream.active){clearInterval(timer);return}
          g.fillStyle='navy';g.fillRect(0,0,c.width,c.height)
          g.fillStyle='orange';g.fillRect(x++%240,20,20,20)
        },65)
        return stream
      }
    })
    const external=[],errors=[]
    for(const page of [robot,op]){
      page.setDefaultTimeout(7000)
      page.on('pageerror',e=>{console.warn(e.message);errors.push(e.message)})
      page.on('websocket',ws=>{if(new URL(ws.url()).hostname!=='127.0.0.1')external.push('ws')})
      await page.route('**/*',route=>{
        if(new URL(route.request().url()).hostname==='127.0.0.1')return route.continue()
        external.push('http');return route.abort()
      })
      await page.goto(page===op?origin:bot.url)
      await expect(page.locator('#connection-mode')).toHaveValue('lan')
      await expect(page.locator('#appId')).toBeHidden()
      if(page===op){
        await page.locator('#myuserid').fill('operator')
        await page.locator('#myroomid').fill('reception')
        await page.locator('#remoteuserid').fill('robot')
      } else {
        await expect(page.locator('#lan-server')).toHaveValue('127.0.0.1:18443')
        await page.locator('#remoteuserid').fill('operator')
        await page.locator('#settingModal summary').click()
        await page.locator('#wsockautoconnect').uncheck()
        await page.locator('#settingModal summary').click()
        await page.locator('#devices_button').click()
        await expect(page.locator('#devices_button')).toBeEnabled()
        await page.locator('#use-devices').check()
      }
      await page.locator('#step_button').click()
      await expect(page.locator('#status')).toContainText('ready',{timeout:8000})
    }
    await op.locator('nav [data-panel=contact]').click()
    const contact=op.frameLocator('iframe[src$="usercontact.html"]')
    for(let i=0;i<20;i++) {
      await contact.getByRole('button',{name:'Call',exact:true}).click({timeout:4000})
      await expect(robot.locator('#debug-peer')).toContainText('データ接続中')
      if (!i) {
        const videos=op.locator('article.received video')
        await expect(videos).toHaveCount(2)
        await expect.poll(()=>videos.evaluateAll(nodes=>nodes.every(v=>v.videoWidth>0))).toBe(true)
        await expect(op.locator('#audio-tracks audio')).toHaveCount(1)
        await expect.poll(()=>op.locator('#audio-tracks audio').evaluate(a=>a.readyState)).toBeGreaterThan(1)
        await robot.locator('#edit').click()
        const first=robot.locator('#outgoing-cameras article input[type=checkbox]').first()
        await first.uncheck()
        await expect(videos).toHaveCount(1)
        await first.check()
        await expect(videos).toHaveCount(2)
        await expect.poll(()=>videos.evaluateAll(nodes=>nodes.every(v=>v.videoWidth>0))).toBe(true)
        await robot.locator('#edit').click()
      }
      await contact.getByRole('button',{name:'Close',exact:true}).click({timeout:4000})
      await expect.poll(()=>live.hub.counts().calls).toBe(0)
      await expect(robot.locator('#debug-peer')).not.toContainText('データ接続中')
    }
    expect(external).toEqual([])
    expect(errors).toEqual([])
  } finally {
    await browser.close()
    live.hub.stop(); live.server.close(); bot.server.close();tls.dispose()
  }
})

test('LAN | separate v2 recipients, uninterrupted second call and restart without replay',async({playwright,channel})=>{
  test.setTimeout(60000)
  const {createServer}=await import('node:https')
  const {readFileSync}=await import('node:fs')
  const {WebSocketServer}=await import('ws')
  const tls=certificate(), origin='https://127.0.0.1:18445'
  const hosts=[], received=[], members=[]
  const robots=[{user:'front',robotId:'N2H',token:randomUUID()},{user:'back',robotId:'N3',token:randomUUID()}]
  const options={...tls,port:18445,origins:[origin],robotOrigins:robots.map((_,i)=>'http://127.0.0.1:'+(18450+i)),
    rooms:[{id:'reception',robots}]}
  let live=startServer(options)
  const browser=await playwright.chromium.launch({channel,args:['--ignore-certificate-errors-spki-list='+tls.pin]})
  async function start(url,user) {
    const p=await browser.newPage({locale:'ja-JP'})
    p.setDefaultTimeout(6000)
    await p.goto(url)
    if(user) {
      await p.locator('#myroomid').fill('reception')
      await p.locator('#myuserid').fill(user)
      await p.locator('#remoteuserid').fill('front;back')
    } else await expect(p.locator('#lan-server')).toHaveValue('127.0.0.1:18445')
    await p.locator('#step_button').click()
    await expect(p.locator('#status')).toContainText('ready')
    return p
  }
  const call=async(p,name,action='Call')=>{
    await p.locator('nav [data-panel=contact]').click()
    const row=p.frameLocator('iframe[src$="usercontact.html"]').locator('#accessible_list .input-group')
    await row.nth(name==='front'?0:1).getByRole('button',{name:action,exact:true}).click()
    await p.locator('#contact-panel .tool-close').click()
  }
  const control=async (p,name)=>{
    await p.locator('#control-toggle').click()
    const row=p.locator('.v2-controls > div').filter({hasText:'v2 · '+name+' '})
    await row.getByRole('button',{name:'接続',exact:true}).click()
    await expect(row).toContainText('操作可能')
    await p.locator('#control-panel .tool-close').click()
  }
  try {
    for (const [i,robot] of robots.entries()){
      const srv=createServer({cert:readFileSync(tls.cert),key:readFileSync(tls.key)})
      const gateway=new WebSocketServer({server:srv})
      gateway.on('connection',ws=>ws.on('message',raw=>{
        const m=JSON.parse(raw)
        if(m.type!=='session.open')return
        received.push([robot.robotId,m.to,m.from])
        members.push(m.memberId)
        ws.send(JSON.stringify({v:2,id:randomUUID(),type:'session.ready',from:robot.robotId,to:m.from,
          memberId:m.payload.robotMemberId,room:m.room,sessionId:m.sessionId,seq:1,timestamp:Date.now(),ttlMs:3000,
          replyTo:m.id,payload:{heartbeatMs:1000,timeoutMs:3000,dryRun:false,roomControlId:randomUUID()}}))
      }))
      hosts.push(srv.listen(18460+i,'127.0.0.1'))
      const site=robotSite({...robot,room:'reception',port:18450+i,server:'wss://127.0.0.1:18445/lan/v1',
        controlUrl:'wss://127.0.0.1:'+(18460+i)+'/v2/control'})
      hosts.push(site.server)
      await start(site.url)
    }
    const a=await start(origin,'alice'), b=await start(origin,'bob')
    await expect.poll(()=>hosts.filter((_,i)=>i%2===0).every(h=>h.listening)).toBe(true)
    await expect.poll(()=>live.hub.counts().publications).toBe(4)
    await call(a,'front')
    await call(a,'back')
    await call(b,'front')
    await expect.poll(()=>live.hub.counts().calls).toBe(3)
    await expect.poll(async()=>Promise.all((await browser.contexts().slice(0,2)).map(async c=>
      (await c.pages()[0].locator('#socket-status').textContent()).includes('open'))),{timeout:14000}).toEqual([true,true])
    await control(a,'front')
    await control(a,'back')
    await control(b,'front')
    expect(received).toEqual([['N2H','N2H','alice'],['N3','N3','alice'],['N2H','N2H','bob']])
    await call(a,'front','Close')
    await expect.poll(()=>live.hub.counts().calls).toBe(2)
    live.hub.stop()
    await new Promise(resolve=>live.server.close(resolve))
    live=startServer(options)
    await expect.poll(()=>live.hub.counts().publications,{timeout:15000}).toBe(4)
    expect(live.hub.counts().calls).toBe(0)
    expect(received.length).toBe(3)
    await call(a,'front')
    await control(a,'front')
    expect(members[3]).not.toEqual(members[0])
  } finally {
    await browser.close()
    hosts.forEach(h=>h.close())
    live.hub.stop();live.server.close();tls.dispose()
  }
})
