import {bindWheel} from './actionWheel'
import { videoScene } from './scene'
import type { Workspace } from '../app/workspace'
import { closeOnBackdrop, element, input, select } from './dom'
import { PublicationLimitError } from '../media/sources'
import type { Sender } from '../control/route'
import type { Feed } from '../media/capture'
import { bindVideoLayout, type VideoLayout, videoWindow } from './video-layout'
import { bindPointer } from './pointer'
import { bindDrawings } from './drawings'
import { bindAudioPanel } from './audio-panel'
import { bindToolWindow } from './tool-window'
import { t, onLanguage } from '../i18n'

function reportMediaError(error: unknown, fallback: string) {
  element('activity').textContent = error instanceof PublicationLimitError
    ? t('送信は制御データを含めて最大 {limit} 本です。現在の選択は {count} 本です。', { count: error.count, limit: error.limit })
    : fallback
}

interface View { card: HTMLElement; track?: MediaStreamTrack; sender?: Sender; update(): void; close(): void }

export function feeds(app: Workspace) {
  const feeds: Feed[] = [...app.media.inputs.values()]
  for (const { publication, sender, track } of app.remote.values()) {
    feeds.push({ key: publication.id, source: publication.source, track, sender })
  }
  return feeds
}

function button(label: string, action: () => void) {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  node.onclick = action
  return node
}

let sequence = 0

// The dialog belongs to this track. The browser's top layer keeps it out of
// grid sizing and above the scrollable panes, even in an expanded view.
function videoSettings(card: HTMLElement, bar: HTMLElement, title: () => string) {
  const dialog = document.createElement('dialog')
  dialog.className = 'tile-settings'
  dialog.id = 'video-settings-' + ++sequence
  const heading = document.createElement('h2')
  heading.id = dialog.id + '-title'
  dialog.setAttribute('aria-labelledby', heading.id)
  const close = button('×', () => dialog.close())
  const gear = button('⚙︎', () => dialog.showModal())
  gear.className = 'video-settings'
  gear.setAttribute('aria-haspopup', 'dialog')
  gear.setAttribute('aria-controls', dialog.id)
  const header = document.createElement('div')
  header.className = 'section-head'
  header.append(heading, close)
  const controls = document.createElement('div')
  controls.className = 'tile-controls'
  dialog.append(header, controls)
  closeOnBackdrop(dialog)
  card.addEventListener('dispose', () => dialog.close(), { once: true })
  bar.append(gear)
  card.append(dialog)
  function translate() {
    heading.textContent = title()
    gear.title = t('映像設定')
    gear.setAttribute('aria-label', gear.title + ' · ' + title())
    close.setAttribute('aria-label', t('閉じる'))
  }
  function action(run: () => void) {
    const control = button('', () => { dialog.close(); run() })
    controls.append(control)
    return control
  }
  return { controls, action, translate }
}

function placementControls(card: HTMLElement, settings: ReturnType<typeof videoSettings>, { moveVideo }: VideoLayout) {
  const promote = settings.action(() => moveVideo(card, 'pane'))
  promote.className = 'promote'
  const up = settings.action(() => moveVideo(card, 'up'))
  const down = settings.action(() => moveVideo(card, 'down'))
  return () => {
    promote.textContent = card.classList.contains('primary') ? t('サブへ') : t('メインへ')
    up.textContent = t('上へ')
    down.textContent = t('下へ')
  }
}

// A placeholder represents a connection, never an additional media source.
// Keep it out of audio playback, pointer handling, capture and the transport.
function soundTile(app: Workspace, sender: Sender, layout: VideoLayout, previous?: HTMLElement): View {
  const card = document.createElement('article')
  card.className = 'video-track sound-only'
  const viewport = document.createElement('div')
  viewport.className = 'viewport'
  const picture = document.createElement('div')
  picture.className = 'picture'
  const image = new Image()
  image.src = './pics/soundonly.png'
  image.alt = ''
  image.draggable = false
  const bar = document.createElement('div')
  bar.className = 'video-caption'
  const name = document.createElement('strong')
  bar.append(name)
  picture.append(image, bar)
  viewport.append(picture)
  card.append(viewport)
  const title = () => sender.name + ' · ' + ([...app.remote.values()].some(item =>
    item.sender.generation === sender.generation && item.track.kind === 'audio') ? t('音声のみ') : t('映像なし'))
  const settings = videoSettings(card, bar, title)
  const placement = placementControls(card, settings, layout)
  layout.placeVideo(card, true, previous)
  const update = () => {
    name.textContent = name.title = title()
    settings.translate()
    placement()
  }
  const off = onLanguage(update)
  return { card, sender, update, close() {
    off()
    card.dispatchEvent(new Event('dispose'))
    card.remove()
  } }
}

