import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { createReceiver } from '../../scripts/p8/receiver.mjs'
import { legacyOperator, openRobot } from '../p8/robot.mjs'

test.describe.configure({ timeout: 45000 })
// Grant only an isolated Chrome process with virtual devices access to its own local ICE candidates.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream'] }, permissions: ['microphone', 'camera'] })

const click = { remotepeerid: 'robot', trackid: 0, width: 640, height: 360, x: 320, y: 90 }
const bodies = lines => lines.map(line => JSON.parse(line).body)

test('Legacy chat opens automatically and only the named member is forced out', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { media: true })
  try {
    const old = legacyOperator()
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    old.env.page.publishData('chat=forcelogout=robot2')
    await robot.deliver(old.take())
    await expect(page.locator('#setupModal')).toBeHidden()
    await expect(page.locator('#contact-panel')).toBeHidden()
    old.env.page.sendData('robot', 'chat=hello')
    await robot.deliver(old.take())
    const chat = page.frameLocator('iframe[src$="usercontact.html"]').locator('#chatresult')
    await expect(chat).toBeVisible()
    await expect(chat).toContainText('hello')
    await page.locator('#edit').click()
    const camera = await page.locator('#outgoing-cameras video').evaluateHandle(v => v.srcObject.getVideoTracks()[0])
    await page.locator('#settings').click()
    await page.locator('#answerRequestBehavorSelect').uncheck()
    await page.locator('#step_button').click()
    expect(await camera.evaluate(t => t.readyState)).toBe('live')
    expect(await robot.listeners()).toBe(1)
    await page.locator('#lock').click()
    old.env.page.publishData('chat=forcelogout=robot')
    await robot.deliver(old.take())
    await expect(page.locator('#feedback')).toContainText('強制退出')
    await expect(page.locator('#setupModal')).toBeVisible()
    await expect(page.locator('#screen-lock')).toBeHidden()
    expect(await camera.evaluate(t => t.readyState)).toBe('ended')
    await expect.poll(() => robot.sockets[0].readyState).toBe(3)
    await expect.poll(robot.listeners).toBe(0)
    expect(robot.frames).toEqual(['chat=forcelogout=robot2', 'chat=hello', 'chat=forcelogout=robot'])
  } finally { await robot.dispose() }
})

test('Local debug requests and answers stay on the local control socket', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot')
  try {
    await robot.incoming('first-call')
    const request = 'request={"description":"test","selectobjs":[{"id":"a","label":"test reply"}]}'
    await page.locator('#saytext').fill('debug=' + request)
    await page.locator('#speech button').click()
    await page.locator('#request').getByRole('button', { name: 'test reply' }).click()
    await expect.poll(() => robot.frames).toEqual([request, 'answerrequest={"selectdata":"a"}'])
    await expect(page.locator('#request')).toBeHidden()
    expect(await robot.received()).toEqual([])
  } finally { await robot.dispose() }
})

test('Live layout | Main targets only visible peers, including tiles without a camera', async ({ page, baseURL }) => {
  const client = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    await client.incoming('first-call')
    await expect(page.locator('#main .sound-only strong')).toContainText('operator')
    await page.evaluate(() => window.p8.secondPeer())
    await expect(page.locator('#sub .sound-only strong')).toContainText('second')
    const recipients = page.locator('#recipient')
    const sentTo = async () => (await client.received()).map(line => JSON.parse(line).to)
    const send = async () => {
      await page.locator('#saytext').fill('hello')
      await page.locator('#speech button').click()
    }
    await send()
    await expect.poll(sentTo).toEqual(['operator'])
    await page.locator('#sub .video-settings').click()
    await page.locator('#sub .promote').click()
    await expect(recipients.locator('option:checked')).toHaveText('Main (2) · operator, second')
    await send()
    await expect.poll(sentTo).toEqual(['operator', 'operator', 'second'])
    await recipients.selectOption({ label: 'second' })
    await send()
    await recipients.selectOption('*')
    await send()
    await expect.poll(sentTo).toEqual(['operator', 'operator', 'second', 'second', '*'])
    await page.locator('#main .video-settings').first().click()
    await page.locator('#main dialog[open] .promote').click()
    await expect(recipients.locator('option:checked')).toHaveText('Main · second')
    await send()
    await expect.poll(sentTo).toEqual(['operator', 'operator', 'second', 'second', '*', 'second'])
    expect(client.sockets).toHaveLength(0)
  } finally { await client.dispose() }
})

