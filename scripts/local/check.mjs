// Development PC only. Exercise the extracted, self-contained Windows server using fake data.
import { strict as assert } from 'node:assert'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { chromium, expect } from '@playwright/test'

const cwd = resolve(process.argv[2])
const url = 'http://127.0.0.1:4173/'
const server = spawn(resolve(cwd, 'ninjutsu-local.exe'), ['--serve'], { cwd, windowsHide: true })
const closed = once(server, 'exit')
const launched = await Promise.race([once(server.stdout, 'data'), closed])
assert.ok(String(launched[0]).includes(url), 'Cannot start local server. Is the port already in use?')
let browser
try {
  const blocked = ['start-robot-local.bat', '.git/config', 'ninjutsu-local.exe', 'README.txt',
    'utils/kagebunshin2launcher_robot.bat', 'src/main.ts']
  for (const path of blocked) assert.equal((await fetch(url + path)).status, 404)
  const paths = readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter(item => item.isFile() && !item.name.endsWith('.bat'))
  for (const item of paths) {
    const path = item.parentPath.replaceAll('\\', '/').slice('dist'.length + 1)
    const name = path ? path + '/' + item.name : item.name
    const response = await fetch(url + name)
    assert.equal(response.status, 200, name)
    const data = Buffer.from(await response.arrayBuffer())
    if (name === 'kagebunshin.html') assert(!data.toString().includes('kagebunshin2launcher'))
    else assert(data.equals(readFileSync('dist/' + name)), name)
  }
  browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext()
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status()) })
  await context.route('**/*', route => {
    if (route.request().url().startsWith(url)) return route.continue()
    errors.push('external HTTP')
    return route.abort()
  })
  await page.routeWebSocket(/.*/, socket => { errors.push('socket'); void socket.close() })
  await page.goto(url)
  await expect(page).toHaveURL(url + 'kagebunshin.html')
  await expect(page.locator('#connection-mode')).toHaveValue('skyway')
  assert.equal(await page.evaluate(() => window.isSecureContext), true)
  await page.goto(url + 'kagebunshin.html?mode=local&myuserid=operator&myroomid=demo&remoteuserid=robot&teleopemode=true')
  await page.locator('#step_button').click()
  for (const count of [1, 1, 2]) {
    await page.locator('#call').click()
    await page.locator('#preview').click({ position: { x: 320, y: 90 } })
    await page.waitForTimeout(420)
    await expect(page.locator('#count')).toContainText('robot ' + count + ' 件')
  }
  await page.locator('nav [data-panel=option]').click()
  const option = page.frameLocator('iframe[src$="option.html"]')
  await expect(option.locator('#optionalbuttons button')).toHaveCount(0)
  await option.locator('#optionalcommandfile').setInputFiles([
    resolve(cwd, 'docs/kagebunshin_optionbuttons.json'), resolve(cwd, 'docs/kagebunshin_optionbuttons_gaze.json'),
  ])
  await expect(option.locator('#optionalbuttons button')).toHaveCount(9)
  await page.goto('about:blank')
  await page.goto(url + 'kagebunshin.html#robot?myuserid=robot&remoteuserid=operator&myroomid=demo&capturesize=720')
  await expect(page.locator('#connection-mode')).toHaveValue('skyway')
  await expect(page.locator('#myuserid')).toHaveValue('robot')
  await expect(page.locator('#wsockautoconnect')).not.toBeChecked()
  await expect(page.locator('#socket_url')).toHaveValue('wss://127.0.0.1:8000')
  await expect(page).toHaveURL(url + 'kagebunshin.html')
  const robot = await page.context().newPage()
  robot.on('pageerror', e => errors.push(e.message))
  await robot.routeWebSocket(/.*/, socket => { errors.push('socket'); void socket.close() })
  await page.goto(url + 'kagebunshin.html?pair=operator&myroomid=check')
  await robot.goto(url + 'kagebunshin.html?pair=robot&myroomid=check')
  await expect(page.locator('#call')).toHaveText('Close')
  await expect(robot.locator('#call')).toHaveText('Close')
  await page.locator('#saytext').fill('pair test')
  await page.locator('#speech button').click()
  await expect(robot.locator('#debug-count')).toHaveText('受信 1 件')
  await robot.locator('#debug-toggle').click()
  await expect(robot.locator('#debug-trace')).toContainText('pair test')
  await robot.locator('#call').click()
  await expect(page.locator('#call')).toHaveText('Call')
  console.log('Operator and robot exchanged a v1 packet and closed on the portable server.')
  assert.deepEqual(errors, [])
  console.log('Local build verified:', paths.length, 'files, mock Call/Close/Call, Settings, robot setup, no external connections.')
} finally {
  await browser?.close()
  if (server.exitCode === null) execFileSync('cmd.exe', ['/d', '/c', 'stop-local.bat'], { cwd, windowsHide: true })
  assert.equal((await closed)[0], 0)
}
