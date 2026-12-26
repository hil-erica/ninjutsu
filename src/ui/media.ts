import type { Workspace } from '../app/workspace'
import { element, input, select } from './dom'
import type { Feed } from '../media/capture'
import { bindPointer } from './pointer'
import { bindDrawings } from './drawings'

interface View { track: MediaStreamTrack; update(): void; close(): void }

export function feeds(app: Workspace) {
  const feeds: Feed[] = [...app.media.inputs.values()]
  for (const { publication, sender, track } of app.remote.values()) {
    feeds.push({ key: publication.id, source: publication.source, track, sender })
  }
  return feeds
}

function button(label: string, action: () => void) {
  const node = document.createElement('button')
  node.textContent = label
  node.onclick = action
  return node
}

function createView(app: Workspace, { key, source, track, sender, previewIndex }: Feed): View {
  const card = document.createElement('article')
  const bar = document.createElement('div')
  bar.className = 'tools'
  const name = document.createElement('strong')
  const label = { audio: 'マイク', camera: 'カメラ', share_display: '画面共有', share_audio: '共有音声', data: '' }[source.kind]
  name.textContent = (sender?.name ?? '自分') + ' · ' + label + (source.kind === 'camera' ? ' ' + source.track : '')
  bar.append(name)
  if (!sender && source.kind === 'camera') {
    const camera = app.settings.cameras?.[source.track]
    bar.append((camera?.label ?? '') + ' · 録画番号 ' + (previewIndex ?? source.track))
  }
  const toggle = document.createElement('input')
  if (!sender && (source.kind === 'camera' || source.kind === 'audio')) {
    toggle.type = 'checkbox'
    const field = document.createElement('label')
    field.className = 'check'
    field.append(toggle, ' 送信 ON')
    toggle.onchange = async () => {
      toggle.disabled = true
      try { await app.media.enable(key, toggle.checked) }
      catch { element('activity').textContent = '送信の切替に失敗しました。' }
      finally { toggle.disabled = false }
    }
    bar.append(field)
  }
  card.append(bar)
  const player = document.createElement(track.kind === 'audio' ? 'audio' : 'video')
  player.muted = !sender || track.kind === 'video'
  player.autoplay = true
  player.srcObject = new MediaStream([track])
  if (player instanceof HTMLVideoElement) {
    player.playsInline = true
    if (sender || source.kind === 'share_display') {
      const pointer = bindPointer(player, () => ({
        remotepeerid: sender?.name ?? app.settings.user,
        trackid: source.kind === 'camera' ? source.track : -1,
        hand: select('hand').value,
        current: () => input('teleop').checked && (sender ? app.endpoint.session.accepts(sender) : app.media.inputs.has(key)),
        send: op => { app.send(op) },
      }))
      const teleop = input('teleop')
      teleop.addEventListener('change', pointer.reset)
      card.addEventListener('dispose', () => {
        teleop.removeEventListener('change', pointer.reset)
        pointer.dispose()
      })
    }
    card.classList.add('video-track')
    const tracks = element('tracks')
    const promote = button('メインへ', () => {
      if (card.classList.contains('primary')) {
        const next = tracks.querySelector('article.video-track:not(.primary)')
        if (!next) return
        card.classList.remove('primary')
        next.classList.add('primary')
        tracks.append(card)
      } else {
        tracks.querySelector('.primary')?.classList.remove('primary')
        card.classList.add('primary')
      }
      updateTitles()
    })
    const size = document.createElement('input')
    size.type = 'range'
    size.min = '30'
    size.max = '100'
    size.value = '100'
    size.setAttribute('aria-label', '映像サイズ')
    size.oninput = () => { card.style.setProperty('--video-width', size.value + '%') }
    promote.className = 'promote'
    if (sender) {
      card.classList.add('received')
      if (!tracks.querySelector('article.received')) {
        tracks.querySelector('.primary')?.classList.remove('primary')
        card.classList.add('primary')
      }
    }
    bar.append(promote, button('上へ', () => {
      const previous = card.previousElementSibling
      if (previous) previous.before(card)
    }), button('拡大 / 戻す', () => card.classList.toggle('expanded')), size)
    if (source.kind === 'share_display') {
      let popup: Window | null = null
      const ready = (event: MessageEvent) => {
        if (!popup || event.source !== popup || event.origin !== location.origin || event.data !== 'ninjutsu:display') return
        const screen = popup.document.querySelector('video')
        if (screen) { screen.muted = true; screen.srcObject = player.srcObject; void screen.play().catch(() => {}) }
      }
      window.addEventListener('message', ready)
      const view = button('別窓', () => {
        if (popup && !popup.closed) { popup.focus(); return }
        popup = window.open('./sharedscreen.html', '_blank', 'width=900,height=600')
        if (!popup) { element('activity').textContent = '別窓を開けません。ブラウザの設定を確認してください。'; return }
      })
      bar.append(view)
      card.addEventListener('dispose', () => { window.removeEventListener('message', ready); popup?.close() })
    }
  } else if (sender) {
    // Each audio publication plays once, independently of the number of video elements.
    player.controls = true
    const output = select('speaker_list').cloneNode(true) as HTMLSelectElement
    output.id = ''
    output.value = app.settings.speakerId
    output.setAttribute('aria-label', '再生機器')
    const change = async () => {
      if (typeof player.setSinkId === 'function' && output.value) {
        try { await player.setSinkId(output.value) }
        catch { element('activity').textContent = '出力先を変更できませんでした。' }
      }
    }
    output.onchange = change
    void change()
    bar.append(output)
  }
  if (sender || track.kind === 'video') card.append(player)
  const drawing = sender && player instanceof HTMLVideoElement
    ? bindDrawings(player, source.kind === 'camera' ? source.track : -1) : undefined
  element('tracks').append(card)
  return {
    track,
    update() {
      drawing?.update(app, sender)
      toggle.checked = app.media.inputs.get(key)?.enabled ?? false
      player.classList.toggle('operable', !!sender && input('teleop').checked)
    },
    close() {
      drawing?.dispose()
      card.dispatchEvent(new Event('dispose'))
      player.pause()
      player.srcObject = null
      card.remove()
    },
  }
}