test('Local shared screen requires both switches, respects Main and never broadcasts', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 360
      canvas.getContext('2d').fillRect(0, 0, 640, 360)
      return canvas.captureStream(1)
    } })
  })
  const client = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    await client.incoming('first-call')
    await page.evaluate(() => window.p8.secondPeer())
    await expect(page.locator('#sub .sound-only')).toHaveCount(1)
    const startStop = async () => {
      await page.locator('#share-screen').click()
      await page.frameLocator('#share-panel iframe').locator('#getDisplayMediaBotton').click()
      await page.locator('#share-panel .tool-close').click()
    }
    await startStop()
    const card = page.locator('article:has(.share-operation)')
    const gear = card.locator('.video-settings')
    const preview = card.locator('video')
    const enabled = card.locator('.share-operation')
    const recipients = page.locator('#recipient')
    const messages = async () => (await client.received()).map(line => JSON.parse(line))
    const sentTo = async () => (await messages()).map(packet => packet.to)
    await gear.click()
    await expect(enabled).not.toBeChecked()
    await expect(card.locator('.share-recipients')).toHaveText('送信先 · operator')
    await enabled.check()
    await page.keyboard.press('Escape')
    await preview.click()
    await page.waitForTimeout(360)
    expect(await sentTo()).toEqual([])
    await page.locator('#control-toggle').click()
    await page.locator('#teleop').check()
    await page.locator('#control-toggle').click()
    await recipients.selectOption('*')
    await preview.click()
    await expect.poll(sentTo).toEqual(['operator'])
    const [first] = await messages()
    expect(first.type).toBe('direct')
    expect(JSON.parse(first.body).clickevent).toMatchObject({ remotepeerid: 'robot', trackid: -1 })
    await expect(card.locator('.pointer-mark')).toBeVisible()
    await page.locator('#sub .sound-only .video-settings').click()
    await page.locator('#sub .sound-only .promote').click()
    await expect(card.locator('.share-recipients')).toHaveText('送信先 · operator, second')
    await preview.dblclick()
    await expect.poll(sentTo).toEqual(['operator', 'operator', 'second'])
    expect(JSON.parse((await messages())[1].body).dblclickevent.trackid).toBe(-1)
    await recipients.selectOption({ label: 'second' })
    await preview.click()
    await expect.poll(sentTo).toEqual(['operator', 'operator', 'second', 'second'])
    await preview.click()
    await recipients.selectOption({ label: 'operator' })
    await page.waitForTimeout(360)
    expect(await sentTo()).toEqual(['operator', 'operator', 'second', 'second'])
    await gear.click()
    await enabled.uncheck()
    await page.keyboard.press('Escape')
    await preview.click()
    await page.waitForTimeout(360)
    expect(await sentTo()).toHaveLength(4)
    await gear.click()
    await enabled.check()
    await page.keyboard.press('Escape')
    await preview.click()
    await page.mouse.down()
    await expect.poll(async () => (await messages()).at(-1).body).toContain('dragevent')
    await page.mouse.up()
    await expect.poll(async () => (await messages()).at(-1).body).toContain('dragendevent')
    for (const packet of (await messages()).slice(4)) {
      expect(packet.to).toBe('operator')
      expect(packet.type).toBe('direct')
    }
    await startStop()
    await expect(card).toHaveCount(0)
    await startStop()
    await expect(enabled).not.toBeChecked()
  } finally { await client.dispose() }
})

test('Command badge follows selected peers and shows mixed last sent states', async ({ page, baseURL }) => {
  const client = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    await client.incoming('first-call')
    await page.evaluate(() => window.p8.secondPeer())
    await page.locator('#sub .video-settings').click()
    await page.locator('#sub .promote').click()
    await page.locator('#control-toggle').click()
    const badge = page.locator('#command-badge')
    await expect(badge).toBeHidden()
    await page.locator('[data-mode=manual]').click()
    await page.locator('#face').selectOption('positive')
    await expect(badge).toHaveText('M·+')
    await page.locator('#drive-recipient').selectOption({ label: 'second' })
    await page.locator('[data-mode=auto]').click()
    await expect(badge).toHaveText('A·+')
    await page.locator('#drive-recipient').selectOption('main')
    await expect(badge).toHaveText('≠·+')
    await expect(page.locator('#command-details > div')).toHaveText(['送信先混在 · ポジティブ', 'operator手動 · ポジティブ', 'second自律 · ポジティブ'])
    await expect(page.locator('#command-status')).toContainText('実機状態未確認')
  } finally { await client.dispose() }
})

