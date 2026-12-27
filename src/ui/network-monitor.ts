import type { Workspace } from '../app/workspace'
import type { Traffic } from '../session/metrics'
import { onLanguage, t } from '../i18n'
import { element } from './dom'

function number(value: number | undefined, unit: string, decimals = 1) {
  return value !== undefined && Number.isFinite(value) ? value.toFixed(decimals) + unit : '—'
}

function scaled(value: number | undefined, units: string[]) {
  if (value === undefined) return '—'
  let index = 0
  while (value >= 1000 && index < units.length - 1) { value /= 1000; index++ }
  return number(value, ' ' + units[index], index ? 2 : 0)
}

function line(text: string, className = '') {
  const node = document.createElement('div')
  node.className = className
  node.textContent = text
  return node
}

function renderTraffic(row: Traffic) {
  const block = document.createElement('div')
  block.className = 'traffic-row'
  const direction = row.direction === 'send' ? '↑ ' + t('送信方向') : '↓ ' + t('受信方向')
  const route = row.path === 'relay' ? 'TURN' : row.path === 'unknown' ? t('経路未確認') : t('直接')
  const mode = row.mode.toUpperCase()
  block.append(
    line(direction + ' · ' + mode + ' · ' + route, 'route ' + row.path),
    line(scaled(row.bytes, ['B', 'KB', 'MB', 'GB', 'TB']) + '  /  ' + scaled(row.bitsPerSecond, ['bps', 'kbps', 'Mbps', 'Gbps'])),
    line('RTT ' + number(row.rttMs, ' ms') + ' · ' + t('損失') + ' ' + number(row.lossPercent, '%', 2)),
  )
  for (const { source, fps } of row.videos) {
    const title = source.kind === 'camera' ? t('カメラ') + ' ' + source.track : t('共有映像')
    block.append(line(title + ' · ' + number(fps, '') + ' FPS', 'track-fps'))
  }
  return block
}

export function bindNetworkMonitor(current: () => Workspace | undefined) {
  const panel = element('debug-monitor')
  const area = element('network-stats')
  let active: Workspace | undefined
  let reader: (() => Promise<Traffic[]>) | undefined
  let revision = 0
  let timer: number | undefined
  let rows: Traffic[] | undefined

  function render() {
    const app = active
    if (!app) return
    const limit = app.media.publicationLimit
    const policy = app.settings.allowTurn ? t('TURN 許可') : t('TURN 不許可')
    const summary = limit ? t('送信枠 {used}/{limit}', { used: app.media.publicationCount, limit }) + ' · ' : ''
    const content = document.createDocumentFragment()
    content.append(line(summary + policy, 'traffic-summary'))
    const cards = new Map<string | undefined, HTMLElement>()
    const peers = app.peers
    function card(id?: string) {
      const existing = cards.get(id)
      if (existing) return existing
      const peer = peers.find(p => p.id === id)
      const name = peer ? peer.name + (peer.unique ? '' : ' · ' + peer.id.slice(0, 8)) : t('SFU 共通上り')
      const node = document.createElement('article')
      node.className = 'peer-traffic'
      node.append(line(name, 'peer-name'))
      cards.set(id, node)
      content.append(node)
      return node
    }
    for (const row of rows ?? []) {
      if (row.peerId !== undefined && !peers.some(p => p.id === row.peerId)) continue
      card(row.peerId).append(renderTraffic(row))
    }
    for (const peer of peers) {
      if (!cards.has(peer.id) && !['closed', 'failed'].includes(peer.state)) card(peer.id).append(line(t('統計を取得中…')))
    }
    if (!cards.size) content.append(line(!reader || !rows ? t('統計を取得中…') : t('接続中の相手がいません。')))
    else content.append(line(t('通信量は現在の映像・音声・データの累計。損失は RTP の累計。— は未取得。'), 'traffic-note'))
    if (rows?.some(row => row.mode === 'sfu')) content.append(line(t('SFU の値はこの端末とサーバー間です。'), 'traffic-note'))
    area.replaceChildren(content)
  }

  async function sample(read: () => Promise<Traffic[]>, run: number) {
    let result: Traffic[] | undefined
    try { result = await read() } catch { /* A stats failure must not affect the call. */ }
    if (run !== revision) return
    rows = result
    render()
    timer = window.setTimeout(() => { void sample(read, run) }, 1000)
  }
  function stop() {
    revision++
    clearTimeout(timer)
    reader = active = rows = undefined
    area.replaceChildren()
    area.hidden = true
  }
  onLanguage(render)
  window.addEventListener('pagehide', stop)
  return () => {
    const app = current()
    if (panel.hidden || !app?.settings.live) {
      if (active) stop()
      return
    }
    const read = app.endpoint.session.metrics
    if (active !== app || read !== reader) {
      stop()
      active = app
      area.hidden = false
      reader = read
      if (read) void sample(read, revision)
    }
    render()
  }
}
