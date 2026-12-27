import { test, expect } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname } from 'node:path'

const base = 'https://hil-erica.github.io/ninjutsu/'
const entry = base + 'kagebunshin.html'
const robotBat = 'utils/kagebunshin2launcher_robot.bat'
const sample = "dummy+!&%#='value"

function fromWindowsBat(info) {
  // Run the shipped launcher with dummy values and capture the argument instead of starting Chrome.
  const start = 'Start-Process -FilePath $chrome -ArgumentList $url'
  const source = readFileSync('dist/' + robotBat, 'utf8')
  expect(source).toContain(start)
  expect(source).not.toMatch(/ignore-certificate-errors|echo.*%URL%/i)
  const testBat = source.replace(start, 'Write-Output $url')
    .replace('set "APPID="', 'set "APPID=test-app"')
    .replace('set "APIKEY="', 'set "APIKEY=' + sample.replace('%', '%%') + '"')
    .replace('set "MYROOMID="', 'set "MYROOMID=room+1 & 2"')
    .replace('set "REMOTEID=operator"', 'set "REMOTEID=operator;other"')
  const path = info.outputPath('launch-test.bat')
  writeFileSync(path, testBat)
  return execFileSync('cmd.exe', ['/d', '/c', 'launch-test.bat'], {
    cwd: dirname(path), encoding: 'utf8', windowsHide: true, timeout: 15000, input: '',
  }).trim()
}

test('T01/T15 | robot BAT, Pages path, blank credentials and URL cleanup', async ({ page, context, baseURL }, info) => {
  test.setTimeout(30000)
  const url = process.platform === 'win32' ? fromWindowsBat(info)
    : entry + '#robot?myuserid=robot&myroomid=room%2B1%20%26%202&remoteuserid=operator%3Bother&appid=test-app&apikey=' +
      encodeURIComponent(sample) + '&capturesize=720'
  expect(url.startsWith(entry + '#robot?')).toBe(true)
  const unexpected = []
  const requests = []
  page.on('pageerror', error => unexpected.push(error.message))
  page.on('console', message => {
    if (/test-app|dummy/.test(message.text())) unexpected.push('credentials in console')
  })
  await context.routeWebSocket(/.*/, socket => { unexpected.push('socket'); void socket.close() })
  await context.route('**/*', async route => {
    const path = route.request().url()
    requests.push(path)
    if (!path.startsWith(base)) { unexpected.push('external HTTP request'); return route.abort() }
    const local = baseURL + (path.slice(base.length) || 'index.html')
    const response = await context.request.get(local)
    if (!response.ok()) unexpected.push(response.status())
    return route.fulfill({ response })
  })
  await page.goto(base)
  await expect(page).toHaveURL(entry)
  await expect(page.locator('#connection-mode')).toHaveValue('skyway')
  await expect(page.locator('a[download][href$="_robot.bat"]')).toHaveAttribute('href', './' + robotBat)
  // A BAT opens a fresh page. Navigating just the hash of an existing document would not reload it.
  await page.goto('about:blank')
  await page.goto(url)
  await expect(page).toHaveURL(entry)
  await expect(page.locator('#connection-mode')).toHaveValue('skyway')
  await expect(page.locator('#notice')).toContainText('実際の Room')
  await expect(page.locator('#myuserid')).toHaveValue('robot')
  await expect(page.locator('#myroomid')).toHaveValue('room+1 & 2')
  await expect(page.locator('#remoteuserid')).toHaveValue('operator;other')
  await expect(page.locator('#appId')).toHaveValue('test-app')
  await expect(page.locator('#apiKey')).toHaveValue(sample)
  await expect(page.locator('#camera_resolution')).toHaveValue('720')
  await expect(page.locator('#socket_url')).toHaveValue('wss://127.0.0.1:8000')
  for (const id of ['wsockautoconnect', 'streaming2local', 'use-devices']) {
    await expect(page.locator('#' + id)).not.toBeChecked()
  }
  expect(requests.filter(path => path === entry)).toHaveLength(2)
  expect(requests.join(' ')).not.toMatch(/test-app|dummy|apikey|#robot/)
  await page.reload()
  await expect(page.locator('#apiKey')).toHaveValue('')
  await expect(page.locator('#appId')).toHaveValue('')
  await expect(page.locator('#connection-mode')).toHaveValue('skyway')
  expect(unexpected).toEqual([])
})