test('Live microphone swap keeps video and publications and restores previous input on error', async ({ page, baseURL }) => {
  const client = await openRobot(page, baseURL, 'robot', { manualTrial: true, media: true })
  try {
    await client.incoming('first-call')
    await page.locator('#audio-toggle').click()
    const tracks = () => page.evaluate(() => Object.fromEntries(window.p8.tracks()))
    const before = await tracks()
    const mic = page.locator('#live-mic')
    const apply = page.locator('#apply-mic')
    await expect(apply).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(mic).toHaveValue('a0')
    await mic.selectOption('a1')
    await page.locator('#live-echo').selectOption('on')
    await apply.click()
    await expect(page.locator('#mic-result')).toContainText('適用しました')
    await expect.poll(async () => (await tracks()).audio).not.toBe(before.audio)
    const current = await tracks()
    expect(current.video).toBe(before.video)
    expect(await page.evaluate(() => window.lastAudioRequest)).toMatchObject({ deviceId: { exact: 'a1' }, echoCancellation: true })
    await page.evaluate(() => { window.p8.failMic = true })
    await mic.selectOption('a0')
    await apply.click()
    await expect(page.locator('#mic-result')).toContainText('変更できません')
    await expect(mic).toHaveValue('a1')
    expect(await tracks()).toEqual(current)
    expect(await page.evaluate(() => window.p8.published.length)).toBe(3)
    await expect(page.locator('#audio-tracks input')).toBeChecked()
    expect(client.errors).toEqual([])
  } finally { await client.dispose() }
})

test('P8 T01/T05 | Pages robot counts accepted messages before optional control connection', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    const old = legacyOperator()
    await page.locator('#debug-toggle').click()
    await expect(page.locator('#network-stats')).toContainText('TURN 許可')
    await expect(page.locator('#debug-trace')).toBeHidden()
    await expect(page.locator('#debug-clear')).toBeHidden()
    await page.locator('#debug-toggle').click()
    await expect(page.locator('#network-stats')).toBeEmpty()
    await expect(page.locator('#bridge')).toBeHidden()
    await expect(page.locator('#relay-indicator')).toBeHidden()
    const counts = page.locator('#relay-counts')
    await expect(counts).toHaveText('受信 0 件 ／ WebSocket 送信 0 件')
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    await robot.deliver(await old.operate('say', 'sample'))
    await robot.deliver(await old.operate('teleopeModeSelected', 'manual'))
    await expect(counts).toHaveText('受信 3 件 ／ WebSocket 送信 0 件')
    expect(robot.sockets).toHaveLength(0)
    await page.locator('#debug-toggle').click()
    await expect(page.locator('#debug-monitor #bridge')).toBeVisible()
    await page.locator('#websocketbutton').click()
    await expect(page.locator('#socket-status')).toContainText('open')
    await page.locator('#debug-toggle').click()
    await expect(page.locator('#bridge')).toBeHidden()
    await expect(page.locator('#relay-indicator')).toBeVisible()
    const first = await old.operate('say', 'only this')
    await robot.deliver(first)
    await expect.poll(() => robot.frames).toEqual(bodies(first))
    await expect(counts).toHaveText('受信 4 件 ／ WebSocket 送信 1 件')
    await robot.deliver(await old.close('robot'))
    await robot.deliver(await old.operate('say', 'after close'))
    await expect(page.locator('#relay-status')).toHaveText('中継停止中')
    await expect(page.locator('#relay-indicator')).toBeHidden()
    expect(robot.frames).toEqual(bodies(first))
    await expect(counts).toHaveText('受信 4 件 ／ WebSocket 送信 1 件')
  } finally { await robot.dispose() }
})

