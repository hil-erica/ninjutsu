import { type bindMessage, onLanguage, t } from '../i18n'
import { restoreCameras } from '../config/devices'
import type { Preferences } from '../config/preferences'
import { type ActiveCamera, previewCamera } from '../media/camera-preview'
import { bindCameraDrag } from './reorder'
import { element, placeItem, select } from './dom'

function audioOptions(id: string, devices: MediaDeviceInfo[], saved: string) {
  const list = select(id)
  const options = devices.map((d, i) => new Option(d.label || 'Device ' + (i + 1), d.deviceId))
  if (!options.length) {
    const fallback = new Option(t('既定の機器'), 'default')
    fallback.dataset.fallback = 'true'
    options.push(fallback)
  }
  if (id === 'mic_list') options.push(new Option(t('音声を送らない'), 'none'))
  list.replaceChildren(...options)
  const match = options.find(option => option.text === saved || option.value === saved)
  if (match) match.selected = true
}

type Camera = ReturnType<typeof restoreCameras>[number]

function cameraView(camera: Camera, activeCamera: ActiveCamera, move: (el: HTMLElement, to: Element | null) => void) {
  const row = document.createElement('div')
  row.className = 'camera'
  const preview = document.createElement('div')
  preview.className = 'camera-preview'
  const video = document.createElement('video')
  video.muted = video.autoplay = video.playsInline = true
  video.draggable = false
  video.setAttribute('aria-label', camera.label)
  const hint = document.createElement('span')
  preview.append(video, hint)

  const label = document.createElement('label')
  label.className = 'check'
  const toggle = document.createElement('input')
  toggle.type = 'checkbox'
  toggle.checked = camera.checked
  const name = document.createElement('span')
  name.textContent = name.title = camera.label
  label.append(toggle, name)
  const left = document.createElement('button')
  const right = document.createElement('button')
  left.type = right.type = 'button'
  left.onclick = () => move(row, row.previousElementSibling)
  right.onclick = () => move(row, row.nextElementSibling)
  row.append(preview, label, left, right)

  let capture: AbortController | undefined
  let pending: ReturnType<typeof previewCamera> | undefined
  let failed = false
  function translate() {
    preview.title = t('ドラッグしてカメラの順序を変更')
    left.textContent = t('← 左へ')
    right.textContent = t('右へ →')
    hint.textContent = failed ? t('映像を取得できません。権限と使用状況を確認してください。')
      : !capture ? t('プレビュー停止中') : ''
    hint.hidden = !hint.textContent
  }
  function stop() {
    capture?.abort()
    capture = undefined
    pending = undefined
    failed = false
    translate()
  }
  function start() {
    if (capture && !failed) return
    stop()
    capture = new AbortController()
    translate()
    pending = previewCamera(video, camera.videoid, activeCamera, Number(select('camera_resolution').value), capture.signal, () => {
      failed = true
      toggle.checked = camera.checked = false
      toggle.disabled = true
      translate()
    })
  }
  toggle.onchange = () => {
    camera.checked = toggle.checked
    if (toggle.checked) start()
    else stop()
  }
  function updateOrder() {
    left.disabled = !row.previousElementSibling
    right.disabled = !row.nextElementSibling
  }
  translate()
  function refreshResolution() {
    if (!capture || failed || activeCamera(camera.videoid)) return
    stop()
    start()
  }
  return { row, camera, updateOrder, translate, start, stop, refreshResolution, ready: () => pending }
}

