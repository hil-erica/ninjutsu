import { label, onLanguage, t } from '../i18n'
import { MediaSockets } from '../adapters/bridge/media-socket'
import type { Workspace } from '../app/workspace'
import { captureSources, RecordingBatch } from '../media/capture'
import { element } from './dom'
import { feeds } from './media'

export function bindCapture(current: () => Workspace | undefined) {
  const record = element<HTMLButtonElement>('record')
  const stream = element<HTMLButtonElement>('stream')
  const options = element('stream-options')
  const status = element('capture-status')
  const downloads = element('downloads')
  const wanted = new Set<string>()
  const known = new Set<string>()
  let batch: RecordingBatch | undefined
  let outputs: MediaSockets | undefined
  let streaming = false
  let finalizing = false

  let lastMessage: (() => string) | undefined
  onLanguage(() => {
    status.textContent = lastMessage?.() ?? ''
    for (const button of downloads.querySelectorAll('button')) button.textContent = t('保存リンクを破棄')
  })

  function clear() {
    for (const link of downloads.querySelectorAll('a')) URL.revokeObjectURL(link.href)
    downloads.replaceChildren()
  }

  function message(render?: () => string) {
    lastMessage = render
    status.textContent = render?.() ?? ''
  }

  function sources(app: Workspace) {
    const all = feeds(app)
    const captures = captureSources(all, app.settings.user, () => app.media.recordingAudio())
    if (app.settings.mediaProtocol === 'v2') {
      for (const source of captures) {
        const feed = all.find(f => f.key === source.key)
        if (feed?.source.kind !== 'camera') continue
        source.trackId = feed.source.track
        source.publicationId = source.remote ? source.key : app.media.publicationId(source.key)
      }
    }
    return captures
  }

  function renderOptions(app: Workspace) {
    const visible = app.settings.live && app.settings.streaming
    element('stream-badge').hidden = !streaming || ![...wanted].some(key => outputs?.status(key)?.sending)
    stream.hidden = !visible
    stream.textContent = streaming ? t('Stop Streaming') : t('Start Streaming')
    options.replaceChildren()
    if (!visible) return
    const cameras = feeds(app).filter(f => f.source.kind === 'camera' && f.enabled !== false)
    for (const key of known) if (!cameras.some(f => f.key === key)) {
      known.delete(key)
      wanted.delete(key)
    }
    for (const { key, sender, source } of cameras) {
      if (source.kind !== 'camera') continue
      const label = document.createElement('label')
      label.className = 'check'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = wanted.has(key)
      const state = outputs?.status(key)
      const suffix = state ? ' · ' + state.port + (state.sending ? ' ' + t('配信中') : ' ' + t('接続中')) : ''
      label.append(box, (sender?.name ?? t('自分')) + ' / ' + source.track + suffix)
      box.onchange = () => {
        if (box.checked) {
          wanted.add(key)
          if (streaming) startSelected(app, key)
        } else {
          wanted.delete(key)
          outputs?.stop(key)
        }
        renderOptions(app)
      }
      options.append(label)
    }
    stream.disabled = !streaming && !wanted.size
  }

  function startSelected(app: Workspace, key?: string) {
    try {
      const selected = sources(app).filter(source => source.video && wanted.has(source.key) && (!key || key === source.key))
      for (const source of selected) {
        outputs?.start(source)
        if (outputs?.status(source.key)) wanted.add(source.key)
      }
    } catch { message(() => t('配信用の映像と音声を確認してください。')) }
  }

  function refresh() {
    const app = current()
    element('capture').hidden = !app
    element('record-badge').hidden = !batch
    if (!app) element('stream-badge').hidden = true
    if (!app) return
    const added: string[] = []
    if (app.settings.live && app.settings.streaming) {
      for (const feed of feeds(app)) {
        if (feed.source.kind !== 'camera' || feed.enabled === false || known.has(feed.key)) continue
        known.add(feed.key)
        wanted.add(feed.key)
        added.push(feed.key)
      }
    }
    if (batch || streaming) {
      try {
        const available = sources(app)
        batch?.sync(available)
        outputs?.sync(available)
        if (streaming) for (const key of added) startSelected(app, key)
      } catch { message(() => t('録画または配信の入力を確認してください。')) }
    }
    record.disabled = finalizing || (!batch && !feeds(app).some(f => f.enabled !== false &&
      (f.source.kind === 'camera' || f.source.kind === 'audio')))
    record.hidden = record.disabled && !finalizing
    record.textContent = finalizing ? t('保存準備中…') : batch ? t('録画停止') : t('録画開始')
    renderOptions(app)
  }

  async function finish() {
    if (!batch) return
    finalizing = true
    const stopped = batch
    batch = undefined
    refresh()
    try {
      const files = await stopped.finish()
      for (const { file, blob } of files) {
        const link = document.createElement('a')
        link.download = file
        link.href = URL.createObjectURL(blob)
        link.textContent = file
        downloads.append(link)
      }
      if (files.length) {
        const remove = document.createElement('button')
        remove.textContent = t('保存リンクを破棄')
        remove.onclick = clear
        downloads.append(remove)
      } else message(() => t('保存できる録画がありません。'))
    } catch { message(() => t('録画の保存に失敗しました。')) }
    finally { finalizing = false; refresh() }
  }

  record.onclick = () => {
    if (!current() || finalizing) return
    if (batch) { void finish(); return }
    if (downloads.childElementCount && !window.confirm(t('前回の保存リンクを破棄して録画しますか？'))) return
    clear()
    message()
    batch = new RecordingBatch(name => message(() => t('{name} の録画に失敗しました。', { name })))
    refresh()
  }

  stream.onclick = () => {
    const app = current()
    if (!app?.settings.live || !app.settings.streaming) return
    streaming = !streaming
    message()
    if (streaming) {
      outputs = new MediaSockets(app.settings, (error, port) => {
        if (error) message(() => (port ? port + ' · ' : '') + label(error))
        renderOptions(app)
      })
      startSelected(app)
    } else {
      outputs?.dispose()
      outputs = undefined
    }
    renderOptions(app)
  }

  window.addEventListener('pagehide', clear)
  function stopStreaming() {
    streaming = false
    outputs?.dispose()
    outputs = undefined
    wanted.clear()
    known.clear()
  }
  function leave() {
    stopStreaming()
    message()
    return finish()
  }
  return { refresh, leave, stopStreaming }
}