test('Audio processing modes and notification sink follow the selected devices', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices
    const support = devices.getSupportedConstraints()
    devices.getSupportedConstraints = () => ({ ...support, echoCancellationType: true })
    window.alertOutputs = []
    HTMLMediaElement.prototype.setSinkId = async function (sink) { this.testSink = sink }
    HTMLMediaElement.prototype.play = async function () {
      if (this.src.includes('/sounds/')) window.alertOutputs.push(this.testSink)
    }
  })
  const robot = await openRobot(page, baseURL, 'robot', { manualTrial: true, media: true })
  try {
    await page.locator('#audio-toggle').click()
    await expect(page.locator('#live-echo option')).toHaveText(['なし', 'システム', 'ブラウザ'])
    await page.locator('#live-echo').selectOption('browser')
    await page.locator('#apply-mic').click()
    await expect(page.locator('#mic-result')).toContainText('適用しました')
    expect(await page.evaluate(() => window.lastAudioRequest)).toMatchObject({ echoCancellation: true, echoCancellationType: 'browser' })
    const old = legacyOperator()
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    old.env.page.publishData('request=' + JSON.stringify({ selectobjs: [{ id: 'a', label: 'yes' }] }))
    await robot.deliver(old.take())
    await page.locator('#response button.btn-primary').click()
    await expect.poll(() => page.evaluate(() => window.alertOutputs)).toEqual(['speaker1', 'speaker1'])
  } finally { await robot.dispose() }
})

test('T11 | queued request alert preserves the current draft and the original deadline', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    const old = legacyOperator()
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    await page.evaluate(() => {
      window.alertSounds = []
      HTMLMediaElement.prototype.play = async function () {
        window.alertSounds.push(decodeURIComponent(this.src.split('/').pop()))
      }
    })
    const request = async data => {
      old.env.page.publishData('request=' + JSON.stringify(data))
      await robot.deliver(old.take())
    }
    await request({ description: 'first', timeout: 30, selectobjs: [
      { id: 'a', type: 'input', infolevel: 'danger', label: 'confirm' },
      { id: 'b', label: 'skip', infolevel: 'warning' },
    ] })
    const submit = page.locator('#response button.btn-danger')
    await expect(submit).toBeDisabled()
    await expect(page.locator('#response button.btn-warning')).toBeEnabled()
    const draft = page.locator('#response input')
    await draft.fill('  ')
    await expect(submit).toBeDisabled()
    await draft.fill('許可')
    await expect(submit).toBeEnabled()
    await expect(page.locator('#response')).toContainText(/残り \d+ 秒/)
    await request({ description: 'second', inputobjs: [{ id: 'note' }] })
    const alert = page.getByRole('alertdialog')
    await expect(alert).toContainText('operator')
    await alert.getByRole('button', { name: 'OK' }).click()
    await expect(page.locator('#request-queue')).toContainText('1 件')
    await expect(draft).toHaveValue('許可')
    expect(await robot.received()).toEqual([])
    expect(await page.evaluate(() => window.alertSounds)).toContain('警告音2.mp3')
    await submit.click()
    await expect(page.locator('#request-title')).toContainText('second')
    await expect(page.locator('#request-queue')).toBeHidden()
    await expect.poll(async () => bodies(await robot.received())).toEqual(['answerrequest={"selectdata":"a","inputvalue":"許可"}'])
    await page.locator('#response .btn-outline-secondary').click()
    await expect(page.locator('#request')).toBeHidden()
  } finally { await robot.dispose() }
})

test('P8 T02/T05/T16 | legacy operator, actual data channel, new robot and control socket', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL)
  try {
    const old = legacyOperator()
    const point = () => old.operate('click', click)
    await robot.deliver(await point())
    expect(await old.call('robot', robot)).toBe(true)
    await expect.poll(robot.listeners).toBe(1)
    const first = await point()
    await robot.deliver(first)
    await expect.poll(() => robot.frames).toEqual(bodies(first))
    await robot.deliver(await old.close('robot'))
    await expect.poll(robot.listeners).toBe(0)
    await robot.deliver(await point())

    // The unmodified legacy code retains the subscription and therefore cannot re-signal a fresh call.
    expect(await old.call('robot', robot)).toBe(false)
    await robot.incoming('sub-pub-0')
    await robot.deliver(await point())
    expect(await robot.listeners()).toBe(0)

    await page.locator('nav [data-panel=contact]').click()
    const contact = page.frameLocator('iframe[src$="usercontact.html"]')
    await contact.getByRole('button', { name: 'Call' }).click()
    await expect.poll(robot.listeners).toBe(1)
    const next = await point()
    await robot.deliver(next)
    await expect.poll(() => robot.frames).toEqual(bodies([...first, ...next]))
    const commands = [...await old.operate('teleopeModeSelected', 'manual'), ...await old.operate('say', '確認')]
    await robot.deliver(commands)
    await expect.poll(() => robot.frames).toEqual(bodies([...first, ...next, ...commands]))

    const reply = 'extension=  値=a=b\r\n'
    robot.sockets[0].send(reply)
    await expect.poll(robot.received).toHaveLength(1)
    await old.receive('robot', (await robot.received())[0])
    expect(old.control.sent).toEqual([reply])
    await contact.getByRole('button', { name: 'Close' }).click()
    await expect.poll(robot.listeners).toBe(0)
    await expect.poll(robot.received).toHaveLength(2)
    await old.receive('robot', (await robot.received())[1])
    expect(old.env.connections).toEqual([['robot', 'disconnect']])
    await robot.deliver(await point())
    expect(robot.frames).toHaveLength(5)
    expect(await page.evaluate(() => window.p8.inbound)).toEqual(await page.evaluate(() => window.p8.releases))
    await page.locator('#contact-panel .tool-close').click()
    await page.locator('#leave').click()
    await expect.poll(() => robot.sockets[0].readyState).toBe(3)
  } finally { await robot.dispose() }
})

