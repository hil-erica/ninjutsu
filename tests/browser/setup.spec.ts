import { expect, test } from '@playwright/test'

const entry = 'kagebunshin.html'
const query = '?appid=sample-app&apikey=sample%2Bkey%3D&myuserid=小林&myroomid=demo&remoteuserid=robot1,robot2&capturesize=720'

test.beforeEach(async ({ context, page, baseURL }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (/sample-app|sample.key|小林/.test(message.text())) errors.push('sensitive console output')
  })
  page.on('response', response => {
    if (response.status() >= 400) errors.push(new URL(response.url()).pathname)
  })
  await context.route('**/*', route => {
    if (route.request().url().startsWith(baseURL!)) return route.continue()
    errors.push('outside deployment path')
    return route.abort()
  })
  await context.routeWebSocket(/.*/, socket => {
    errors.push('unexpected WebSocket')
    void socket.close()
  })
  await page.addInitScript(() => {
    window.addEventListener('error', () => document.body?.setAttribute('data-script-error', 'true'))
  })
  guards.set(page, errors)
})

const guards = new WeakMap<object, string[]>()
test.afterEach(async ({ page }) => {
  expect(guards.get(page)).toEqual([])
  await expect(page.locator('body')).not.toHaveAttribute('data-script-error', 'true')
})

for (const [name, suffix, operator, robot] of [
  ['generic', '', false, false],
  ['operator', '&&teleopemode=true', true, false],
  ['robot', '&autowebsockconnect=true&streaming2local=true', false, true],
] as const) {
  test('T01 | ' + name + ' launcher under a nested base', async ({ page }) => {
    await page.goto(entry + query + suffix)
    await expect(page.locator('#setupModal')).toBeVisible()
    await expect(page.locator('#myuserid')).toHaveValue('小林')
    await expect(page.locator('#myroomid')).toHaveValue('demo')
    await expect(page.locator('#appId')).toHaveValue('sample-app')
    await expect(page.locator('#apiKey')).toHaveValue('sample+key=')
    expect(page.url()).not.toMatch(/appid|apikey|sample/)
    await expect(page.locator('#remoteuserid')).toHaveValue('robot1,robot2')
    await expect(page.locator('#camera_resolution')).toHaveValue('720')
    await expect(page.locator('#teleopemodecheckbox')).toBeChecked({ checked: operator })
    await expect(page.locator('#wsockautoconnect')).toBeChecked({ checked: robot })
    await expect(page.locator('#streaming2local')).toBeChecked({ checked: robot })
    await page.locator('#step_button').click()
    await expect(page.locator('#identity')).toHaveText('小林 / demo')
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/sample|小林/)
  })
}

test('T01 | restore devices, prefer query and manual inputs without changing legacy values', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('webrtc_topology', 'sfu')
    localStorage.setItem('CameraResolution', '360')
    localStorage.setItem('useCameraList', JSON.stringify([{ label: 'B', videoid: 'b' }]))
    localStorage.setItem('useMic', 'Headset')
    localStorage.setItem('useSpeaker', 'Speaker')
    Object.defineProperty(navigator.mediaDevices, 'enumerateDevices', { value: async () =>
      [['A', 'videoinput'], ['B', 'videoinput'], ['Other', 'audioinput'], ['Headset', 'audioinput'], ['Speaker', 'audiooutput']]
        .map(([label, kind]) => ({ label, kind, deviceId: label!.toLowerCase() })) })
  })
  await page.goto(entry + query)
  await expect(page.locator('#webrtc_topology')).toHaveValue('sfu')
  await expect(page.locator('#camera_resolution')).toHaveValue('720')
  await page.locator('#devices_button').click()
  await expect(page.locator('#mic_list')).toHaveValue('headset')
  await expect(page.locator('#speaker_list')).toHaveValue('speaker')
  await expect(page.locator('.camera label')).toHaveText(['B', 'A'])
  await expect(page.locator('.camera input').first()).toBeChecked()
  await expect(page.locator('.camera input').last()).not.toBeChecked()
  await page.locator('#camera_resolution').selectOption('1080')
  await page.locator('#step_button').click()
  await page.goto(entry)
  await expect(page.locator('#camera_resolution')).toHaveValue('1080')
  expect(await page.evaluate(() => localStorage.getItem('CameraResolution'))).toBe('360')
})

