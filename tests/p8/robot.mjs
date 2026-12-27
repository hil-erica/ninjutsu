import { readFileSync, readdirSync } from 'node:fs'
import { expect } from '@playwright/test'
import { createReceiver } from '../../scripts/p8/receiver.mjs'
import { createPage } from '../p0/harness.mjs'
import { perform } from '../p0/replay.mjs'

const assets = new URL('../../dist/assets/', import.meta.url)
const sdk = readdirSync(assets).filter(file => file.endsWith('.js') &&
  /\bas SkyWayRoom\b/.test(readFileSync(new URL(file, assets), 'utf8')))
const replacement = readFileSync(new URL('./room-sdk.mjs', import.meta.url), 'utf8')

export function legacyOperator() {
  const env = createPage('operator')
  const control = env.openControl()
  const peers = new Map()
  return {
    env, control,
    async call(name, robot) {
      if (!peers.has(name)) peers.set(name, env.sky.addPeer(name))
      const before = env.sky.me.subscriptions.length
      const success = await env.page.callRemoteOne(name)
      const added = env.sky.me.subscriptions.slice(before)
      for (const { id } of added) await robot.incoming(id)
      return success
    },
    receive(name, line) { return env.sky.deliver(peers.get(name), JSON.parse(line)) },
    take() { return env.sky.sent.splice(0).map(frame => frame.line) },
    async operate(action, input) {
      await perform(env, action, input, control)
      return this.take()
    },
    async close(name) {
      await env.page.closeRemote(name)
      return this.take()
    },
  }
}

function syntheticDevices() {
  const devices = navigator.mediaDevices
  Object.defineProperty(devices, 'enumerateDevices', { value: async () => [
    { kind: 'videoinput', label: 'green', deviceId: 'v0' },
    { kind: 'audioinput', label: 'oscillator', deviceId: 'a0' },
    { kind: 'audioinput', label: 'second oscillator', deviceId: 'a1' },
    { kind: 'audiooutput', label: 'test speaker', deviceId: 'speaker1' },
  ] })
  Object.defineProperty(devices, 'getUserMedia', { value: async constraints => {
    if (constraints.audio) {
      window.lastAudioRequest = constraints.audio
      const ctx = new AudioContext()
      const dst = ctx.createMediaStreamDestination()
      const audio = ctx.createOscillator()
      audio.frequency.value = constraints.audio.deviceId?.exact === 'a1' ? 880 : 440
      audio.connect(dst)
      audio.start()
      return dst.stream
    }
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 180
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(15)
    let frame = 0
    const timer = setInterval(() => {
      if (!stream.active) { clearInterval(timer); return }
      ctx.fillStyle = 'lime'
      ctx.fillRect(0, 0, 320, 180)
      ctx.fillStyle = 'navy'
      ctx.fillRect(64 + frame++ % 180, 0, 40, 40)
    }, 60)
    return stream
  } })
}

export async function openRobot(page, baseURL, name = 'robot', {
  media = false, auto = false, topology = 'p2p', streamURL, vp9 = false, manualTrial = false,
} = {}) {
  // Resolve exactly one SDK chunk before opening any browser page. No fallback to a real Room.
  expect(sdk).toHaveLength(1)
  const replacementURL = new URL('assets/' + sdk[0], baseURL).href
  const receiver = await createReceiver(baseURL)
  const frames = []
  const errors = []
  const sockets = []
  receiver.server.on('connection', socket => {
    sockets.push(socket)
    socket.on('error', () => errors.push('socket error'))
    socket.on('message', (data, binary) => {
      if (binary) errors.push('binary control packet')
      frames.push(data.toString())
    })
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.text().includes('p8-test-key')) errors.push('key in console')
  })
  let replaced = false
  await page.route('**/*', route => {
    const url = route.request().url()
    if (url === replacementURL) {
      replaced = true
      return route.fulfill({ contentType: 'text/javascript', body: replacement })
    }
    if (!url.startsWith(baseURL)) {
      errors.push('unexpected external request')
      return route.abort()
    }
    return route.continue()
  })
  await page.addInitScript(allowed => {
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(Type, args) {
        if (!allowed.includes(args[0])) throw new Error('Unexpected WebSocket destination')
        return new Type(...args)
      },
    })
  }, [receiver.url, streamURL].filter(Boolean))
  if (media) await page.addInitScript(syntheticDevices)
  const query = new URLSearchParams({ myuserid: name, myroomid: 'demo', remoteuserid: 'operator',
    appid: '00000000-0000-4000-8000-000000000001', apikey: 'p8-test-key',
    websocketurl: receiver.url, autowebsockconnect: String(auto) })
  try {
    await page.goto('kagebunshin.html' + (manualTrial ? '#robot?' : '?') + query)
    if (manualTrial) await expect(page.locator('#connection-mode')).toHaveValue('skyway')
    else await page.locator('#connection-mode').selectOption('skyway')
    if (media) {
      await page.locator('#webrtc_topology').selectOption(topology)
      await page.locator('#devices_button').click()
    } else {
      await page.evaluate(() => Object.defineProperty(navigator.mediaDevices, 'enumerateDevices',
        { value: async () => [], configurable: true }) && true)
      await page.locator('#devices_button').click()
      await page.locator('#mic_list').selectOption('none')
    }
    if (streamURL) {
      await page.locator('#streaming2local').check()
      await page.locator('#settingModal summary').click()
      await expect(page.locator('#stream-vp9')).not.toBeChecked()
      if (vp9) await page.locator('#stream-vp9').check()
      await page.locator('#mediastream_socket_url').fill('ws://127.0.0.1')
      await page.locator('#local_mediastream_socket_port').fill(new URL(streamURL).port)
    }
    await page.locator('#step_button').click()
    await expect(page.locator('#setupModal')).toBeHidden({ timeout: 10000 })
    expect(replaced).toBe(true)
    expect(page.url()).not.toContain('p8-test-key')
    if (!auto) {
      expect(sockets).toHaveLength(0)
      if (!manualTrial) {
        await page.locator('#debug-toggle').click()
        await page.locator('#websocketbutton').click()
        await page.locator('#debug-toggle').click()
      }
    }
    if (auto) expect(sockets).toHaveLength(0)
    await expect(page.locator('#socket-status')).toContainText(manualTrial ? 'closed' : 'open', { timeout: auto ? 15000 : 5000 })
    return {
      page, sockets, frames, errors,
      incoming: id => page.evaluate(id => window.p8.incoming(id), id),
      deliver: lines => page.evaluate(lines => window.p8.deliver(lines), lines),
      listeners: () => page.evaluate(() => window.p8.listeners),
      received: () => page.evaluate(() => window.p8.received),
      async dispose() {
        await page.close()
        await receiver.close()
        expect(errors).toEqual([])
      },
    }
  } catch (error) {
    await receiver.close()
    throw error
  }
}