test('P8 T16 | robot-initiated Call, twenty Close cycles and legacy operator re-entry', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { auto: true })
  try {
    const old = legacyOperator()
    const status = page.locator('#relay-status')
    await expect(status).toHaveText('中継停止中')
    await page.locator('nav [data-panel=contact]').click()
    const contact = page.frameLocator('iframe[src$="usercontact.html"]')
    const expected = []
    for (let i = 0; i < 20; i++) {
      await contact.getByRole('button', { name: 'Call' }).click()
      await expect(status).toContainText('operator')
      if (i === 0) expect(await old.call('robot', robot)).toBe(true)
      const lines = await old.operate('say', '許可 ' + i)
      await robot.deliver(lines)
      expected.push(...bodies(lines))
      await expect.poll(() => robot.frames).toHaveLength(i + 1)
      await contact.getByRole('button', { name: 'Close' }).click()
      await expect(status).toHaveText('中継停止中')
      await robot.deliver(await old.operate('say', '切断後 ' + i))
    }
    const state = await page.evaluate(() => ({
      incoming: window.p8.inbound, releases: window.p8.releases, listeners: window.p8.listeners,
    }))
    expect(state.incoming).toHaveLength(20)
    expect(state.releases).toEqual(state.incoming)
    expect(state.listeners).toBe(0)
    await expect.poll(robot.received).toHaveLength(20)
    expect(bodies(await robot.received())).toEqual(Array(20).fill('communication=close'))
    expect(robot.frames).toEqual(expected)
    await page.evaluate(() => window.p8.depart())
    await expect(contact.locator('#accessible_list')).toContainText('未入室')
    await page.evaluate(() => window.p8.rejoin())
    const fresh = legacyOperator()
    await robot.deliver(await fresh.operate('say', 'before new Call'))
    await expect(status).toHaveText('中継停止中')
    expect(await fresh.call('robot', robot)).toBe(true)
    await expect(status).toContainText('operator')
    const final = await fresh.operate('say', 'rejoined')
    await robot.deliver(final)
    await expect.poll(() => robot.frames).toEqual([...expected, ...bodies(final)])
    await page.evaluate(() => window.p8.closeRoom())
    await expect(status).toHaveText('中継停止中')
    await expect(page.locator('#socket-status')).toContainText('closed')
    await expect(page.locator('#websocketbutton')).toBeDisabled()
    await expect.poll(() => robot.sockets[0].readyState).toBe(3)
  } finally { await robot.dispose() }
})

test('P8 T05/T06 | Close received while signaling is interrupted must survive recovery', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL)
  try {
    const old = legacyOperator()
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    await page.evaluate(() => window.p8.interrupt())
    await expect(page.locator('#status')).toContainText('recovering')
    await robot.deliver(await old.operate('say', 'during interruption'))
    old.env.page.sendData('B', 'communication=close')
    await robot.deliver(old.take())
    expect(await robot.listeners()).toBe(1)
    await robot.deliver(await old.close('robot'))
    await page.evaluate(() => window.p8.resume())
    await expect(page.locator('#status')).toContainText('ready')
    await robot.deliver(await old.operate('say', 'after close'))
    expect(await robot.listeners()).toBe(0)
    expect(robot.frames).toEqual([])
  } finally { await robot.dispose() }
})

