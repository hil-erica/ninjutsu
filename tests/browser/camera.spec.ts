import { expect, test, type Page } from '@playwright/test'

const entry = 'kagebunshin.html?mode=local&myuserid=op&myroomid=preview'
const counts = (page: Page) => page.evaluate(() => {
  const tracks = (window as unknown as { cameras: MediaStreamTrack[] }).cameras
  return [tracks.length, tracks.filter(item => item.readyState === 'live').length]
})

test.beforeEach(async ({ page, context, baseURL }) => {
  await context.route('**/*', route => route.request().url().startsWith(baseURL!) ? route.continue() : route.abort())
  await context.routeWebSocket(/.*/, socket => socket.close())
  await page.addInitScript(() => {
    const cameras: MediaStreamTrack[] = []
    Object.assign(window, { cameras })
    const devices = navigator.mediaDevices
    Object.defineProperty(devices, 'enumerateDevices', { value: async () =>
      (location.hash === '#seven' ? [...'ABCDEFG'] : [...'ABCDE']).map(label => ({ kind: 'videoinput', label, deviceId: label })) })
    Object.defineProperty(devices, 'getUserMedia', { value: async (constraints: MediaStreamConstraints) => {
      if (!constraints.video || constraints.audio) throw new Error('Expected a video-only preview')
      const camera = (constraints.video as { deviceId: { exact: string } }).deviceId.exact
      Object.assign(window, { lastHeight: (constraints.video as MediaTrackConstraints).height })
      const canvas = document.createElement('canvas')
      canvas.width = 320
      canvas.height = 180
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(10)
      const track = stream.getVideoTracks()[0]!
      cameras.push(track)
      const index = camera.charCodeAt(0) - 65
      const timer = setInterval(() => {
        if (track.readyState === 'ended') { clearInterval(timer); return }
        ctx.fillStyle = ['#11645d','#385b90','#7d4a7c','#ac6426','#253847','#2c6500','#8e293f'][index]!
        ctx.fillRect(0, 0, 320, 180)
        ctx.fillStyle = 'white'
        ctx.font = '42px sans-serif'
        ctx.fillText(camera, 140, 108)
      }, 60)
      if (location.hash === '#pending') await new Promise(resolve => setTimeout(resolve, 500))
      return stream
    } })
  })
})

test('SkyWay | reject nine publications before opening the mic or joining, P2P and SFU', async ({ page }) => {
  await page.goto(entry + '#seven')
  await page.locator('#connection-mode').selectOption('skyway')
  await page.locator('#appId').fill('test-only')
  await page.locator('#apiKey').fill('test-only')
  await page.locator('#devices_button').click()
  await expect.poll(() => counts(page)).toEqual([7, 7])
  await expect(page.locator('#device-choice')).toBeHidden()
  await expect(page.locator('#webrtc_topology')).toHaveValue('p2p')
  await page.locator('#step_button').click()
  await expect(page.locator('#feedback')).toContainText('最大 8 本です。現在の選択は 9 本')
  await page.locator('#webrtc_topology').selectOption('sfu')
  await page.locator('#language').selectOption('en')
  await page.locator('#step_button').click()
  await expect(page.locator('#feedback')).toContainText('Up to 8 streams including control data. Your selection needs 9.')
  await expect(page.locator('#setupModal')).toBeVisible()
  expect(await counts(page)).toEqual([7, 7])
})

test('Camera strip | changing resolution updates the previews and Ready keeps those tracks', async ({ page }) => {
  await page.goto(entry)
  await page.locator('#camera_resolution').selectOption('360')
  await page.locator('#devices_button').click()
  await expect.poll(() => counts(page)).toEqual([5, 5])
  await page.locator('#camera_resolution').selectOption('720')
  await expect.poll(() => counts(page)).toEqual([10, 5])
  expect(await page.evaluate(() => Reflect.get(window, 'lastHeight'))).toMatchObject({ ideal: 720 })
  await page.locator('#use-devices').check()
  await page.locator('#mic_list').selectOption('none')
  await page.locator('#step_button').click()
  await expect(page.locator('#setupModal')).toBeHidden()
  expect(await counts(page)).toEqual([10, 5])
  await page.locator('#leave').click()
  await expect.poll(() => counts(page)).toEqual([10, 0])
})

