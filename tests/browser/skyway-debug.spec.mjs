import { readFileSync, readdirSync } from 'node:fs'
import { expect, test as base } from '@playwright/test'
import { createReceiver } from '../../scripts/p8/receiver.mjs'

const test = base.extend({
  receiver: async ({ baseURL }, use) => {
    const control = await createReceiver(baseURL)
    try { await use(control) } finally { await control.close() }
  },
})

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream'] }, permissions: ['microphone', 'camera'] })

// Playwright exchanges only signaling. No test service or STUN server is required.
async function describePeer(page, offer) {
  return page.evaluate(async offer => {
    const { pc } = window.link
    if (offer) await pc.setRemoteDescription(offer)
    await pc.setLocalDescription(offer ? await pc.createAnswer() : await pc.createOffer())
    while (pc.iceGatheringState !== 'complete') await new Promise(resolve => setTimeout(resolve, 20))
    return pc.localDescription.toJSON()
  }, offer)
}

for (const devices of [false, true]) {
  const source = devices ? 'virtual camera and microphone' : 'test pattern and tone'
  test('SkyWay debug | two windows with offline signaling, v1 control and ' + source,
    async ({ context, page, baseURL, receiver }) => verifyPair(context, page, baseURL, receiver, devices))
}

async function checkFourCameras(page) {
  const bar = page.locator('#splitter')
  const main = page.locator('#main .received')
  const sub = page.locator('#sub .received')
  const extra = (track, add) => page.evaluate(([track, add]) => window.link.extraVideo(add, track), [track, add])
  const move = async tile => {
    await tile.locator('.video-settings').click()
    await tile.locator('.promote').click()
  }
  const checkFit = async (width, height, ratio) => {
    await page.setViewportSize({ width, height })
    await expect(bar).toHaveAttribute('aria-valuenow', String(ratio))
    for (const pane of ['#main', '#sub']) {
      await expect.poll(() => page.locator(pane).evaluate(el =>
        el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    for (const video of await page.locator('#video-grid video').all()) {
      await expect(video).toBeInViewport({ ratio: 1 })
    }
  }
  await page.setViewportSize({ width: 853, height: 899 })
  for (const track of [1, 2, 3]) await extra(track, true)
  await expect(sub).toHaveCount(3)
  await checkFit(853, 899, 50)
  await checkFit(1707, 890, 66)
  await checkFit(390, 620, 40)
  await checkFit(853, 899, 50)
  await move(sub.first())
  await expect(main).toHaveCount(2)
  await expect(bar).toHaveAttribute('aria-valuenow', '66')
  await bar.press('ArrowUp')
  await move(main.last())
  await expect(sub).toHaveCount(3)
  await expect(bar).toHaveAttribute('aria-valuenow', '61')
  await bar.dblclick()
  await checkFit(853, 899, 50)

  // Removing an extra publication and resuming it while all remaining tiles
  // are in Sub must not turn sending back on.
  await extra(3, false)
  await expect(sub).toHaveCount(2)
  await expect(bar).toHaveAttribute('aria-valuenow', '66')
  await move(main)
  await expect(page.locator('#recipient')).toBeDisabled()
  await extra(3, true)
  await expect(sub).toHaveCount(4)
  await expect(main).toHaveCount(0)
  await expect(page.locator('#recipient')).toBeDisabled()
  await expect(page.locator('#recipient option:checked')).toHaveText('メインに相手なし')
  await page.locator('#saytext').fill('送信保留')
  await page.locator('#speech button').click()
  await expect(page.locator('#saytext')).toHaveValue('送信保留')
  await expect(page.locator('#activity')).toContainText('メインへ移動')
  await move(sub.filter({ hasText: 'カメラ 0' }))
  await expect(page.locator('#recipient option:checked')).toHaveText('Main · robot')
  await expect(page.locator('#saytext')).toHaveValue('送信保留')
  for (const track of [1, 2, 3]) await extra(track, false)
  await expect(sub).toHaveCount(0)
  await expect(bar).toBeHidden()
}

test('v2 | separate browser peers, approval, nod once, Close with bridge still open',
  async ({ context, page, baseURL }) => {
    const control = await createReceiver(baseURL, '/v2/control')
    try { await verifyPair(context, page, baseURL, control, false, true) }
    finally { await control.close() }
  })

test('v2 | resolve favorites and wheel slots after reconnect, cancel or execute once',
  async ({ context, page, baseURL }) => {
    const control = await createReceiver(baseURL, '/v2/control')
    try { await verifyPair(context, page, baseURL, {...control,catalog:true}, false, true) }
    finally { await control.close() }
  })

// Optional end-to-end run against the isolated control_v2_probe.py --browser fixture.
if (process.env.NINJUTSU_V2_LOOPBACK) test.describe('v2 ROS loopback', () => {
  const args = process.env.NINJUTSU_V2_LOOPBACK
  if (!/^\d{4,5} \d{4,5} TEST_MH_[0-9a-f]{32} trial_[0-9a-f]{32}$/.test(args)) throw Error('Invalid fixture')
  const [port,media,robotId,room] = args.split(' ')
  test.use({ignoreHTTPSErrors:true}) // one temporary localhost certificate
  test('browser to synthetic Unity and image_raw', async ({context,page,baseURL}) => {
    const control = {url:'wss://127.0.0.1:'+port+'/v2/control',media,robotId,room}
    await verifyPair(context,page,baseURL,control,false,true)
  })
})

function simulateGateway(control, commands) {
  const examples = JSON.parse(readFileSync('docs/protocol/v2/examples.json', 'utf8'))
  const trace = control.catalog ? examples.catalogTrace : examples.trace
  const pages = trace.filter(t=>t.type === 'catalog.page').map(t=>t.payload)
  control.server.on('connection', ws => {
    expect(ws.protocol).toBe('teleexistence.control.v2')
    let seq = 0, memberId
    ws.on('message', body => {
      const p = JSON.parse(body)
      commands.push(p.type)
      const reply = (type, payload, correlated = true) => ws.send(JSON.stringify({
        v:2, type, from:'MH1', to:'operator', room:p.room, memberId,
        id:crypto.randomUUID(), seq:++seq, timestamp:Date.now(), ttlMs:3000,
        sessionId:p.sessionId, replyTo:correlated ? p.id : undefined,
        payload:payload ?? trace.find(t => t.type === type).payload,
      }))
      switch (p.type) {
        case 'session.open':
          memberId = p.payload.robotMemberId
          if (control.catalog) {
            const generation = crypto.randomUUID()
            for (const page of pages) {
              page.catalogId = generation
              page.entries[0].entryId = crypto.randomUUID()
            }
          }
          reply('session.ready')
          const caps = trace.find(t=>t.type==='robot.capabilities').payload
          const advertised=control.catalog?[...caps.commands,'catalog.combine']:caps.commands
          reply('robot.capabilities', {...caps, commands:advertised, modes:['manual','semi-auto','auto']}, false)
          break
        case 'session.heartbeat': reply('session.alive',{}); break
        case 'control.acquire': case 'control.renew': reply('control.granted'); break
        case 'catalog.get':
          expect(control.catalog).toBe(true)
          reply('catalog.page',pages[p.payload.offset ?? 0])
          break
        case 'catalog.play':
          if(p.payload.additional){
            expect(p.payload).toEqual({catalogId:pages[0].catalogId,kind:'motion',entryId:pages[0].entries[0].entryId,
              speed:1,intensity:.9,delayMs:0,additional:[{kind:'action',entryId:pages[1].entries[0].entryId,
                speed:1.2,intensity:.8,delayMs:400}]})
          }else expect(p.payload).toEqual({catalogId:pages[1].catalogId,kind:'action',entryId:pages[1].entries[0].entryId})
          for (const r of trace.filter(t=>t.type==='command.result').slice(0,2)) reply(r.type,r.payload)
          break
        case 'gesture.play':
          expect(p.payload).toEqual({name:'nod'})
          for (const r of trace.filter(t => t.type === 'command.result')) reply(r.type,r.payload)
          break
      }
    })
  })
}

async function verifyPair(context, page, baseURL, control, devices, v2 = false) {
  test.setTimeout(control?.catalog?60000:40000)
  const assets = new URL('../../dist/assets/', import.meta.url)
  const chunks = readdirSync(assets).filter(file => file.endsWith('.js') &&
    /\bas SkyWayRoom\b/.test(readFileSync(new URL(file, assets), 'utf8')))
  expect(chunks).toHaveLength(1)
  const sdk = new URL('assets/' + chunks[0], baseURL).href
  const body = 'export {LocalAudioStream, LocalVideoStream} from "' + sdk + '?media";\n' +
    readFileSync(new URL('../p8/debug-sdk.mjs', import.meta.url), 'utf8')
  const errors = []
  const commands = []
  if (control.robotId) {
    await context.addInitScript(urls => {
      window.WebSocket = class extends WebSocket {
        constructor(address, protocol) {
          if (!urls.includes(address)) throw new Error('unexpected destination')
          super(address, protocol)
        }
      }
    }, [control.url,'wss://127.0.0.1:'+control.media+'/v2/media'])
  } else if (v2) {
    simulateGateway(control, commands)
    // Only replace TLS in this fixture. Use the native subprotocol negotiation and frames.
    await context.addInitScript(url => {
      window.WebSocket = class extends WebSocket {
        constructor(address, protocol) {
          if (address !== url.replace('ws:', 'wss:')) throw new Error('unexpected v2 URL')
          super(url, protocol)
        }
      }
    }, control.url)
  } else control.server.on('connection', ws => ws.on('message', body => {
    commands.push(body.toString())
    if (commands.length === 1) ws.send('chat=bridge-reply')
  }))
  if (!v2) await context.routeWebSocket(url => url.href !== control.url, socket => { errors.push('socket'); void socket.close() })
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url === sdk) return route.fulfill({ contentType: 'text/javascript', body })
    if (url.startsWith(baseURL)) return route.continue()
    errors.push('outside local site')
    return route.abort()
  })
  await context.addInitScript(() => { window.BroadcastChannel = undefined })
  const robot = await context.newPage()
  for (const [win, user, other] of [[page, 'operator', 'robot'], [robot, 'robot', 'operator']]) {
    win.on('pageerror', error => errors.push(error.message))
    const address = v2 ? control.url.replace('ws:', 'wss:') : control.url
    let bridge = win === robot ? '&websocketurl=' + encodeURIComponent(address) : ''
    const target = control.robotId ?? 'MH1'
    if (v2) bridge += '&controlProtocol=v2&' + (win === robot ? 'robotId='+target+'&operators=operator' : 'robots=robot%3D'+target)
    if (control.robotId && win === robot) bridge += '&mediaProtocol=v2&cameraIds=front&streaming2local=true'
    await win.goto('kagebunshin.html#skyway-' + user + '?myroomid=' + (control.room ?? 'trial') + '&myuserid=' + user + '&remoteuserid=' + other + bridge)
    await expect(win).toHaveURL(new URL('kagebunshin.html', baseURL).href)
    await expect(win.locator('#connection-mode')).toHaveValue('skyway')
    await expect(win.locator('#webrtc_topology')).toHaveValue('p2p')
    await expect(win.locator('#allow-turn')).toBeChecked()
    if (devices) {
      await win.locator('#settingModal summary').click()
      await win.locator('#allow-turn').uncheck()
    }
    await expect(win.locator('#test-media')).toBeChecked()
    await expect(win.locator('#wsockautoconnect')).not.toBeChecked()
    await win.locator('#step_button').click()
    await expect(win.locator('#feedback')).toContainText('API Key')
    await win.locator('#appId').fill('00000000-0000-4000-8000-000000000001')
    await win.locator('#apiKey').fill('fake-debug-key')
    if (control.robotId && win === robot) {
      await win.locator('#local_mediastream_socket_port').evaluate((el,value)=>{ el.value = value }, control.media)
    }
    if (devices && win === robot) {
      await win.locator('#devices_button').click()
      await expect(win.locator('#local_cameras input').first()).toBeChecked()
      await win.locator('#use-devices').check()
      await expect(win.locator('#test-media')).not.toBeChecked()
    }
    await win.locator('#step_button').click()
    await expect(win.locator('#status')).toContainText('ready')
    expect(await win.evaluate(() => window.testTurnPolicy)).toBe(devices ? 'disable' : 'enable')
    await expect(win.locator('#debug-peer')).toContainText('入室待ち')
    await expect(win.locator('#idle')).toBeVisible()
    await expect(win.locator('#video-grid article')).toHaveCount(0)
    if (v2) await expect(win.locator('#saytext')).toBeHidden()
    else await expect(win.locator('#saytext')).toBeVisible()
    await expect(win.locator('#debug-monitor')).toBeHidden()
    await expect(win.locator('#audio-panel')).toBeHidden()
    await expect(win.locator('#bridge')).toBeHidden()
    await win.locator('#debug-toggle').click()
    expect(await win.evaluate(() => JSON.stringify(localStorage))).not.toContain('fake-debug-key')
  }

  const answer = await describePeer(robot, await describePeer(page))
  await page.evaluate(answer => window.link.pc.setRemoteDescription(answer), answer)
  const info = await Promise.all([page, robot].map(async win => {
    await win.waitForFunction(() => window.link.channel.readyState === 'open')
    return win.evaluate(() => window.link.snapshot())
  }))
  await robot.evaluate(snapshot => window.link.announce(snapshot), info[0])
  await page.evaluate(snapshot => window.link.announce(snapshot), info[1])
  await expect(page.locator('#debug-call')).toHaveText('Close')
  await robot.evaluate(() => window.link.incoming())

  if (v2) {
    await robot.locator('#websocketbutton').click()
    await expect(robot.locator('#socket-status')).toContainText('open')
    if (control.robotId) {
      await robot.locator('#capture-toggle').click()
      const inputs = robot.locator('#stream-options input')
      await expect(inputs).toHaveCount(2)
      await inputs.nth(1).uncheck()
      await robot.locator('#stream').click()
      await expect(robot.locator('#stream-badge')).toBeVisible()
    }
    const panel = page.locator('#control-panel .v2-controls')
    await expect(page.locator('.v2-controls')).toHaveCount(1)
    await expect(panel).toBeHidden()
    await expect(robot.locator('.v2-controls')).toBeHidden()
    const stage = page.locator('#stage')
    const before = await stage.boundingBox()
    await page.locator('#control-toggle').click()
    await expect(panel).toBeVisible()
    expect(await stage.boundingBox()).toEqual(before)
    const btn = name => panel.getByRole('button', {name, exact:true})
    await btn('接続').click({timeout:6000})
    if (control.catalog) {
      const dialog = page.getByRole('dialog',{name:'動作の管理'})
      const play = dialog.getByRole('button',{name:'実行',exact:true})
      await page.locator('#teleop').check()
      await btn('動作を管理 · 0').click()
      const transfer=page.getByRole('dialog',{name:'動作設定のJSON'})
      await dialog.getByText('動作設定のJSON').click()
      const profile={format:'ninjutsu.actions',version:1,robot:'MH1',environment:'N2H.reception',
        wheel:Array(32).fill(null),sets:[],favorites:[{kind:'action',label:'handsup'}]}
      const upload=async data=>transfer.locator('input[type=file]').setInputFiles({
        name:'actions.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))
      })
      profile.sets.push({name:'受付',steps:[
        {kind:'motion',label:'nod',speed:1,intensity:.9,delayMs:0},
        {kind:'action',label:'handsup',speed:1.2,intensity:.8,delayMs:400}
      ]})
      profile.wheel[28]={kind:'set',label:'受付',alias:'挨拶'}
      await upload({...profile,environment:'N2H.hall'})
      await expect(transfer.getByRole('status')).toContainText('環境が異なります')
      await upload(profile)
      await transfer.getByText('この環境に取り込む',{exact:true}).click()
      await transfer.getByText('閉じる',{exact:true}).click()
      await expect(dialog).toContainText('登録 1件')
      await dialog.getByLabel('動作の種類').selectOption('saved')
      await expect(dialog.getByLabel('動作一覧')).toContainText('handsup')
      await dialog.getByLabel('動作一覧').selectOption({index:0})
      await dialog.getByRole('button',{name:'登録解除'}).click()
      await dialog.getByLabel('動作の種類').selectOption('all')
      expect(commands).not.toContain('catalog.play')
      await dialog.getByPlaceholder('動作名を検索').fill('hands')
      await dialog.getByLabel('動作一覧').selectOption({index:0})
      await expect(dialog.getByRole('button',{name:'実行'})).toBeDisabled()
      await dialog.getByRole('button',{name:'登録',exact:true}).click()
      await dialog.getByRole('button',{name:'閉じる'}).click()
      await expect(btn('動作を管理 · 1')).toBeVisible()
      await expect(panel.locator('button').filter({hasText:/[★☆]|handsup/})).toHaveCount(0)
      expect(commands).not.toContain('catalog.play')
      await btn('切断').click()
      await btn('接続').click()
      await btn('動作を管理 · 1').click()
      await dialog.getByLabel('動作の種類').selectOption('saved')
      await dialog.getByLabel('動作一覧').selectOption({index:0})
      await expect(play).toBeDisabled()
      await dialog.getByRole('button',{name:'閉じる'}).click()
      await btn('操作権を申請').click()
      await btn('動作を管理 · 1').click()
      await dialog.getByLabel('動作の種類').selectOption('saved')
      await dialog.getByLabel('動作一覧').selectOption({index:0})
      await play.click()
      await expect(dialog).toContainText('handsup · sent / OK')
      await dialog.getByRole('button',{name:'登録解除'}).click()
      await dialog.getByRole('button',{name:'閉じる'}).click()
      await expect(btn('動作を管理 · 0')).toBeVisible()
      await page.locator('#control-toggle').click()
      await expect(panel).toBeHidden()
      expect(await stage.boundingBox()).toEqual(before)
      expect(commands.filter(c=>c==='catalog.play')).toHaveLength(1)
      const video = page.locator('#main article.received video').first()
      const wheel = page.getByRole('dialog',{name:'動作ホイール',exact:true})
      const editor = page.getByRole('dialog',{name:'動作ホイールの編集'})
      const open = async () => {
        await video.click({button:'right'})
        await expect(wheel).toBeVisible()
      }
      await open()
      await wheel.getByText('カスタム',{exact:true}).first().click()
      await wheel.getByRole('button',{name:'割り当てを編集'}).click()
      await expect(editor.getByRole('button',{name:'カスタム'})).toHaveAttribute('aria-pressed','true')
      await editor.locator('[data-slot="2"]').click()
      await editor.getByLabel('ホイール候補の検索').fill('handsup')
      await editor.getByLabel('ホイールの表示名').fill('挙手')
      await editor.getByText('この方向に割り当て').click()
      await expect(editor.locator('[data-slot]')).toHaveCount(16)
      await editor.locator('[data-slot="10"]').click()
      await expect(editor.locator('strong')).toContainText('外周 右')
      await editor.getByLabel('ホイール候補の検索').fill('受付')
      await editor.getByLabel('ホイールの表示名').fill('ご案内')
      await editor.getByText('この方向に割り当て').click()
      await editor.getByRole('button',{name:'保存',exact:true}).click()
      await open()
      await expect(wheel.locator('[data-slot="2"]')).toHaveAttribute('aria-label','内周 右 ・ 挙手')
      await expect(wheel.locator('[data-slot="10"]')).toHaveAttribute('aria-label','外周 右 ・ ご案内')
      await page.keyboard.press('Escape')
      await open()
      await page.keyboard.press('1') // unassigned
      await expect(wheel).toBeHidden()
      const rect = await video.boundingBox()
      const x = rect.x+rect.width/2, y = rect.y+rect.height/2
      await page.mouse.move(x,y)
      await page.mouse.down({button:'right'})
      await page.mouse.move(x+130,y)
      await page.mouse.move(x,y)
      await page.mouse.up({button:'right'})
      await expect(wheel).toBeHidden()
      expect(commands.filter(c=>c==='catalog.play')).toHaveLength(1)
      await page.mouse.down({button:'right'})
      await page.mouse.move(x+130,y)
      await page.mouse.up({button:'right'})
      await expect.poll(()=>commands.filter(c=>c==='catalog.play').length).toBe(2)
      await open()
      await expect(wheel.locator('[data-slot="4"]')).toHaveAttribute('aria-label','内周 下 ・ 挨拶')
      await expect(wheel.locator('[data-slot="4"]')).toHaveAttribute('aria-disabled','false')
      await page.keyboard.press('5')
      await expect.poll(()=>commands.filter(c=>c==='catalog.play').length).toBe(3)
      await expect(panel).toContainText('nod · sent / OK')
      await page.mouse.move(x,y)
      await page.mouse.down({button:'right'})
      const dial=await wheel.locator('.wheel-ring').boundingBox()
      const move=r=>page.mouse.move(dial.x+dial.width*(.5+r/480),dial.y+dial.height/2)
      await move(112)
      await expect(wheel.locator('.active')).toHaveAttribute('data-slot','2')
      await move(198)
      await expect(wheel.locator('.active')).toHaveAttribute('data-slot','10')
      await page.mouse.up({button:'right'})
      await expect.poll(()=>commands.filter(c=>c==='catalog.play').length).toBe(4)
      await open()
      await page.keyboard.press('Shift+Digit3')
      await expect.poll(()=>commands.filter(c=>c==='catalog.play').length).toBe(5)
      await open()
      await wheel.locator('[data-slot="10"]').click()
      await expect.poll(()=>commands.filter(c=>c==='catalog.play').length).toBe(6)
      expect(errors).toEqual([])
      return
    }
    await btn('操作権を申請').click({timeout:6000})
    await expect(btn('操作権を返却')).toBeVisible({timeout:6000})
    await expect(btn('nod')).toHaveCount(0)
    await expect(btn('半自動')).toBeVisible()
    await expect(btn('manual')).toHaveCount(0)
    await page.locator('#control-toggle').click()
    await page.locator('#option-toggle').click()
    await page.frameLocator('iframe[src$="option.html"]').locator('[data-gesture=nodding]').click()
    await expect(panel).toContainText('sent / OK')
    await robot.locator('#debug-call').click()
    if (control.robotId) {
      await expect(robot.locator('#socket-status')).toContainText('open')
      await expect(robot.locator('.v2-controls')).toBeHidden()
    } else {
      await expect.poll(() => commands.includes('bridge.detached')).toBe(true)
      expect(commands.filter(c => c === 'gesture.play')).toHaveLength(1)
      expect(control.server.clients.size).toBe(1)
    }
    expect(errors).toEqual([])
    return
  }

  // Check actual audio after turning it back on. The SDK restores a different
  // track than the one exposed during mute, without a new Room publication.
  await page.locator('#audio-toggle').click()
  const mic = page.locator('#audio-tracks input[type=checkbox]')
  await mic.uncheck()
  await expect(page.locator('#debug-tone')).toBeDisabled()
  await mic.check()
  await expect(page.locator('#debug-tone')).toBeEnabled()
  await page.locator('#audio-panel .tool-close').click()

  for (const [sender, receiver] of [[page, robot], [robot, page]]) {
    await expect(receiver.locator('#debug-peer')).toContainText('データ接続中')
    await expect(receiver.locator('#debug-streams')).toContainText('映像 1 ／ 音声 1')
    const video = receiver.locator('article.received video')
    await expect.poll(() => video.evaluate(v => v.videoWidth)).toBeGreaterThan(0)
    await expect(receiver.locator('#tracks audio')).toHaveJSProperty('muted', true)
    if (devices && sender === robot) {
      await expect(sender.locator('#debug-tone')).toBeHidden()
    } else {
      await expect(video).toHaveJSProperty('videoWidth', 640)
      await receiver.locator('#audio-toggle').click()
      await expect(receiver.locator('#audio-panel')).toBeVisible()
      await sender.locator('#debug-tone').click()
      await expect.poll(() => receiver.locator('meter[aria-label="受信音量"]').evaluate(m => m.value),
        { intervals: [50, 50] }).toBeGreaterThan(.01)
      await receiver.locator('#audio-panel .tool-close').click()
      await expect(receiver.locator('#audio-panel')).toBeHidden()
      await expect(receiver.locator('#audio-panel meter')).toHaveJSProperty('value', 0)
      await expect(receiver.locator('#tracks audio')).toHaveJSProperty('muted', true)
    }
    const message = sender === page ? '操作テスト' : 'ロボットからの応答'
    await expect(sender.locator('#recipient option:checked')).toHaveText(sender === page ? 'Main · robot' : 'Main · operator')
    await sender.locator('#saytext').fill(message)
    await sender.locator('#speech button').click()
    await expect(receiver.locator('#debug-trace')).toContainText(message)
    await expect(receiver.locator('#relay-counts')).toHaveText('受信 1 件 ／ WebSocket 送信 0 件')
  }
  await page.bringToFront()
  const monitor = page.locator('#network-stats')
  await expect(monitor).toContainText(devices ? 'TURN 不許可' : 'TURN 許可')
  await expect(monitor.locator('.peer-name')).toHaveText('robot')
  await expect(monitor.locator('.route.direct')).toHaveCount(2, { timeout: 10000 })
  await expect(monitor.locator('.track-fps')).toHaveCount(2)
  await expect(monitor).toContainText(/\d+\.\d FPS/)
  await expect(monitor).toContainText(/\d (?:k|M)?bps/)
  await expect(monitor).toContainText(/RTT [\d.]+ ms/)
  await expect(monitor).toContainText(/損失 [\d.]+%/)
  if (devices) {
    await page.locator('#settings').click()
    await expect(page.locator('#allow-turn')).not.toBeChecked()
    await page.locator('#language').selectOption('en')
    await expect(page.locator('#settingModal')).toContainText('Allow TURN relay')
    await page.locator('#resume').click()
    await expect(monitor).toContainText('Streams 3/8 · TURN disabled')
    await expect(monitor).toContainText('P2P · Direct')
    await expect(monitor).toContainText('Loss')
    await expect(page.locator('#audio-toggle')).toHaveAccessibleName('Audio')
    await page.locator('#settings').click()
    await page.locator('#language').selectOption('ja')
    await page.locator('#resume').click()
  }
  await page.setViewportSize({ width: 940, height: 900 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(page.locator('#debug-trace')).toBeInViewport()
  await expect(page.locator('article.received video')).toBeInViewport()
  await page.locator('#debug-toggle').click()
  await expect(page.locator('#debug-monitor')).toBeHidden()
  await expect(page.locator('#identity')).toBeHidden()
  await expect(page.locator('#debug-call')).toBeHidden()
  await expect(page.locator('#bridge')).toBeHidden()
  await expect(page.locator('#session-head')).toHaveCount(0)
  const layout = await page.evaluate(() => {
    const bar = document.querySelector('#navbar').getBoundingClientRect()
    const stage = document.querySelector('#video-grid').getBoundingClientRect()
    return { height: bar.height, gap: stage.top - bar.bottom, bottom: innerHeight - stage.bottom }
  })
  expect(layout.height).toBeLessThan(54)
  expect(layout.gap).toBe(0)
  expect(layout.bottom).toBe(0)
  const remoteBox = await page.locator('article.received video').boundingBox()
  await page.locator('#debug-toggle').click()
  await expect(page.locator('#debug-monitor #identity')).toHaveText('operator / trial')
  expect(await page.locator('article.received video').boundingBox()).toEqual(remoteBox)
  await page.locator('#debug-monitor .tool-close').click()
  await expect(page.locator('#audio-tracks')).toBeHidden()
  if (!devices) await checkFourCameras(page)
  await page.setViewportSize({ width: 1707, height: 890 })
  await expect(page.locator('#sub article')).toHaveCount(0)
  await expect(page.locator('#splitter')).toBeHidden()
  await page.evaluate(() => window.link.extraVideo(true))
  await expect(page.locator('#sub .received')).toHaveCount(1)
  await page.locator('#splitter').press('Home')
  await expect(page.locator('#main article.received .frame canvas')).toHaveJSProperty('width', 0)
  for (const pane of ['#main', '#sub']) {
    const tile = page.locator(pane + ' .video-track')
    const video = tile.locator('video')
    const caption = tile.locator('.video-caption')
    await page.mouse.move(1, 1)
    await expect(caption).toHaveCSS('opacity', '0')
    await video.hover()
    await expect(caption).toHaveCSS('opacity', '1')
    const box = await video.boundingBox()
    const gear = await tile.locator('.video-settings').boundingBox()
    expect(gear.x - box.x).toBeGreaterThan(0)
    expect(box.x + box.width - (gear.x + gear.width)).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width - (gear.x + gear.width)).toBeLessThan(10)
    expect(gear.y - box.y).toBeGreaterThanOrEqual(0)
    expect(gear.y - box.y).toBeLessThan(10)
    expect(box.width / box.height).toBeCloseTo(16 / 9, 2)
    await tile.locator('.video-settings').click()
    await page.keyboard.press('Escape')
  }
  await page.locator('#splitter').dblclick()
  await expect(page.locator('#main article.received')).toHaveCount(1)
  await expect(page.locator('#sub .video-track')).toHaveCount(1)
  await page.locator('#sub .video-settings').click()
  await page.locator('#sub .promote').click()
  await expect(page.locator('#main article')).toHaveCount(2)
  await page.locator('#main .video-settings').last().click()
  await page.locator('#main dialog[open]').getByText('上へ').click()
  await expect(page.locator('#main strong').first()).toContainText('カメラ 1')
  await page.locator('#main .video-settings').first().click()
  await page.locator('#main .promote').first().click()
  await page.evaluate(() => window.link.extraVideo(false))
  await expect(page.locator('#sub article')).toHaveCount(0)
  await page.setViewportSize({ width: 620, height: 780 })
  const remote = page.locator('#main article.received')
  await remote.locator('.video-settings').click()
  await expect(remote.locator('.tile-settings')).toBeInViewport({ ratio: 1 })
  await expect(remote.locator('.tile-settings input[type=checkbox]')).toHaveCount(0)
  await expect(page.locator('#sub .tile-settings')).toBeHidden()
  await page.keyboard.press('Escape')
  await remote.locator('.video-settings').click()
  await remote.locator('.promote').click()
  await expect(page.locator('#recipient option:checked')).toHaveText('メインに相手なし')
  await expect(page.locator('#activity')).toContainText('メインへ移動')
  await page.locator('#saytext').fill('保留')
  await page.locator('#speech button').click()
  await expect(page.locator('#activity')).toContainText('メインへ移動')
  await expect(page.locator('#saytext')).toHaveValue('保留')
  const sub = page.locator('#sub .received')
  await page.evaluate(() => window.link.toggleRemoteVideo())
  await expect.poll(() => sub.locator('img').evaluate(el => el.naturalWidth)).toBeGreaterThan(0)
  await expect(sub.locator('strong')).toContainText('robot · 音声のみ')
  await expect(page.locator('#recipient option:checked')).toHaveText('メインに相手なし')
  await expect(page.locator('#tracks audio')).toHaveCount(1)
  await sub.locator('.video-settings').click()
  await sub.locator('.promote').click()
  await expect(page.locator('#recipient')).toHaveValue('main')
  await expect(page.locator('#main .sound-only')).toHaveCount(1)
  await expect(page.locator('#activity')).toBeHidden()
  await page.evaluate(() => window.link.toggleRemoteVideo())
  await expect(remote.locator('video')).toBeVisible()
  await expect(page.locator('#tracks audio')).toHaveCount(1)
  await expect(page.locator('#recipient option:checked')).toHaveText('Main · robot')
  // A settings click must never generate a delayed teleoperation event.
  await page.waitForTimeout(350)
  await expect(robot.locator('#debug-count')).toHaveText('受信 1 件')
  await page.locator('#control-toggle').click()
  await expect(page.locator('#drive-recipient option:checked')).toHaveText('Main · robot')
  await page.locator('[data-mode=manual]').click()
  await page.locator('#control-toggle').click()
  await page.locator('article.received video').click()
  await expect(robot.locator('#debug-count')).toHaveText('受信 4 件')
  await expect(robot.locator('#debug-trace')).toContainText('clickevent')
  expect(control.server.clients.size).toBe(0)
  await robot.locator('#websocketbutton').click()
  await expect(robot.locator('#socket-status')).toContainText('open')
  await page.locator('#saytext').fill('new command')
  await page.locator('#speech button').click()
  await expect.poll(() => commands).toEqual(['tts={"tts": "new command"}'])
  await expect(robot.locator('#relay-counts')).toHaveText('受信 5 件 ／ WebSocket 送信 1 件')
  await expect(page.frameLocator('iframe[src$="usercontact.html"]').locator('#chatresult')).toContainText('bridge-reply')
  await page.locator('#contact-panel .tool-close').click()
  await page.locator('#debug-toggle').click()
  await expect(page.locator('#debug-trace')).toContainText('bridge-reply')
  if (!devices) {
    await page.locator('#debug-toggle').click()
    const move = xRatio => robot.evaluate(xRatio => window.link.channel.send(JSON.stringify({
      v: 1, id: crypto.randomUUID(), type: 'direct', to: 'operator', from: 'robot', room: 'trial', ts: Date.now(),
      body: 'drawoncanvas=' + JSON.stringify({ user: 'robot',
        points: [
          { trackID: 0, id: 'a', label: '人', xRatio, yRatio: .96, behaviorlist: [{ id: 'greet.seq', label: '挨拶' }] },
          { trackID: 0, id: 'b', label: '箱', xRatio: .15, yRatio: .4 },
          { trackID: 1, id: 'c', label: '別カメラ', xRatio: .2, yRatio: .7 },
        ],
        tracks: [{ track: 0, behaviorlist: [{ id: 'turn.seq', label: '見回す' }] }],
      }),
    })), xRatio)
    await move(.99)
    const list = remote.locator('.point-actions')
    const summary = list.locator('summary')
    await expect(list.locator('span')).toHaveText('箱')
    await expect(list).not.toContainText('別カメラ')
    await summary.click()
    const action = list.getByRole('button', { name: '挨拶' })
    await action.focus()
    const start = (await action.boundingBox()).x
    await move(.76)
    await expect.poll(async () => (await action.boundingBox()).x).toBeLessThan(start)
    await expect(action).toBeFocused()
    await action.click()
    await remote.locator('.track-actions summary').click()
    await remote.getByRole('button', { name: '見回す' }).click()
    await page.waitForTimeout(350)
    await expect.poll(() => commands.length).toBe(3)
    expect(commands.slice(1).map(body => JSON.parse(body).selectbehaivorevent)).toEqual([
      { remotepeerid: 'robot', trackid: 0, pointid: 'a', behaviordata: 'greet.seq' },
      { remotepeerid: 'robot', trackid: 0, pointid: '', behaviordata: 'turn.seq' },
    ])
  }
  await checkRequestFailure(page, robot, control, commands, devices)
  await robot.locator('#websocketbutton').click()
  await robot.locator('#debug-call').click()
  for (const win of [page, robot]) {
    await expect(win.locator('#debug-call')).toHaveText('Call')
    await expect(win.locator('article.received')).toHaveCount(0)
    await expect(win.locator('#video-grid video')).toHaveCount(0)
    await expect(win.locator('#idle')).toBeVisible()
    await expect(win.locator('#saytext')).toBeVisible()
    await win.locator('#leave').click()
    await expect(win.locator('#setupModal')).toBeVisible()
  }
  expect(errors).toEqual([])
}

async function checkRequestFailure(page, robot, control, commands, discard) {
  const [client] = control.server.clients
  const before = commands.slice()
  client.send('request={"description":"受付","selectobjs":[{"label":"応答","id":"go","type":"input"}]}')
  const draft = page.locator('#response input')
  await draft.fill('東口 "A"')
  client.terminate()
  await expect(robot.locator('#socket-status')).toContainText('closed')
  await page.locator('#response').getByRole('button', { name: '応答' }).click()
  const failure = page.locator('#request-failures')
  await expect(failure).toContainText('robot · 制御WebSocketが切断されています。')
  await expect(failure).toContainText('東口 "A"')
  await expect(failure.locator('.retry')).toBeDisabled()
  await robot.locator('#websocketbutton').click()
  await expect(failure.locator('.retry')).toBeEnabled()
  await expect(robot.locator('#debug-trace')).not.toContainText('someoneanswered=')
  expect(commands).toEqual(before)
  await failure.locator(discard ? '.discard' : '.retry').click()
  await expect(page.locator('#request')).toBeHidden()
  if (!discard) {
    const reply = 'answerrequest=' + JSON.stringify({ selectdata: 'go', inputvalue: '東口 "A"' })
    await expect(robot.locator('#debug-trace')).toContainText('someoneanswered=' + reply)
    await expect.poll(() => commands).toEqual([...before, reply])
  } else {
    await expect(robot.locator('#debug-trace')).not.toContainText('someoneanswered=')
    expect(commands).toEqual(before)
  }
}
