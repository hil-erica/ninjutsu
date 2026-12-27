import { bindMessage, onLanguage, t } from '../i18n'
import { element } from './dom'
import { bindToolWindow } from './tool-window'
import styles from './map.css?inline'

type Plan = { url: string; name: string }

// The two views share the local image but have independent pan and zoom.
// No reference to a session, camera, or command sender is passed to a view.
function mapView(parent: HTMLElement) {
  const doc = parent.ownerDocument
  const style = doc.createElement('style')
  style.textContent = styles
  const root = doc.createElement('div')
  root.className = 'map-view'
  const actions = doc.createElement('div')
  actions.className = 'map-actions'
  const surface = doc.createElement('div')
  surface.className = 'map-surface'
  surface.tabIndex = 0
  const img = doc.createElement('img')
  img.hidden = true
  img.draggable = false
  const hint = doc.createElement('span')
  surface.append(hint, img)
  const name = doc.createElement('span')
  name.className = 'map-name'
  const zoom = doc.createElement('output')
  function button(action: () => void) {
    const node = doc.createElement('button')
    node.type = 'button'
    node.onclick = action
    return node
  }
  const minus = button(() => scale(factor / 1.5))
  const plus = button(() => scale(factor * 1.5))
  const fit = button(reset)
  minus.textContent = '−'
  plus.textContent = '+'
  actions.append(minus, zoom, plus, fit, name)
  root.append(actions, surface)
  parent.append(style, root)

  let factor = 1, x = 0, y = 0
  function render() {
    minus.disabled = factor <= 1
    plus.disabled = img.hidden || factor >= 16
    fit.disabled = img.hidden
    zoom.textContent = Math.round(factor * 100) + '%'
    surface.classList.toggle('zoomed', factor > 1)
    if (img.hidden || !img.naturalWidth || !surface.clientWidth || !surface.clientHeight) return
    const w = surface.clientWidth, h = surface.clientHeight
    const ratio = factor * Math.min(w / img.naturalWidth, h / img.naturalHeight)
    const bound = (value: number, size: number) => Math.sign(value) * Math.min(Math.abs(value), Math.max(0, size / 2))
    x = bound(x, img.naturalWidth * ratio - w)
    y = bound(y, img.naturalHeight * ratio - h)
    img.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + factor + ')'
  }
  function reset() { x = y = 0; factor = 1; render() }
  function scale(value: number, cx = 0, cy = 0) {
    const next = Math.min(16, Math.max(1, value))
    x = cx + (x - cx) * next / factor
    y = cy + (y - cy) * next / factor
    factor = next
    render()
  }
  surface.addEventListener('wheel', event => {
    if (img.hidden || event.ctrlKey) return
    event.preventDefault()
    const box = surface.getBoundingClientRect()
    scale(factor * (event.deltaY < 0 ? 1.2 : 1 / 1.2),
      event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2)
  }, { passive: false })
  let dx = 0, dy = 0
  surface.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary || img.hidden) return
    surface.setPointerCapture(event.pointerId)
    dx = event.clientX - x
    dy = event.clientY - y
  }
  surface.onpointermove = event => {
    if (!surface.hasPointerCapture(event.pointerId)) return
    x = event.clientX - dx
    y = event.clientY - dy
    render()
  }
  surface.ondblclick = reset
  surface.onkeydown = event => {
    if (img.hidden) return
    switch (event.key) {
      case '+': case '=': plus.click(); break
      case '-': minus.click(); break
      case '0': reset(); break
      case 'ArrowLeft': x += 40; break
      case 'ArrowRight': x -= 40; break
      case 'ArrowUp': y += 40; break
      case 'ArrowDown': y -= 40; break
      default: return
    }
    event.preventDefault()
    render()
  }
  const size = new ResizeObserver(render)
  size.observe(surface)
  img.onload = reset
  const off = onLanguage(() => {
    if (doc !== document) {
      doc.documentElement.lang = document.documentElement.lang
      doc.title = t('地図') + ' | ' + t('影分身')
    }
    fit.textContent = t('全体表示')
    minus.title = t('縮小')
    plus.title = t('拡大')
    plus.setAttribute('aria-label', plus.title)
    minus.setAttribute('aria-label', minus.title)
    surface.setAttribute('aria-label', t('地図'))
    hint.textContent = t('このPCの平面図を開いてください。画像は送信されません。')
  })
  function set(plan?: Plan) {
    img.hidden = !plan
    hint.hidden = !!plan
    if (plan) img.src = plan.url
    else img.removeAttribute('src')
    name.title = name.textContent = img.alt = plan?.name ?? ''
    reset()
  }
  set()
  return { actions, set, dispose() { off(); size.disconnect() } }
}

export function bindMap() {
  const panel = element('map-panel')
  const primary = mapView(panel)
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/png,image/jpeg,image/webp,image/bmp'
  input.hidden = true
  const open = document.createElement('button')
  const separate = document.createElement('button')
  const error = document.createElement('span')
  error.setAttribute('role', 'alert')
  const message = bindMessage(error)
  primary.actions.prepend(input, open)
  primary.actions.append(separate, error)
  let plan: Plan | undefined
  let popup: Window | null = null
  let child: ReturnType<typeof mapView> | undefined
  let version = 0
  const show = bindToolWindow(element('map-toggle'), panel)
  onLanguage(() => {
    open.textContent = t('平面図を開く')
    separate.textContent = t('別窓')
  })
  function replace(next?: Plan) {
    const old = plan
    plan = next
    primary.set(next)
    child?.set(next)
    separate.disabled = !next
    if (old) URL.revokeObjectURL(old.url)
  }
  replace()
  open.onclick = () => input.click()
  input.onchange = async () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    const request = ++version
    message()
    const url = URL.createObjectURL(file)
    try {
      if (!input.accept.split(',').includes(file.type)) throw new Error('Unsupported image')
      const img = new Image()
      img.src = url
      await img.decode()
    } catch {
      URL.revokeObjectURL(url)
      if (request === version) message('平面図を読み込めません。PNG、JPEG、WebP、BMP を選択してください。')
      return
    }
    if (request === version) replace({ url, name: file.name })
    else URL.revokeObjectURL(url)
  }
  separate.onclick = () => {
    if (!plan) return
    if (popup && !popup.closed) { popup.focus(); return }
    const win = window.open('', '_blank', 'width=920,height=680')
    if (!win) { message('別窓を開けません。ブラウザの設定を確認してください。'); return }
    message()
    popup = win
    win.document.body.style.cssText = 'margin:0;height:100dvh;display:flex'
    const view = child = mapView(win.document.body)
    view.set(plan)
    win.addEventListener('pagehide', () => {
      view.dispose()
      if (popup === win) { popup = null; child = undefined }
    }, { once: true })
  }
  return () => {
    ++version
    show(false)
    popup?.close()
    child?.dispose()
    popup = null
    child = undefined
    message()
    replace()
  }
}