test('Camera strip | live previews, drag, both buttons, language, Ready order and Back', async ({ page }) => {
  await page.setViewportSize({ width: 940, height: 1050 })
  await page.goto(entry)
  expect(await counts(page)).toEqual([0, 0])
  await page.locator('#devices_button').click()
  const strip = page.locator('#local_cameras')
  const labels = strip.locator('label')
  const cards = strip.locator('.camera')
  const videos = strip.locator('video')
  await expect(videos).toHaveCount(5)
  await expect.poll(() => videos.evaluateAll(nodes => nodes.every(node => {
    const player = node as HTMLVideoElement
    return player.muted && player.videoWidth > 0 && !player.paused
  }))).toBe(true)
  await expect(page.locator('#use-devices')).not.toBeChecked()
  await expect(page.locator('#tracks video')).toHaveCount(0)
  await strip.scrollIntoViewIfNeeded()
  await expect(cards.first().getByText('← 左へ')).toBeDisabled()
  await expect(cards.last().getByText('右へ →')).toBeDisabled()
  await videos.nth(0).dragTo(videos.nth(2))
  await expect(labels).toHaveText(['B', 'C', 'A', 'D', 'E'])
  await cards.nth(0).getByText('右へ →').click()
  await expect(labels).toHaveText(['C', 'B', 'A', 'D', 'E'])
  await cards.nth(2).getByText('← 左へ').click()
  await expect(labels).toHaveText(['C', 'A', 'B', 'D', 'E'])
  await page.locator('#language').selectOption('en')
  await expect(cards.first().getByText('← Move left')).toBeDisabled()
  await expect(cards.first().getByText('Move right →')).toBeEnabled()
  await expect(labels).toHaveText(['C', 'A', 'B', 'D', 'E'])
  expect(await counts(page)).toEqual([5, 5])
  await strip.locator('input').nth(3).uncheck()
  await strip.locator('input').nth(4).uncheck()
  expect(await counts(page)).toEqual([5, 3])
  await page.locator('#use-devices').check()
  await page.locator('#mic_list').selectOption('none')
  await page.locator('#step_button').click()
  await expect(page.locator('#video-grid video')).toHaveCount(0)
  await expect(page.locator('#idle')).toBeVisible()
  await page.locator('#edit').click()
  const previews = page.locator('#outgoing-cameras')
  await expect(previews.locator('strong')).toHaveText([
    'Me · Camera 0 · C', 'Me · Camera 1 · A', 'Me · Camera 2 · B',
  ])
  await expect(previews.locator('article').first()).toContainText('Recording index 2')
  await expect.poll(() => previews.locator('video').first().evaluate(node => (node as HTMLVideoElement).videoWidth)).toBeGreaterThan(0)
  expect(await counts(page)).toEqual([5, 3])
  await page.locator('#reconfigure').click()
  await expect.poll(() => videos.first().evaluate(node => (node as HTMLVideoElement).videoWidth)).toBeGreaterThan(0)
  await page.locator('#resume').click()
  expect(await counts(page)).toEqual([5, 3])
  await page.locator('#leave').click()
  await expect.poll(() => counts(page)).toEqual([5, 0])
  await page.reload()
  await page.locator('#devices_button').click()
  await expect(labels).toHaveText(['C', 'A', 'B', 'D', 'E'])
  await expect(strip.locator('input:checked')).toHaveCount(3)
})

test('Camera strip | one row on narrow screens, drag scrolls at edge, Escape cancels', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto(entry)
  await page.locator('#devices_button').click()
  const strip = page.locator('#local_cameras')
  await strip.scrollIntoViewIfNeeded()
  await expect(strip.locator('video')).toHaveCount(5)
  const layout = await strip.evaluate(el => ({
    rows: new Set(Array.from(el.children, c => c.getBoundingClientRect().top)).size,
    scrollable: el.scrollWidth > el.clientWidth,
    overflow: [document.documentElement, el.closest('.sheet-body')!].some(n => n.scrollWidth > n.clientWidth + 1),
  }))
  expect(layout).toEqual({ rows: 1, scrollable: true, overflow: false })
  const box = (await strip.boundingBox())!
  const moveToEnd = async () => {
    await page.mouse.move(box.x + 85, box.y + 60)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 10, box.y + 60, { steps: 5 })
    await expect.poll(() => strip.evaluate(el => el.scrollLeft)).toBeGreaterThan(500)
  }
  await moveToEnd()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(strip.locator('label')).toHaveText(['A', 'B', 'C', 'D', 'E'])
  await strip.evaluate(el => { el.scrollLeft = 0 })
  await moveToEnd()
  await expect(strip.locator('.drop-target label')).toHaveText('E')
  await page.mouse.up()
  await expect(strip.locator('label')).toHaveText(['B', 'C', 'D', 'E', 'A'])
  expect(await counts(page)).toEqual([5, 5])
})

test.describe('Camera overlay on touch screens', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 860 } })

  test('a tap opens settings even after resizing or expanding a video', async ({ page }) => {
    await page.goto(entry)
    await page.locator('#devices_button').click()
    await expect.poll(() => counts(page)).toEqual([5, 5])
    await page.locator('#use-devices').check()
    await page.locator('#mic_list').selectOption('none')
    await page.locator('#step_button').click()
    await page.evaluate(() => {
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 640
        canvas.height = 360
        const stream = canvas.captureStream(10)
        canvas.getContext('2d')!.fillRect(0, 0, 640, 360)
        return stream
      } })
    })
    await page.locator('#share-screen').tap()
    await page.frameLocator('iframe[src$="sharingscreen.html"]').locator('#getDisplayMediaBotton').tap()
    await page.locator('#share-panel .tool-close').tap()
    const main = page.locator('#main')
    const gear = main.locator('.video-settings')
    const caption = main.locator('.video-caption')
    await expect(caption).toHaveCSS('opacity', '1')
    await gear.tap()
    await main.locator('input[type=range]').fill('30')
    await main.getByRole('button', { name: '拡大' }).tap()
    await expect(main.locator('article')).toHaveClass(/expanded/)
    await expect(caption).toHaveCSS('opacity', '1')
    const picture = (await main.locator('video').boundingBox())!
    const bounds = (await gear.boundingBox())!
    expect(picture.width).toBeCloseTo(390 * .3, 0)
    expect(bounds.x).toBeGreaterThan(picture.x)
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(picture.x + picture.width)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(picture.y + picture.height)
    await gear.tap()
    await main.getByRole('button', { name: '元に戻す' }).tap()
    await expect(main.locator('article')).not.toHaveClass(/expanded/)
  })
})

test('Camera strip | late camera grants cannot continue capturing after Ready', async ({ page }) => {
  await page.goto(entry + '#pending')
  await page.locator('#devices_button').click()
  await expect.poll(() => counts(page)).toEqual([5, 5])
  await page.locator('#step_button').click()
  await expect(page.locator('#setupModal')).toBeHidden()
  await expect.poll(() => counts(page)).toEqual([5, 0])
  await expect(page.locator('#tracks video')).toHaveCount(0)
})