function createView(app: Workspace, { key, source, track, sender, previewIndex }: Feed, layout: VideoLayout, previous?: HTMLElement): View {
  const card = document.createElement('article')
  const bar = document.createElement('div')
  bar.className = 'tools'
  const name = document.createElement('strong')
  const translate: (() => void)[] = []
  const camera = !sender && source.kind === 'camera' ? app.settings.cameras?.[source.track] : undefined
  const title = () => {
    const label = { audio: t('マイク'), camera: t('カメラ'), share_display: t('画面共有'), share_audio: t('共有音声'), data: '' }[source.kind]
    const device = !sender && source.kind === 'camera' ? (app.settings.unityWindowId
      ? 'MiracleHuman' : app.settings.testMedia ? t('テスト映像') : camera?.label) : ''
    return (sender?.name ?? t('自分')) + ' · ' + label + (source.kind === 'camera' ? ' ' + source.track : '') +
      (device ? ' · ' + device : '')
  }
  translate.push(() => { name.textContent = name.title = title() })
  bar.append(name)
  const outgoing = !sender && source.kind === 'camera'
  const settings = track.kind === 'video' && !outgoing ? videoSettings(card, bar, title) : undefined
  if (settings) translate.push(settings.translate)
  if (!sender && source.kind === 'camera') {
    const info = document.createElement('span')
    const index = previewIndex ?? source.track
    translate.push(() => { info.textContent = t('録画番号') + ' ' + index })
    bar.append(info)
  }
  const toggle = document.createElement('input')
  if (!sender && (source.kind === 'camera' || source.kind === 'audio')) {
    toggle.type = 'checkbox'
    const field = document.createElement('label')
    field.className = 'check'
    const text = document.createElement('span')
    translate.push(() => { text.textContent = t('送信 ON') })
    field.append(toggle, text)
    toggle.onchange = async () => {
      toggle.disabled = true
      try { await app.media.enable(key, toggle.checked) }
      catch (error) {
        toggle.checked = app.media.inputs.get(key)?.enabled ?? false
        reportMediaError(error, t('送信の切替に失敗しました。'))
      }
      finally { toggle.disabled = false }
    }
    const container = settings?.controls ?? bar
    container.append(field)
  }
  const player = document.createElement(track.kind === 'audio' ? 'audio' : 'video')
  player.muted = !sender || track.kind === 'video' || !!app.settings.debugSide
  player.autoplay = true
  const stream = new MediaStream([track])
  if (!outgoing) player.srcObject = stream
  const localShare = !sender && source.kind === 'share_display'
  const teleop = input('teleop')
  const receivers = localShare ? document.createElement('span') : undefined
  if (outgoing) {
    card.append(player, bar)
    element('outgoing-cameras').append(card)
  } else if (player instanceof HTMLVideoElement) {
    player.playsInline = true
    if (localShare && receivers) {
      const label = document.createElement('label')
      label.className = 'check'
      toggle.type = 'checkbox'
      toggle.className = 'share-operation'
      const text = document.createElement('span')
      translate.push(() => { text.textContent = t('共有画面を操作') })
      receivers.className = 'share-recipients'
      label.append(toggle, text)
      settings!.controls.append(label, receivers)
    }
    if (sender || localShare) {
      const pointer = bindPointer(player, () => {
        const hand = select('hand').value
        if (sender) return {
          remotepeerid: sender.name,
          trackid: source.kind === 'camera' ? source.track : -1,
          hand,
          current: () => teleop.checked && app.endpoint.session.accepts(sender),
          send: op => { app.send(op,key) },
        }
        if (!teleop.checked || !toggle.checked) return
        const gesture = app.shareGesture(track)
        return {
          remotepeerid: app.settings.user, trackid: -1, hand,
          current: () => teleop.checked && toggle.checked && gesture.current(),
          send: gesture.send,
        }
      })
      if (localShare) toggle.onchange = () => {
        pointer.reset()
        player.classList.toggle('operable', teleop.checked && toggle.checked && !!app.shareTargets.length)
      }
      teleop.addEventListener('change', pointer.reset)
      card.addEventListener('dispose', () => {
        teleop.removeEventListener('change', pointer.reset)
        pointer.dispose()
      })
    }
    card.classList.add('video-track')
    translate.push(placementControls(card, settings!, layout))
    const size = document.createElement('input')
    size.type = 'range'
    size.min = '30'
    size.max = size.value = '100'
    const expand = settings!.action(() => {
      card.classList.toggle('expanded')
      updateExpansion()
    })
    const separate = settings!.action(videoWindow(player, title, card))
    const sizeLabel = document.createElement('label')
    const sizeText = document.createElement('span')
    sizeLabel.append(sizeText, size)
    settings!.controls.append(sizeLabel)
    size.oninput = () => card.style.setProperty('--video-width', size.value + '%')
    function updateExpansion() {
      expand.textContent = card.classList.contains('expanded') ? t('元に戻す') : t('拡大')
    }
    translate.push(() => {
      separate.textContent = t('別窓')
      sizeText.textContent = t('映像サイズ')
      updateExpansion()
    })
    const viewport = document.createElement('div')
    viewport.className = 'viewport'
    const picture = document.createElement('div')
    picture.className = 'picture'
    // Keep the overlay outside the video's pointer target but inside its fitted bounds.
    bar.className = 'video-caption'
    if (localShare) {
      const frame = document.createElement('div')
      frame.className = 'frame'
      frame.append(player)
      picture.append(frame, bar)
    } else picture.append(player, bar)
    viewport.append(picture)
    card.append(viewport)
    // CSS fits the intrinsic aspect ratio to the pane. No window resize loop.
    player.onresize = () => {
      if (player.videoHeight) viewport.style.setProperty('--ratio', String(player.videoWidth / player.videoHeight))
    }
    layout.placeVideo(card, !!sender, previous)
  } else if (sender) {
    // Each audio publication plays once, independently of the number of video elements.
    player.controls = true
    if (app.settings.debugSide) {
      const meter = document.createElement('meter')
      translate.push(() => meter.setAttribute('aria-label', t('受信音量')))
      const sound = button('', () => {
        player.muted = !player.muted
        if (!player.muted) void player.play().catch(() => { player.muted = true })
      })
      const updateSound = () => { sound.textContent = player.muted ? t('受信音を出す') : t('受信音を消す') }
      player.onvolumechange = updateSound
      translate.push(updateSound)
      bar.append(meter, sound)
    }
    const output = select('speaker_list').cloneNode(true) as HTMLSelectElement
    output.id = ''
    output.value = app.settings.speakerId
    translate.push(() => {
      output.setAttribute('aria-label', t('再生機器'))
      if (output.options[0]?.dataset.fallback) output.options[0].text = t('既定の機器')
    })
    const change = async () => {
      if (typeof player.setSinkId === 'function' && output.value) {
        try { await player.setSinkId(output.value) }
        catch { element('activity').textContent = t('出力先を変更できませんでした。') }
      }
    }
    output.onchange = change
    void change()
    bar.append(output)
  }
  if (player instanceof HTMLAudioElement) {
    card.append(bar)
    if (sender) card.append(player)
    element('audio-tracks').append(card)
  }
  const hub=app.v2
  const disposeWheel=sender&&hub&&!hub.robot&&player instanceof HTMLVideoElement&&source.kind==='camera'
    ? bindWheel(player,()=>{
        const link=hub.links.get(sender.generation)
        if(teleop.checked&&link&&link.peer.memberId===sender.memberId&&app.endpoint.session.accepts(sender))return {hub,link}
      }) : undefined
  const scene = sender && app.v2 && player instanceof HTMLVideoElement && source.kind==='camera' && source.track===0
    ? videoScene(player,app.v2,sender.generation,key,()=>teleop.checked) : undefined
  const drawing = sender && player instanceof HTMLVideoElement
    ? bindDrawings(player, source.kind === 'camera' ? source.track : -1) : undefined
  const actions = card.querySelector('.track-actions')
  if (actions) card.append(actions)
  const unsubscribe = onLanguage(() => translate.forEach(render => render()))
  return {
    card, track, sender,
    update() {
      if (outgoing) {
        const preview = element('device-panel').hidden ? null : stream
        if (player.srcObject !== preview) player.srcObject = preview
      }
      drawing?.update(app, sender, key)
      scene?.update()
      if (receivers) {
        const targets = app.shareTargets
        const names = targets.map(target => target.name).join(', ')
        receivers.textContent = t('送信先') + ' · ' + (names || (app.choices.length ? t('送信先を選択') : t('メインに相手なし')))
        player.classList.toggle('operable', teleop.checked && toggle.checked && !!targets.length)
      } else {
        toggle.checked = app.media.inputs.get(key)?.enabled ?? false
        player.classList.toggle('operable', !!sender && teleop.checked)
      }
    },
    close() {
      unsubscribe()
      disposeWheel?.()
      scene?.dispose()
      drawing?.dispose()
      card.dispatchEvent(new Event('dispose'))
      player.pause()
      player.srcObject = null
      card.remove()
    },
  }
}

