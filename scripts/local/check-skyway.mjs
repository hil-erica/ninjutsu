// Development PC only. Use a fresh bundle, the installed .NET Framework and Chrome.
// Drive the packaged EXE in its headless --serve mode so tests never touch desktop tabs.
import { strict as assert } from 'node:assert'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync, mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium, expect } from '@playwright/test'

const folder = resolve(process.argv[2])
const origin = 'http://127.0.0.1:4174'
const pageUrl = origin + '/kagebunshin.html'
const appId = '00000000-0000-4000-8000-000000000001'
const key = 'test+%=&!#/?'
const template = readFileSync(join(folder, 'start-skyway-debug.bat'), 'ascii')
assert.ok(template.includes('set "APPID="') && template.includes('set "APIKEY="'), 'Use an unconfigured build')
const command = '"%~dp0ninjutsu-local.exe" --skyway-debug'
assert.ok(template.includes(command))
// Use the real URL generator and credential endpoint. Only the GUI launch is
// bypassed. Throwaway launch tickets stay inside the test process tree.
const harness = [
  "$ErrorActionPreference='Stop'",
  "$t=[Reflection.Assembly]::LoadFile($env:TEST_EXE).GetType('LocalSite')",
  "$flags=[Reflection.BindingFlags]'Static,NonPublic'",
  "$t.GetField('Port',$flags).SetValue($null,4174)",
  "$t.GetMethod('SkyWayUrls',$flags).Invoke($null,$null)",
  "if ($env:APIKEY -or $env:APPID) { throw 'Inherited credentials' }",
  "exit $t.GetMethod('Main',$flags).Invoke($null, (, [string[]]@('--serve')))",
].join('; ')
const cwd = mkdtempSync(join(tmpdir(), 'ninjutsu-check-'))
const bat = join(cwd, 'trial.bat')
writeFileSync(bat, template.replace('APPID="', 'APPID=' + appId + '"')
  .replace('APIKEY="', 'APIKEY=' + key.replace('%', '%%') + '"')
  .replace(command, 'powershell.exe -NoLogo -NoProfile -NonInteractive -Command "' + harness + '"')
  .replace('if errorlevel 1 pause', 'exit /b %errorlevel%'), 'ascii')
const server = spawn('cmd.exe', ['/d', '/c', 'trial.bat'], {
  cwd, windowsHide: true, env: { ...process.env, TEST_EXE: join(folder, 'ninjutsu-local.exe') },
})
const closed = once(server, 'exit')
server.stderr.pipe(process.stderr)
let browser, started = false
try {
  const urls = []
  const lines = createInterface({ input: server.stdout, crlfDelay: Infinity })
  for await (const line of lines) {
    if (line === pageUrl) { started = true; break }
    if (line.startsWith(pageUrl + '#skyway-')) urls.push(new URL(line))
  }
  assert.ok(started, 'Check port 4174 and .NET Framework')
  assert.equal(urls.length, 2)
  const tickets = urls.map(url => new URLSearchParams(url.hash.split('?')[1]).get('launchid'))
  assert.ok(tickets.every(Boolean) && tickets[0] !== tickets[1])
  for (const name of ['start-skyway-debug.bat', 'ninjutsu-local.exe', 'launch']) {
    assert.equal((await fetch(origin + '/' + name)).status, 404)
  }
  const redeem = (ticket, source) => fetch(origin + '/launch', {
    method: 'POST', headers: { Origin: source, 'X-Ninjutsu-Launch': ticket },
  })
  assert.equal((await redeem(tickets[0], 'https://example.invalid')).status, 404)
  browser = await chromium.launch({ channel: 'chrome' })
  const context = await browser.newContext()
  const errors = []
  await context.routeWebSocket(/.*/, ws => { errors.push('unexpected socket'); void ws.close() })
  await context.route('**/*', route => {
    if (route.request().url().startsWith(origin + '/')) return route.continue()
    errors.push('external request')
    return route.abort()
  })
  const ids = ['operator', 'robot']
  const rooms = await Promise.all(urls.map(async (url, i) => {
    assert.ok(!/apiKey|appid|test\+|00000000-/i.test(url.href))
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(e.message))
    await page.goto(url.href)
    await expect(page).toHaveURL(pageUrl)
    await expect(page.locator('#connection-mode')).toHaveValue('skyway')
    await expect(page.locator('#myuserid')).toHaveValue(ids[i])
    await expect(page.locator('#remoteuserid')).toHaveValue(ids[1 - i])
    await expect(page.locator('#appId')).toHaveValue(appId)
    await expect(page.locator('#apiKey')).toHaveValue(key)
    await expect(page.locator('#apiKey')).toHaveAttribute('type', 'password')
    await expect(page.locator('#test-media')).toBeChecked()
    await expect(page.locator('#wsockautoconnect')).not.toBeChecked()
    await expect(page.locator('#step_button')).toBeEnabled()
    assert.equal((await redeem(tickets[i], origin)).status, 404)
    return page.locator('#myroomid').inputValue()
  }))
  assert.match(rooms[0], /^debug-[0-9a-f]{12}$/)
  assert.equal(rooms[0], rooms[1])
  assert.deepEqual(errors, [])
  console.log('SkyWay BAT, two Chrome setups, one-time credentials, loopback and no external requests verified.')
} finally {
  await browser?.close()
  if (started && server.exitCode === null) {
    execFileSync(join(folder, 'ninjutsu-local.exe'), ['--stop-skyway'], { windowsHide: true })
  }
  const [code] = await closed
  unlinkSync(bat)
  rmdirSync(cwd)
  if (started) assert.equal(code, 0)
}