test('P8 T07/T11 | one legacy operator, two robot pages and two distinct receivers', async ({ page, context, baseURL }) => {
  const a = await openRobot(page, baseURL)
  let b
  try {
    b = await openRobot(await context.newPage(), baseURL, 'B')
    const old = legacyOperator()
    expect(await old.call('robot', a)).toBe(true)
    expect(await old.call('B', b)).toBe(true)
    const sendBoth = async lines => {
      await Promise.all([a.deliver(lines), b.deliver(lines)])
      return bodies(lines)
    }
    const clicked = await sendBoth(await old.operate('click', click))
    const mode = await sendBoth(await old.operate('teleopeModeSelected', 'manual'))
    const direct = await sendBoth(await old.operate('sendChatMessage', { to: 'robot', text: '個別' }))
    await expect.poll(() => a.frames).toEqual([...clicked, ...mode, ...direct])
    await expect.poll(() => b.frames).toEqual([...clicked, ...mode])
    expect(JSON.parse(b.frames[0]).clickevent.remotepeerid).toBe('robot')

    const request = 'request={"description":"選択","selectobjs":[{"id":"hello","label":"挨拶"}]}'
    a.sockets[0].send(request)
    await expect.poll(a.received).toHaveLength(1)
    await old.receive('robot', (await a.received())[0])
    expect(old.control.sent).toEqual([request])
    old.env.page.selectBehavior({ getAttribute: () => 'hello', hasAttribute: () => false })
    const reply = await sendBoth(old.take())
    expect(reply).toEqual(['answerrequest={"selectdata":"hello"}'])
    await expect.poll(a.received).toHaveLength(2)
    expect(bodies(await a.received())[1]).toBe('someoneanswered=' + reply[0])
    await sendBoth(await old.close('robot'))
    await expect.poll(a.listeners).toBe(0)
    const remaining = await sendBoth(await old.operate('say', 'B'))
    await expect.poll(() => b.frames).toEqual([...clicked, ...mode, ...remaining])
    expect(a.frames).toEqual([...clicked, ...mode, ...direct, ...reply])
    expect(await b.received()).toEqual([])
    await b.page.evaluate(() => window.p8.depart())
    await expect.poll(b.listeners).toBe(0)
    await b.deliver(await old.operate('say', 'after leaving'))
    expect(b.frames).toEqual([...clicked, ...mode, ...remaining])
  } finally { await Promise.all([a.dispose(), b?.dispose()]) }
})

test('P8 T06 | socket interruption, real ten-second retry, manual stop and no replay', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { auto: true })
  try {
    const old = legacyOperator()
    await old.call('robot', robot)
    await page.locator('#debug-toggle').click()
    const status = page.locator('#socket-status')
    const say = async text => {
      const lines = await old.operate('say', text)
      await robot.deliver(lines)
      return bodies(lines)[0]
    }
    const first = await say('first')
    await expect.poll(() => robot.frames).toEqual([first])
    const closed = Date.now()
    robot.sockets[0].terminate()
    await expect(status).toContainText('retrying')
    await say('lost')
    await expect(status).toContainText('open', { timeout: 15000 })
    expect(Date.now() - closed).toBeGreaterThanOrEqual(9900)
    expect(robot.sockets).toHaveLength(2)
    const second = await say('second')
    await expect.poll(() => robot.frames).toEqual([first, second])
    await page.locator('#websocketbutton').click()
    await expect(status).toContainText('closed')
    await say('stopped')
    await new Promise(resolve => setTimeout(resolve, 10500))
    expect(robot.sockets).toHaveLength(2)
    expect(robot.frames).toEqual([first, second])
    await page.locator('#websocketbutton').click()
    await expect(status).toContainText('open')
    const third = await say('third')
    await expect.poll(() => robot.frames).toEqual([first, second, third])
  } finally { await robot.dispose() }
})

for (const vp9 of [false, true]) {
  const profile = vp9 ? 'vp9' : 'default'
  test('P8 T12/T13 | recording and streaming with audio, ' + profile, async ({ page, baseURL }, testInfo) => {
    await verifyMedia(page, baseURL, testInfo, vp9)
  })
}