test('T01 / T15 | manual Setup, contact, settings, lock and panel reopening', async ({ page }) => {
  await page.goto(entry)
  await expect(page.locator('#webrtc_topology')).toHaveValue('p2p')
  await expect(page.locator('#camera_resolution')).toHaveValue('1080')
  await expect(page.locator('#mutecheckbox')).toBeChecked()
  await expect(page.locator('#answerRequestBehavorSelect')).toBeChecked()
  await expect(page.locator('#teleopemodecheckbox')).not.toBeChecked()
  await page.locator('#myuserid').fill('test')
  await page.locator('#myroomid').fill('demo')
  await page.locator('#remoteuserid').fill('A;B')
  await page.locator('#step_button').click()
  await page.locator('#settings').click()
  await expect(page.locator('#socket_url')).toHaveValue('wss://127.0.0.1:8000')
  await page.locator('#step_button').click()
  await page.locator('#lock').click()
  await expect(page.locator('#screen-lock')).toBeVisible()
  await page.locator('#unlock').click()
  for (const panel of ['contact', 'information', 'contact']) {
    await page.locator('nav [data-panel=' + panel + ']').click()
    if (panel === 'contact') {
      const frame = page.frameLocator('iframe[src$="usercontact.html"]')
      await expect(frame.locator('#accessible_list input')).toHaveCount(2)
      await frame.locator('#chattab-tab').click()
      await expect(frame.locator('#chatinputtext')).toBeVisible()
    } else {
      await expect(page.frameLocator('iframe[src$="information.html"]').locator('#information-console')).toContainText('未接続')
    }
  }
})

test('P4 | two local robots, clicks before, after and across Close and a new Call', async ({ page }) => {
  await page.clock.install()
  await page.goto(entry + '?myuserid=op&myroomid=demo&remoteuserid=A;B&teleopemode=true')
  await page.locator('#step_button').click()
  const call = page.locator('#call')
  const counts = page.locator('#count')
  const click = async () => {
    await page.locator('#preview').click({ position: { x: 320, y: 90 } })
    await page.clock.runFor(320)
  }
  await call.click()
  await expect(call).toHaveText('Close')
  await click()
  await expect(counts).toContainText('A 1 件 ／ B 0 件')
  await call.click()
  await click()
  await expect(counts).toContainText('A 1 件 ／ B 0 件')
  await call.click()
  await click()
  await expect(counts).toContainText('A 2 件 ／ B 0 件')
  await page.locator('#target').selectOption({ label: 'B' })
  await call.click()
  await click()
  await expect(counts).toContainText('A 3 件 ／ B 1 件')
  await page.locator('#teleop').uncheck()
  await click()
  await expect(counts).toContainText('A 3 件 ／ B 1 件')
  const destination = page.locator('#recipient')
  await expect(destination).toHaveValue('')
  await page.locator('#saytext').fill('選択前')
  await page.locator('#speech button').click()
  await expect(counts).toContainText('A 3 件 ／ B 1 件')
  await destination.selectOption({ label: 'A' })
  await page.locator('[data-mode=manual]').click()
  await expect(counts).toContainText('A 5 件 ／ B 1 件')
  await destination.selectOption('*')
  await page.locator('#speech button').click()
  await expect(counts).toContainText('A 6 件 ／ B 2 件')
  await destination.selectOption({ label: 'B' })
  await call.click()
  await expect(destination).toHaveValue('')
  await page.locator('[data-mode=auto]').click()
  await expect(counts).toContainText('A 6 件 ／ B 2 件')
  await page.locator('#leave').click()
  await expect(page.locator('#setupModal')).toBeVisible()
})

test('T09 / T11 | double click, drag, free text Send and behavior selection', async ({ page }) => {
  await page.clock.install()
  await page.goto(entry + '?myuserid=op&myroomid=demo&remoteuserid=A&teleopemode=true')
  await page.locator('#step_button').click()
  await page.locator('#call').click()
  const preview = page.locator('#preview')
  const counts = page.locator('#count')
  await preview.dblclick()
  await page.clock.runFor(320)
  await expect(counts).toContainText('A 1 件')
  await preview.click()
  await page.mouse.down()
  await page.clock.runFor(210)
  await page.mouse.up()
  await page.clock.runFor(320)
  await expect(counts).toContainText('A 3 件')
  await page.locator('#simulate-request').click()
  await expect(page.locator('#request')).toBeVisible()
  await page.locator('#request input').fill('名前 "ab"')
  await page.locator('#response').getByText('Send').click()
  await expect(page.locator('#request')).toBeHidden()
  await expect(counts).toContainText('A 4 件')
  await page.locator('.behaviors summary').click()
  await page.locator('.behaviors button').click()
  await expect(counts).toContainText('A 5 件')
  await page.locator('#settings').click()
  await page.locator('#resume').click()
  await expect(page.locator('#call')).toHaveText('Close')
  await page.locator('#call').click()
  await expect(page.locator('.behaviors summary')).toHaveCount(0)
})

