import './ui/main.css'
import { readLaunch } from './config/launch'
import { readPreferences, savePreferences } from './config/preferences'
import { bindPanels } from './legacy/panels'
import { bindSetup } from './ui/setup'
import { element } from './ui/dom'
import { bindOperation } from './ui/operation'
import { bindMedia } from './ui/media'
import { bindCapture } from './ui/capture'
import { bindRequests } from './ui/requests'
import { Workspace } from './app/workspace'

function browserStorage() {
  try { return window.localStorage } catch { return undefined }
}

const storage = browserStorage()
const { setup, cleanSearch, cleanHash, invalid } = readLaunch(location.search, readPreferences(storage), location.hash)
if (cleanSearch !== null) {
  history.replaceState(null, '', location.pathname + (cleanSearch ? '?' + cleanSearch : '') + cleanHash)
}
let app: Workspace | undefined
const panels = bindPanels(() => app)
const operation = bindOperation(() => app)
const media = bindMedia(() => app)
const capture = bindCapture(() => app)
const requests = bindRequests(() => app)
function refresh() {
  panels()
  operation()
  media()
  capture.refresh()
  requests()
  if (!app) return
  const { settings, socketState, notices, endpoint } = app
  element('mode-label').textContent = settings.live ? 'SkyWay' : 'ローカル確認'
  element('identity').textContent = settings.user + ' / ' + settings.room
  element('status').textContent = settings.topology.toUpperCase() + ' · ' + settings.resolution +
    'p ｜ ' + (settings.live ? endpoint.session.state : '外部サービス未接続')
  element('activity').textContent = notices[0] ?? ''
  element('bridge').hidden = !settings.live
  const connect = element<HTMLButtonElement>('websocketbutton')
  connect.textContent = socketState === 'closed' ? 'Connect' : 'Disconnect'
  connect.disabled = socketState === 'closed' && endpoint.session.state !== 'ready'
  element('relay-status').textContent = socketState === 'open' && app.recipients.length
    ? '中継対象　' + app.recipients.map(peer => peer.name).join(' ／ ') + '（実機状態は未確認）'
    : '中継停止中'
  element('socket-status').textContent = '制御 WebSocket · ' + socketState
  renderCounts()
}
function renderCounts() {
  if (!app?.settings.live) return
  element('relay-counts').textContent = '受信 ' + app.received + ' 件 ／ WebSocket 送信 ' + app.forwarded + ' 件'
}
async function leave() {
  const old = app
  app = undefined
  const recordings = capture.leave()
  refresh()
  await Promise.all([old?.dispose(), recordings])
}
const open = bindSetup(setup, async settings => {
  await leave()
  const next = new Workspace(settings, refresh, renderCounts)
  app = next
  try { await next.start() }
  catch (error) { await leave(); throw error }
  const saved = savePreferences(storage, settings)
  refresh()
  if (!saved) element('activity').textContent = '機器設定を保存できませんでした。'
})
element('leave').onclick = async () => { await leave(); open() }
element('websocketbutton').onclick = () => {
  if (!app?.settings.live) return
  if (app.socketState !== 'closed') app.socket.disconnect()
  else if (app.endpoint.session.state === 'ready') app.socket.connect(app.settings.controlUrl, app.settings.autoConnect)
}
window.addEventListener('pagehide', () => { void leave() })
if (invalid.length) element('feedback').textContent = '無効な起動設定を除外しました。入力値を確認してください。'

const lock = element<HTMLDialogElement>('screen-lock')
const video = element<HTMLVideoElement>('lockscreenvideo')
element('lock').onclick = () => {
  lock.showModal()
  void video.play().catch(() => { /* still allow unlocking if playback is unavailable */ })
}
element('unlock').onclick = () => lock.close()
lock.onclose = () => video.pause()