async function verifyMedia(page, baseURL, testInfo, vp9) {
  const target = await createReceiver(baseURL, '/')
  const chunks = []
  let client
  let robot
  target.server.on('connection', socket => {
    client = socket
    socket.on('message', (data, binary) => chunks.push({ data, binary }))
  })
  try {
    robot = await openRobot(page, baseURL, 'robot', { media: true, streamURL: target.url, vp9 })
    await page.locator('#edit').click()
    const frames = n => page.locator('#outgoing-cameras video').evaluate(async (video, count) => {
      for (let i = 0; i < count; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
    }, n)
    await page.locator('#capture-toggle').click()
    const record = page.locator('#record')
    const stream = page.locator('#stream')
    await expect(page.locator('#stream-options input')).toBeChecked()
    const changeMic = async id => {
      await page.locator('#audio-toggle').click()
      await page.locator('#live-mic').selectOption(id)
      await page.locator('#apply-mic').click()
      await expect(page.locator('#mic-result')).toContainText('適用しました')
      await page.locator('#audio-panel .tool-close').click()
    }
    await record.click()
    await frames(12)
    await changeMic('a1')
    await frames(12)
    await record.click()
    const file = page.locator('#downloads a')
    await expect(file).toHaveAttribute('download', 'robot_0.webm')
    const data = await file.evaluate(async link => [...new Uint8Array(await (await fetch(link.href)).arrayBuffer())])
    expect(client).toBeUndefined()
    expect(chunks).toHaveLength(0)
    await stream.click()
    await expect(page.locator('#stream-options')).toContainText('配信中', { timeout: 14000 })
    await frames(17)
    await changeMic('a0')
    await frames(17)
    await page.locator('#stream-options input').uncheck()
    await expect.poll(() => client?.readyState).toBe(3)
    const total = chunks.length
    await frames(5)
    expect(chunks.length).toEqual(total)
    expect(total).toBeGreaterThan(3)
    expect(chunks.every(chunk => chunk.binary)).toBe(true)
    const bytes = Buffer.concat(chunks.map(c => c.data))
    expect([...bytes.subarray(0, 4)]).toEqual([26, 69, 223, 163])
    expect(data.slice(0, 4)).toEqual([26, 69, 223, 163])
    await stream.click()
    expect(robot.frames).toEqual([])
    // Only generated video and oscillator samples. Never record real devices or users here.
    await writeFile(testInfo.outputPath('recording.webm'), Buffer.from(data))
    await writeFile(testInfo.outputPath(vp9 ? 'stream-vp9.webm' : 'stream-default.webm'), bytes)
  } finally { await Promise.all([robot?.dispose(), target.close()]) }
}

test('P8 T08 | synthetic robot camera and microphone cross real local peer connections', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { media: true })
  try {
    const pubs = await page.evaluate(() => window.p8.published)
    expect(pubs.map(p => [p.label, p.track, p.type])).toEqual([
      ['local_audio', 0, 'p2p'], ['localVideo_0', 0, 'p2p'], ['data', undefined, 'p2p'],
    ])
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats()))
      .filter(s => s.bytes > 0).map(s => s.kind).sort()).toEqual(['audio', 'video'])
    const [red, green, blue] = await page.evaluate(() => window.p8.firstFrame())
    expect(green).toBeGreaterThan(180)
    expect(Math.max(red, blue)).toBeLessThan(60)
    await expect(page.locator('#audio-tracks')).toBeHidden()
    await page.locator('#audio-toggle').click()
    const mic = page.locator('#audio-tracks input[type=checkbox]')
    await mic.uncheck()
    await expect.poll(() => page.evaluate(() => window.p8.micEnabled())).toBe(false)
    await mic.check()
    await expect(mic).toBeEnabled()
    await page.locator('#audio-panel .tool-close').click()
    await expect(page.locator('#audio-panel')).toBeHidden()
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats())).filter(s => s.bytes > 0)).toHaveLength(2)
    await expect.poll(() => page.evaluate(() => window.p8.micEnabled())).toBe(true)
    expect(await page.evaluate(() => window.p8.published)).toHaveLength(3)
    await page.locator('#edit').click()
    const camera = page.locator('#outgoing-cameras input[type=checkbox]')
    await camera.uncheck()
    await expect(camera).toBeEnabled()
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats())).map(s => s.kind)).toEqual(['audio'])
    await camera.check()
    await expect(camera).toBeEnabled()
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats())).filter(s => s.bytes > 0)).toHaveLength(2)
    await page.keyboard.press('Escape')
    await page.locator('#leave').click()
    await expect(page.locator('#setupModal')).toBeVisible()
    expect(robot.frames).toEqual([])
  } finally { await robot.dispose() }
})
