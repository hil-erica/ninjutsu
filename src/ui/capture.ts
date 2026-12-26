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
  let batch: RecordingBatch | undefined
  let outputs: MediaSockets | undefined
  let streaming = false
  let finalizing = false

  function clear() {
    for (const link of downloads.querySelectorAll('a')) URL.revokeObjectURL(link.href)
    downloads.replaceChildren()
  }

  function message(text?: string) {
    if (text) status.textContent = text
  }

  function sources(app: Workspace) {
    return captureSources(feeds(app), app.settings.user, () => app.media.recordingAudio())
  }

  function renderOptions(app: Workspace) {
    const visible = app.settings.live && app.settings.streaming
    stream.hidden = !visible
    stream.textContent = streaming ? 'Stop Streaming' : 'Start Streaming'
    options.replaceChildren()
    if (!visible) return
    const cameras = feeds(app).filter(f => f.source.kind === 'camera' && f.enabled !== false)
    for (const key of wanted) if (!cameras.some(f => f.key === key)) wanted.delete(key)
    for (const { key, sender, source } of cameras) {
      if (source.kind !== 'camera') continue
      const label = document.createElement('label')
      label.className = 'check'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.checked = wanted.has(key)
      const state = outputs?.status(key)
      const suffix = state ? ' · ' + state.port + (state.sending ? ' 配信中' : ' 接続中') : ''
      label.append(box, (sender?.name ?? '自分') + ' / ' + source.track + suffix)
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
    } catch { message('配信用の映像と音声を確認してください。') }
  }

  function refresh() {
    const app = current()
    element('capture').hidden = !app
    if (!app) return
    if (batch || streaming) {
      try {
        const available = sources(app)
        batch?.sync(available)
        outputs?.sync(available)
      } catch { message('録画または配信の入力を確認してください。') }
    }
    record.disabled = finalizing || (!batch && !feeds(app).some(f => f.enabled !== false &&
      (f.source.kind === 'camera' || f.source.kind === 'audio')))
    record.hidden = record.disabled && !finalizing
    record.textContent = finalizing ? '保存準備中…' : batch ? '録画停止' : '録画開始'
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
        remove.textContent = '保存リンクを破棄'
        remove.onclick = clear
        downloads.append(remove)
      } else message('保存できる録画がありません。')
    } catch { message('録画の保存に失敗しました。') }
    finally { finalizing = false; refresh() }
  }

  record.onclick = () => {
    if (!current() || finalizing) return
    if (batch) { void finish(); return }
    if (downloads.childElementCount && !window.confirm('前回の保存リンクを破棄して録画しますか？')) return
    clear()
    status.textContent = ''
    batch = new RecordingBatch(name => message(name + ' の録画に失敗しました。'))
    refresh()
  }

  stream.onclick = () => {
    const app = current()
    if (!app?.settings.live || !app.settings.streaming) return
    streaming = !streaming
    status.textContent = ''
    if (streaming) {
      outputs = new MediaSockets(app.settings, error => {
        message(error)
        // A failed or changed feed must be reselected; never silently reconnect.
        for (const key of wanted) if (!outputs?.status(key)) wanted.delete(key)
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
  function leave() {
    streaming = false
    outputs?.dispose()
    outputs = undefined
    wanted.clear()
    status.textContent = ''
    return finish()
  }
  return { refresh, leave }
}
