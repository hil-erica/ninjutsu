import { bindLanguage, label, noticeText, onLanguage, t } from './i18n'
import './ui/main.css'
import { debugRole, readLaunch } from './config/launch'
import { readPreferences, savePreferences } from './config/preferences'
import { bindPanels } from './legacy/panels'
import { bindSetup } from './ui/setup'
import { element } from './ui/dom'
import { bindOperation } from './ui/operation'
import { bindMap } from './ui/map'
import { bindToolWindow } from './ui/tool-window'
import { bindNetworkMonitor } from './ui/network-monitor'
import { bindMedia } from './ui/media'
import { bindCapture } from './ui/capture'
import { bindRequests } from './ui/requests'
import { Workspace } from './app/workspace'
import { prepare } from './app/prepare'
import { lanProvider } from './adapters/lan/room'
import { skyway as provider } from './adapters/skyway/provider'

function browserStorage() {
  try { return window.localStorage } catch { return undefined }
}

bindLanguage()
const storage = browserStorage()
const query = new URLSearchParams(location.search)
const role = query.get('pair')
const paired = location.hostname === '127.0.0.1' && !location.hash && (role === 'operator' || role === 'robot')
const side = debugRole(location.hostname, location.hash)
const ticket = side ? new URLSearchParams(location.hash.split('?')[1]).get('launchid') : null
const { setup, cleanSearch, cleanHash, invalid } = readLaunch(location.search, readPreferences(storage, side), location.hash, side)
if (paired) {
  // Only the loopback debug launcher may start both endpoints without user input.
  // Start from defaults, ignoring live flags, saved devices and any URL credentials.
  Object.assign(setup, readLaunch('', readPreferences()).setup, {
    live: false, paired: true, user: role, room: query.get('myroomid') || 'demo',
    contacts: [role === 'operator' ? 'robot' : 'operator'], teleop: role === 'operator',
  })
}
if (cleanSearch !== null) {
  history.replaceState(null, '', location.pathname + (cleanSearch ? '?' + cleanSearch : '') + cleanHash)
}
let lanLaunch: {server: string; token: string} | undefined
let app: Workspace | undefined
const media = bindMedia(() => app)
const panels = bindPanels(() => app, media.share)
const operation = bindOperation(() => app)
const clearMap = bindMap()
const showControls = bindToolWindow(element('control-toggle'), element('control-panel'))
const showCapture = bindToolWindow(element('capture-toggle'), element('capture-panel'))
const capture = bindCapture(() => app)
const requests = bindRequests(() => app)
const networkMonitor = bindNetworkMonitor(() => app)
const monitor = element('debug-monitor')
const toggleMonitor = element('debug-toggle')
const showMonitor = bindToolWindow(toggleMonitor, monitor, open => {
  networkMonitor()
  if (open) renderCounts()
  else element('debug-trace').textContent = ''
})
// Acknowledge repeated sends without reserving a row above the videos.
for (const id of ['sent', 'activity']) {
  const notice = element(id)
  let timer: number | undefined
  new MutationObserver(() => {
    clearTimeout(timer)
    notice.hidden = !notice.textContent
    if (!notice.hidden) timer = window.setTimeout(() => { notice.hidden = true }, 4500)
  }).observe(notice, { childList: true })
}
let lastNotices: Workspace['notices'] | undefined
function refresh() {
  media.refresh()
  panels()
  operation()
  capture.refresh()
  requests()
  const debug = !!app?.settings.paired || !!app?.settings.debugSide
  toggleMonitor.hidden = !app
  toggleMonitor.dataset.state = app?.endpoint.session.state ?? ''
  toggleMonitor.classList.toggle('connected', !!app?.recipients.length)
  element('debug-count').hidden = element('debug-trace').hidden = element('debug-clear').hidden = !debug
  if (toggleMonitor.hidden && !monitor.hidden) showMonitor(false)
  else networkMonitor()
  element('debug-connection').hidden = element('skyway-debug-tools').hidden = !app?.settings.debugSide
  const relay = element('relay-indicator')
  const forwarding = app?.settings.live && app.socketState === 'open' && app.recipients.length > 0
  relay.hidden = !forwarding
  element('bridge').hidden = !app?.settings.live || (app.settings.lan && !app.settings.robotId)
  if (!app) return
  const { settings, socketState, notices, endpoint } = app
  element('mode-label').textContent = label(app.label)
  element('identity').textContent = settings.user + ' / ' + settings.room
  element('status').textContent = settings.topology.toUpperCase() + ' · ' + settings.resolution +
    'p ｜ ' + (settings.live ? endpoint.session.state : t('外部サービス未接続'))
  if (settings.paired) {
    const contact = settings.contacts[0]
    const state = !app.peers.length ? '{peer}の入室待ち' : app.recipients.length ? '{peer} と接続中' : '{peer} と未接続'
    element('status').textContent = t(state, { peer: contact ?? '' }) + ' ｜ ' + t('実機・{service} 未接続', { service: provider.label })
  }
  if (settings.debugSide) {
    element('mode-label').textContent = app.label + ' · ' + t(settings.debugSide === 'operator' ? '操作者' : 'ロボット')
    if (settings.unityWindowId) {
      element('status').textContent = settings.topology.toUpperCase() + ' · MiracleHuman ｜ ' + endpoint.session.state
    } else if (settings.testMedia) {
      element('status').textContent = settings.topology.toUpperCase() + ' · ' + t('テスト 360p') + ' ｜ ' + endpoint.session.state
    }
    const peer = app.peers.find(p => p.name === settings.contacts[0] && p.unique)
    const connected = peer && app.recipients.some(p => p.memberId === peer.id)
    const action = element<HTMLButtonElement>('debug-call')
    action.textContent = peer && !['closed', 'failed'].includes(peer.state) ? 'Close' : 'Call'
    action.disabled = !peer || endpoint.session.state !== 'ready'
    const target = { peer: settings.contacts[0] ?? '' }
    element('debug-peer').textContent = !peer ? t('{peer} の入室待ち', target)
      : connected ? t('{peer} とデータ接続中', target) : target.peer + ' ｜ ' + peer.state
    const tone = element<HTMLButtonElement>('debug-tone')
    tone.hidden = !settings.testMedia
    tone.disabled = !connected || !app.media.inputs.get('mic')?.enabled
    const remote = [...app.remote.values()]
    const count = (kind: string) => remote.filter(item => item.track.kind === kind && item.track.readyState === 'live').length
    element('debug-streams').textContent = t('受信トラック　映像 {video} ／ 音声 {audio}', { video: count('video'), audio: count('audio') })
  }
  const notice = noticeText(app.currentNotice)
  if (element('activity').textContent !== notice || lastNotices !== notices) element('activity').textContent = notice
  lastNotices = notices
  const connect = element<HTMLButtonElement>('websocketbutton')
  connect.textContent = socketState === 'closed' ? t('Connect') : t('Disconnect')
  connect.disabled = socketState === 'closed' && endpoint.session.state !== 'ready'
  const status = forwarding
    ? t('中継対象　{peers}（実機状態は未確認）', { peers: app.recipients.map(peer => peer.name).join(' ／ ') })
    : t('中継停止中')
  element('relay-status').textContent = relay.title = status
  element('socket-status').textContent = t('制御 WebSocket') + ' · ' + socketState
  renderCounts()
}
function renderCounts() {
  if (app?.settings.paired || app?.settings.debugSide) {
    element('debug-count').textContent = t('受信 {n} 件', { n: app.received })
    // Keep the bounded history on the workspace. Hidden panels need no text layout.
    if (!monitor.hidden) {
      element('debug-trace').textContent = app.trace.map(({ time, direction, peer, body }) => {
        const arrow = peer ? (direction === '送信' ? ' → ' : ' ← ') + peer : ''
        return time + '  ' + t(direction) + arrow + '  ' + body
      }).join('\n') || t('相手に Say を送ると、ここで通信内容を確認できます。')
    }
  }
  if (!app?.settings.live) return
  element('relay-counts').textContent = t('受信 {n} 件', { n: app.received }) + ' ／ ' + t('WebSocket 送信 {n} 件', { n: app.forwarded })
}
async function leave() {
  const old = app
  app = undefined
  closeExternal()
  clearMap()
  showControls(false)
  showCapture(false)
  showMonitor(false)
  element('activity').textContent = ''
  const recordings = capture.leave()
  refresh()
  await Promise.all([old?.dispose(), recordings])
}
function activeCamera(deviceId: string) {
  if (!deviceId || !app?.settings.useDevices) return
  const index = app.settings.cameras?.findIndex(camera => camera.videoid === deviceId) ?? -1
  const track = app.media.inputs.get('camera-' + index)?.track
  if (track?.readyState === 'live') return track
}
const { open, feedback, closeExternal } = bindSetup(setup, provider, activeCamera, changes => {
  if (!app) return
  const reconnect = changes.controlUrl !== app.settings.controlUrl
  const autoChanged = changes.autoConnect !== app.settings.autoConnect
  if (!changes.streaming && app.settings.streaming) capture.stopStreaming()
  Object.assign(app.settings, changes)
  if (app.settings.live) {
    if (app.settings.lan && !app.settings.robotId) { app.settings.streaming = app.settings.autoConnect = false; return }
    if (reconnect) app.socket.disconnect()
    if (changes.autoConnect && (autoChanged || reconnect) && app.socketState === 'closed' &&
        app.endpoint.session.state === 'ready') app.socket.schedule(changes.controlUrl)
    else app.socket.setRetry(changes.autoConnect)
  }
  refresh()
}, async (settings, previews, key) => {
  if (settings.lan && ((settings.robotId && !lanLaunch) || (!settings.robotId && location.protocol !== 'https:'))) {
    throw Error('LAN_CHECK_LAUNCH')
  }
  let failure = ''
  const prepared = prepare(settings, settings.lan ? lanProvider({
    server:lanLaunch?.server ?? 'wss://' + location.host + '/lan/v1',
    robotId: settings.robotId, robots: settings.robots, key:lanLaunch?.token ?? key ?? '',
    error: code=>{failure=code; element('activity').textContent=code},
  }) : provider)
  await leave()
  const next = new Workspace(prepared, refresh, renderCounts)
  app = next
  next.onForcedExit = () => {
    if (app === next) void exitToSetup(true)
  }
  try { await next.start(previews) }
  catch (error) { await leave(); throw failure ? Error(failure) : error }
  const saved = settings.paired || savePreferences(storage, settings, side)
  refresh()
  if (!saved) element('activity').textContent = t('機器設定を保存できませんでした。')
})
onLanguage(() => {
  const titleRole = side ?? (paired ? role : null)
  if (titleRole) {
    const name = t(titleRole === 'operator' ? '操作者' : 'ロボット')
    document.title = name + ' | ' + (side ? provider.label + ' ' + t('デバッグ') : t('影分身'))
  }
  if (app) refresh()
})
if (ticket && side) {
  const button = element<HTMLButtonElement>('step_button')
  button.disabled = true
  feedback('BAT の設定を読み込み中…')
  void fetch(setup.lan ? '/lan-launch' : '/launch', { method: 'POST', headers: { 'X-Ninjutsu-Launch': ticket },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000) })
    .then(async response => {
      if (!response.ok) throw new Error('Launcher expired')
      if (setup.lan) {
        const {server, token} = await response.json()
        lanLaunch = {server,token}
        element<HTMLInputElement>('lan-server').value = new URL(server).host
        feedback()
        return
      }
      const fields = new URLSearchParams(await response.text())
      for (const id of ['appId', 'apiKey']) {
        const input = element<HTMLInputElement>(id)
        if (!input.value) input.value = fields.get(id.toLowerCase()) ?? ''
      }
      feedback()
    }).catch(() => { feedback('BAT から再起動するか、認証情報を入力してください。') })
    .finally(() => { button.disabled = false })
}
element('reconfigure').onclick = () => { media.showDevice(false); open(false, true) }
if (paired) element<HTMLFormElement>('setup').requestSubmit()
element('debug-call').onclick = () => {
  const peer = app?.peers.find(p => p.unique && p.name === app?.settings.contacts[0])
  if (peer && app?.settings.debugSide) void app.toggle(peer.id)
}
element('debug-tone').onclick = () => {
  void app?.media.testTone().catch(() => { element('activity').textContent = t('テスト音を送れませんでした。') })
}
element('debug-clear').onclick = () => {
  if (!app?.settings.paired && !app?.settings.debugSide) return
  app.trace.length = app.received = app.forwarded = 0
  renderCounts()
}
async function exitToSetup(forced = false) {
  if (!app) return
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
  await leave()
  open()
  if (forced) feedback('強制退出しました。')
}
element('leave').onclick = () => { void exitToSetup() }
element('websocketbutton').onclick = () => {
  if (!app?.settings.live) return
  if (app.socketState !== 'closed') app.socket.disconnect()
  else if (app.endpoint.session.state === 'ready') app.socket.connect(app.settings.controlUrl, app.settings.autoConnect)
}
window.addEventListener('pagehide', () => { void leave() })
if (invalid.length) feedback('無効な起動設定を除外しました。入力値を確認してください。')

const lock = element<HTMLDialogElement>('screen-lock')
const video = element<HTMLVideoElement>('lockscreenvideo')
element('lock').onclick = () => {
  lock.showModal()
  void video.play().catch(() => { /* still allow unlocking if playback is unavailable */ })
}
element('unlock').onclick = () => lock.close()
lock.onclose = () => video.pause()