function updateTitles() {
  const cards = [...element('tracks').querySelectorAll<HTMLElement>('.video-track')]
  if (!cards.some(card => card.classList.contains('primary'))) {
    const first = cards.find(card => card.classList.contains('received')) ?? cards[0]
    first?.classList.add('primary')
  }
  for (const card of cards) {
    const action = card.querySelector<HTMLButtonElement>('.promote')!
    action.hidden = cards.length < 2
    action.textContent = card.classList.contains('primary') ? 'サブへ' : 'メインへ'
  }
}

export function bindMedia(current: () => Workspace | undefined) {
  const views = new Map<string, View>()
  const share = element<HTMLButtonElement>('share-screen')
  share.onclick = async () => {
    const app = current()
    if (!app) return
    share.disabled = true
    try {
      if (app.media.inputs.has('display')) await app.media.stopShare()
      else await app.media.share(navigator.mediaDevices)
    } catch { element('activity').textContent = '画面共有がキャンセルされたか、開始できませんでした。' }
    finally { share.disabled = false }
  }
  function refresh() {
    const app = current()
    const available = app ? feeds(app) : []
    share.textContent = app?.media.inputs.has('display') ? '共有停止' : '画面共有'
    for (const [key, view] of views) {
      if (available.some(feed => feed.key === key && feed.track === view.track)) continue
      view.close()
      views.delete(key)
    }
    if (!app) return
    for (const feed of available) {
      if (!views.has(feed.key)) views.set(feed.key, createView(app, feed))
      views.get(feed.key)!.update()
    }
    updateTitles()
  }
  input('teleop').addEventListener('change', refresh)
  return refresh
}