export function bindMedia(current: () => Workspace | undefined) {
  const layout = bindVideoLayout(() => syncMain(true))
  const refreshAudio = bindAudioPanel(current)
  const views = new Map<string, View>()
  const showDevice = bindToolWindow(element('edit'), element('device-panel'), () => {
    for (const view of views.values()) view.update()
  })
  const placeholders = new Map<number, View>()
  const main = element('main')
  function syncMain(moved = false) {
    const senders: Sender[] = []
    for (const view of [...views.values(), ...placeholders.values()]) {
      if (view.sender && view.card.parentElement === main) senders.push(view.sender)
    }
    current()?.setMain(senders, moved)
  }
  const share = element<HTMLButtonElement>('share-screen')
  const shareScreen = async () => {
    const app = current()
    if (!app) return
    share.disabled = true
    try {
      if (app.media.inputs.has('display')) await app.media.stopShare()
      else await app.media.share(navigator.mediaDevices)
    } catch (error) { reportMediaError(error, t('画面共有がキャンセルされたか、開始できませんでした。')) }
    finally { share.disabled = false }
  }
  function refresh() {
    const app = current()
    if (!app) {
      showDevice(false)
      layout.reset()
    }
    const available = app ? feeds(app) : []
    share.classList.toggle('sharing', !!app?.media.inputs.has('display'))
    const videos = new Set(available.filter(feed => feed.track.kind === 'video').map(feed => feed.sender?.generation))
    const missing = app?.settings.live ? app.recipients.filter(peer => !videos.has(peer.generation)) : []
    // Swap a camera and its SoundOnly tile in place. In particular a Sub peer
    // must never enter Main just because its video was muted or republished.
    const retiring: View[] = []
    for (const [key, view] of views) {
      if (available.some(feed => feed.key === key && feed.track === view.track)) continue
      retiring.push(view)
      views.delete(key)
    }
    for (const [id, view] of placeholders) {
      if (missing.some(peer => peer.generation === id)) continue
      retiring.push(view)
      placeholders.delete(id)
    }
    const positions = new Map<number, HTMLElement>()
    for (const view of retiring) {
      if (view.sender && view.card.classList.contains('received')) {
        const id = view.sender.generation
        if (!positions.has(id) || view.card.parentElement === main) positions.set(id, view.card)
      }
    }
    if (app) {
      for (const feed of available) {
        if (!views.has(feed.key)) {
          const id = feed.track.kind === 'video' ? feed.sender?.generation : undefined
          views.set(feed.key, createView(app, feed, layout, id === undefined ? undefined : positions.get(id)))
          if (id !== undefined) positions.delete(id)
        }
      }
      for (const peer of missing) {
        const id = peer.generation
        if (!placeholders.has(id)) placeholders.set(id, soundTile(app, peer, layout, positions.get(id)))
        placeholders.get(id)!.update()
      }
    }
    retiring.forEach(view => view.close())
    element('no-cameras').hidden = !!element('outgoing-cameras').childElementCount
    syncMain()
    for (const view of views.values()) view.update()
    refreshAudio()
  }
  input('teleop').addEventListener('change', refresh)
  return { refresh, share: shareScreen, showDevice }
}
