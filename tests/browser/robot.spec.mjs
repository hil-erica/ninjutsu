import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { createReceiver } from '../../scripts/p8/receiver.mjs'
import { legacyOperator, openRobot } from '../p8/robot.mjs'

test.describe.configure({ timeout: 45000 })
// Grant only an isolated Chrome process with virtual devices access to its own local ICE candidates.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream'] }, permissions: ['microphone', 'camera'] })

const click = { remotepeerid: 'robot', trackid: 0, width: 640, height: 360, x: 320, y: 90 }
const bodies = lines => lines.map(line => JSON.parse(line).body)

test('P8 T01/T05 | Pages robot counts accepted messages before optional control connection', async ({ page, baseURL }) => {
  const robot = await openRobot(page, baseURL, 'robot', { manualTrial: true })
  try {
    const old = legacyOperator()
    const counts = page.locator('#relay-counts')
    await expect(counts).toHaveText('受信 0 件 ／ WebSocket 送信 0 件')
    await old.call('robot', robot)
    await expect.poll(robot.listeners).toBe(1)
    await robot.deliver(await old.operate('say', 'sample'))
    await robot.deliver(await old.operate('teleopeModeSelected', 'manual'))
    await expect(counts).toHaveText('受信 3 件 ／ WebSocket 送信 0 件')
    expect(robot.sockets).toHaveLength(0)
    await page.locator('#websocketbutton').click()
    await expect(page.locator('#socket-status')).toContainText('open')
    const first = await old.operate('say', 'only this')
    await robot.deliver(first)
    await expect.poll(() => robot.frames).toEqual(bodies(first))
    await expect(counts).toHaveText('受信 4 件 ／ WebSocket 送信 1 件')
    await robot.deliver(await old.close('robot'))
    await robot.deliver(await old.operate('say', 'after close'))
    await expect(page.locator('#relay-status')).toHaveText('中継停止中')
    expect(robot.frames).toEqual(bodies(first))
    await expect(counts).toHaveText('受信 4 件 ／ WebSocket 送信 1 件')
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
    await page.getByText('✖', { exact: true }).click()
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
    const frames = n => page.locator('#tracks video').evaluate(async (video, count) => {
      for (let i = 0; i < count; i++) await new Promise(resolve => video.requestVideoFrameCallback(resolve))
    }, n)
    const record = page.locator('#record')
    const stream = page.locator('#stream')
    await page.locator('#stream-options input').check()
    await record.click()
    await frames(24)
    await record.click()
    const file = page.locator('#downloads a')
    await expect(file).toHaveAttribute('download', 'robot_0.webm')
    const data = await file.evaluate(async link => [...new Uint8Array(await (await fetch(link.href)).arrayBuffer())])
    expect(client).toBeUndefined()
    expect(chunks).toHaveLength(0)
    await stream.click()
    await expect(page.locator('#stream-options')).toContainText('配信中', { timeout: 14000 })
    await frames(34)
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
      ['data', undefined, 'p2p'], ['local_audio', 0, 'p2p'], ['localVideo_0', 0, 'p2p'],
    ])
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats()))
      .filter(s => s.bytes > 0).map(s => s.kind).sort()).toEqual(['audio', 'video'])
    const [red, green, blue] = await page.evaluate(() => window.p8.firstFrame())
    expect(green).toBeGreaterThan(180)
    expect(Math.max(red, blue)).toBeLessThan(60)
    const camera = page.locator('article.video-track input[type=checkbox]')
    await camera.uncheck()
    await expect(camera).toBeEnabled()
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats())).map(s => s.kind)).toEqual(['audio'])
    await camera.check()
    await expect(camera).toBeEnabled()
    await expect.poll(async () => (await page.evaluate(() => window.p8.stats())).filter(s => s.bytes > 0)).toHaveLength(2)
    await page.locator('#leave').click()
    await expect(page.locator('#setupModal')).toBeVisible()
    expect(robot.frames).toEqual([])
  } finally { await robot.dispose() }
})