test('T03 | SkyWay requires explicit mode and credentials', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 812 })
  await page.goto(entry + '?myuserid=op&myroomid=demo&autowebsockconnect=true&rosframeid=old')
  await expect(page.locator('#connection-mode')).toHaveValue('local')
  await page.locator('#connection-mode').selectOption('skyway')
  await page.locator('#step_button').click()
  await expect(page.locator('#feedback')).toContainText('API Key')
  await expect(page.locator('#step_button')).toBeEnabled()
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toEqual(true)
})

test('T04 / T10 | Contact reflects Call, handles chat and loads both button files', async ({ page }) => {
  await page.goto(entry + '?myuserid=op&myroomid=demo&remoteuserid=robot')
  await page.locator('#step_button').click()
  await page.locator('nav [data-panel=contact]').click()
  const contact = page.frameLocator('iframe[src$="usercontact.html"]')
  await contact.getByRole('button', { name: 'Call' }).click()
  await expect(contact.locator('#accessible_list')).toContainText('接続中')
  await expect(page.locator('#call')).toHaveText('Close')
  await contact.locator('#chattab-tab').click()
  await contact.locator('#chatinputtext').fill('<b>文字</b>')
  await contact.locator('#chatinputbutton').click()
  await expect(contact.locator('#chatresult')).toContainText('<b>文字</b>')
  await expect(contact.locator('#chatresult b')).toHaveCount(0)
  await page.locator('nav [data-panel=option]').click()
  const option = page.frameLocator('iframe[src$="option.html"]')
  await expect(option.locator('#optionalbuttons button')).toHaveCount(9)
  await option.getByRole('button', { name: 'ばいばい', exact: true }).click()
  await expect(page.locator('#count')).toContainText('robot 2 件')
})

test('T08 | the test microphone is metered and released before Ready', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async () => {
      const ctx = new AudioContext()
      const output = ctx.createMediaStreamDestination()
      const oscillator = ctx.createOscillator()
      oscillator.connect(output)
      oscillator.start()
      const track = output.stream.getAudioTracks()[0]!
      const stop = track.stop.bind(track)
      track.stop = () => { stop(); document.body.dataset.stopped = track.readyState; void ctx.close() }
      return output.stream
    } })
  })
  await page.goto(entry + '?myuserid=op&myroomid=demo')
  await page.locator('#mic_test').click()
  await expect.poll(() => page.locator('#mic_bar').evaluate(bar => (bar as HTMLMeterElement).value)).toBeGreaterThan(0.1)
  await page.locator('#step_button').click()
  await expect(page.locator('body')).toHaveAttribute('data-stopped', 'ended')
  await expect(page.locator('#tracks article')).toHaveCount(0)
})