export function bindDevices(initial: Preferences, status: ReturnType<typeof bindMessage>, activeCamera: ActiveCamera,
  changed: () => void) {
  const button = element<HTMLButtonElement>('devices_button')
  const permissions = element<HTMLButtonElement>('permissions')
  const list = element('local_cameras')
  let views: ReturnType<typeof cameraView>[] | undefined
  let generation = 0
  audioOptions('mic_list', [], initial.mic)
  audioOptions('speaker_list', [], initial.speaker)
  function selection() {
    function label(id: string, saved: string) {
      const field = select(id)
      if (field.value === 'none') return 'none'
      return views ? field.selectedOptions[0]?.label ?? '' : saved
    }
    return {
      cameras: views ? views.filter(v => v.camera.checked).map(v => v.camera) : initial.cameras,
      mic: label('mic_list', initial.mic),
      speaker: label('speaker_list', initial.speaker),
    }
  }
  // Both buttons and drag use the same order. previewIndex stays with its device.
  function move(row: HTMLElement, target: Element | null) {
    if (!views || !target) return
    const from = views.findIndex(view => view.row === row)
    const to = views.findIndex(view => view.row === target)
    if (from < 0 || to < 0 || from === to) return
    const before = from < to ? target.nextElementSibling : target
    placeItem(list, row, before)
    views.splice(to, 0, ...views.splice(from, 1))
    views.forEach(view => view.updateOrder())
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const cancelDrag = bindCameraDrag(list, move)
  function stop() {
    generation++
    cancelDrag()
    views?.forEach(view => view.stop())
    list.inert = permissions.disabled = button.disabled = false
  }
  async function enumerate(requestPermission: boolean) {
    stop()
    const run = generation
    list.inert = permissions.disabled = button.disabled = true
    changed()
    const media = navigator.mediaDevices
    try {
      let devices = await media.enumerateDevices()
      if (run !== generation) return
      // Without camera permission Chrome may expose just one anonymous device.
      // Ask once before building the list so each preview targets its own ID.
      const anonymous = devices.some(d => d.kind === 'videoinput' && !d.deviceId)
      const requests: string[] = []
      if (requestPermission) requests.push('audio')
      if (anonymous || (requestPermission && !devices.some(d => d.kind === 'videoinput' && d.label))) requests.push('video')
      for (const kind of requests) {
        try {
          const stream = await media.getUserMedia({ [kind]: true })
          stream.getTracks().forEach(track => track.stop())
        } catch { /* Camera-only and microphone-only setups remain usable. */ }
        if (run !== generation) return
      }
      if (anonymous || requestPermission) devices = await media.enumerateDevices()
      if (run !== generation) return
      const saved = selection()
      const ofKind = (kind: MediaDeviceKind) => devices.filter(d => d.kind === kind)
      audioOptions('mic_list', ofKind('audioinput'), saved.mic)
      audioOptions('speaker_list', ofKind('audiooutput'), saved.speaker)
      const cameras = restoreCameras(ofKind('videoinput').map((device, i) => ({
        label: device.label || 'Camera ' + (i + 1), videoid: device.deviceId,
      })), saved.cameras)
      views = cameras.map(camera => cameraView(camera, activeCamera, move))
      list.replaceChildren(...views.map(view => view.row))
      list.scrollLeft = 0
      for (const view of views) {
        view.updateOrder()
        if (view.camera.videoid) view.start()
      }
      if (views.length) list.scrollIntoView({ block: 'nearest' })
      if (cameras.some(c => !c.videoid)) status('カメラへのアクセスを許可して、機器一覧を再取得してください。')
      else status('カメラ {n} 台。映像をドラッグして順序を変更できます。', { n: cameras.length })
    } catch {
      if (run === generation) status('機器一覧を取得できません。ブラウザの権限と接続先を確認してください。')
    } finally {
      if (run === generation) {
        list.inert = permissions.disabled = button.disabled = false
        changed()
      }
    }
  }
  button.onclick = () => { void enumerate(false) }
  select('camera_resolution').onchange = () => views?.forEach(view => view.refreshResolution())
  permissions.onclick = () => { void enumerate(true) }
  onLanguage(() => {
    for (const id of ['mic_list', 'speaker_list']) {
      const list = select(id)
      for (const option of list.options) {
        if (option.value === 'none') option.text = t('音声を送らない')
        if (option.dataset.fallback) option.text = t('既定の機器')
      }
    }
    views?.forEach(view => view.translate())
  })
  window.addEventListener('pagehide', stop)
  return {
    selection, stop,
    get listed() { return !!views },
    async waitForPreviews() {
      const selected = views?.filter(v => v.camera.checked) ?? []
      const transfers = await Promise.all(selected.map(v => v.ready()))
      return () => {
        const tracks = new Map<string, MediaStreamTrack>()
        selected.forEach((v, i) => {
          const track = v.camera.checked && transfers[i]?.()
          if (track) tracks.set(v.camera.videoid, track)
        })
        return tracks
      }
    },
    get loading() { return button.disabled },
    preview() {
      if (button.disabled) return
      if (!views || views.some(view => !view.camera.videoid)) void enumerate(false)
      else views.forEach(view => { if (view.camera.checked) view.start() })
    },
    showActive() {
      views?.forEach(view => { if (activeCamera(view.camera.videoid)) view.start() })
    },
  }
}