test('T08/T14 | synthetic cameras, P2P limit, toggle and share disposal', async ({ page }) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices
    Object.defineProperty(devices, 'enumerateDevices', { value: async () =>
      ['first', 'second', 'third', 'fourth'].map(label => ({ kind: 'videoinput', label, deviceId: label })) })
    const fakeVideo = () => {
      const canvas = document.createElement('canvas')
      canvas.getContext('2d')!.fillRect(0, 0, 100, 100)
      return canvas.captureStream(1)
    }
    Object.defineProperty(devices, 'getUserMedia', { value: async (constraints: MediaStreamConstraints) => {
      if (constraints.audio) throw new Error('Unexpected audio')
      return fakeVideo()
    } })
    Object.defineProperty(devices, 'getDisplayMedia', { value: async () => fakeVideo() })
  })
  await page.goto(entry + '?myuserid=op&myroomid=demo')
  await page.locator('#devices_button').click()
  await page.locator('#use-devices').check()
  await page.locator('#mic_list').selectOption('none')
  await page.locator('#step_button').click()
  await expect(page.locator('#feedback')).toContainText('3 台')
  await page.locator('#webrtc_topology').selectOption('sfu')
  await page.locator('#step_button').click()
  await expect(page.locator('#tracks video')).toHaveCount(4)
  const first = page.locator('#tracks article').first()
  await page.locator('#tracks article').nth(1).getByText('メインへ').click()
  await expect(page.locator('#tracks .primary')).toContainText('second')
  await page.locator('#tracks .primary').getByText('サブへ').click()
  await expect(page.locator('#tracks .primary')).toContainText('first')
  await first.locator('input[type=checkbox]').uncheck()
  expect(await first.locator('video').evaluate(video =>
    ((video as HTMLVideoElement).srcObject as MediaStream).getVideoTracks()[0]!.enabled)).toBe(false)
  await page.locator('#share-screen').click()
  await expect(page.locator('#tracks video')).toHaveCount(5)
  const opened = page.waitForEvent('popup')
  await page.getByRole('button', { name: '別窓' }).click()
  const popup = await opened
  await expect.poll(() => popup.locator('video').evaluate(video => !!(video as HTMLVideoElement).srcObject)).toBe(true)
  await page.locator('[data-panel=share]').click()
  const panel = page.frameLocator('iframe[src$="sharingscreen.html"]')
  await panel.getByRole('button', { name: '共有停止' }).click()
  await expect.poll(() => popup.isClosed()).toBe(true)
  await expect(page.locator('#tracks video')).toHaveCount(4)
  await page.locator('#leave').click()
  await expect(page.locator('#tracks video')).toHaveCount(0)
})

test('T12 | a synthetic camera yields a playable WebM with both initial and final frames', async ({ page }) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices
    Object.defineProperty(devices, 'enumerateDevices', { value: async () =>
      [{ kind: 'videoinput', label: 'demo-camera', deviceId: 'demo' }] })
    Object.defineProperty(devices, 'getUserMedia', { value: async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 90
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(25)
      const timer = setInterval(() => {
        if (stream.getVideoTracks()[0]?.readyState === 'ended') { clearInterval(timer); return }
        ctx.fillStyle = document.body.dataset.final ? 'blue' : 'red'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }, 40)
      return stream
    } })
  })
  await page.goto(entry + '?myuserid=op&myroomid=demo&streaming2local=true')
  await page.locator('#devices_button').click()
  await page.locator('#use-devices').check()
  await page.locator('#mic_list').selectOption('none')
  await page.locator('#step_button').click()
  await expect(page.locator('#stream')).toBeHidden()
  await page.locator('#record').click()
  const frames = (n: number) => page.locator('#tracks video').evaluate(async (video, count) => {
    for (let i = 0; i < count; i++) {
      await new Promise(resolve => (video as HTMLVideoElement).requestVideoFrameCallback(resolve))
    }
  }, n)
  await frames(16)
  await page.evaluate(() => { document.body.dataset.final = '1' })
  await frames(16)
  await page.locator('#record').click()
  const link = page.locator('#downloads a')
  await expect(link).toHaveAttribute('download', 'op_0.webm')
  const result = await link.evaluate(async link => {
    const url = (link as HTMLAnchorElement).href
    const header = new Uint8Array(await (await fetch(url)).arrayBuffer(), 0, 4)
    const video = document.createElement('video')
    video.src = url
    video.muted = true
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const sample = () => {
      ctx.drawImage(video, 0, 0)
      const [red, , blue] = ctx.getImageData(10, 10, 1, 1).data
      return red! > blue! ? 'red' : 'blue'
    }
    const end = new Promise(resolve => { video.onended = resolve })
    await video.play()
    const start = sample()
    await end
    return { start, end: sample(), header: [...header] }
  })
  expect(result).toEqual({ start: 'red', end: 'blue', header: [26, 69, 223, 163] })
  await page.getByText('保存リンクを破棄').click()
  await expect(link).toHaveCount(0)
})

test('T15 | all helper pages and representative static files', async ({ page, request }) => {
  for (const name of ['option', 'information', 'usercontact', 'sharedscreen', 'sharingscreen', 'selectbehavior', 'gamecontroller']) {
    await page.goto(name + '.html')
    await expect(page.locator('body')).not.toBeEmpty()
  }
  for (const path of ['utils/kagebunshin2launcher.bat', 'pics/ninja.ico', 'sounds/チリン.mp3', 'videos/teleoperation.mp4',
    'pics/gestures/palmup-right.svg', 'docs/kagebunshin_optionbuttons.json', 'docs/kagebunshin_optionbuttons_gaze.json']) {
    expect((await request.get(path)).ok(), path).toBeTruthy()
  }
})
