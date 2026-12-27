import { onLanguage, t } from '../i18n'
import { element } from './dom'

// Tool windows float over the stage. Moving or resizing one never changes
// the camera grid, pointer coordinates, or the lifetime of a media track.
let layer = 1

export function bindToolWindow(trigger: HTMLElement, panel: HTMLElement, change?: (open: boolean) => void) {
  const stage = element('stage')
  const head = document.createElement('div')
  head.className = 'tool-title'
  const heading = document.createElement('h2')
  heading.id = panel.id + '-heading'
  heading.tabIndex = 0
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'tool-close'
  close.textContent = '×'
  head.append(heading, close)
  panel.prepend(head)
  panel.classList.add('tool-window')
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-labelledby', heading.id)
  trigger.setAttribute('aria-haspopup', 'dialog')
  trigger.setAttribute('aria-controls', panel.id)
  trigger.setAttribute('aria-expanded', 'false')
  onLanguage(() => {
    heading.textContent = trigger.getAttribute('aria-label') ?? trigger.title
    heading.title = t('ドラッグまたは矢印キーで移動')
    close.setAttribute('aria-label', t('閉じる'))
  })

  function raise() {
    if (Number(panel.style.zIndex) !== layer) panel.style.zIndex = String(++layer)
  }
  function move(x: number, y: number) {
    const bounds = panel.getBoundingClientRect()
    const area = stage.getBoundingClientRect()
    panel.style.left = Math.max(0, Math.min(x, Math.floor(area.width - bounds.width))) + 'px'
    panel.style.top = Math.max(0, Math.min(y, Math.floor(area.height - bounds.height))) + 'px'
    panel.style.right = 'auto'
  }
  const bounds = new ResizeObserver(() => {
    if (!panel.hidden && panel.style.left) move(panel.offsetLeft, panel.offsetTop)
  })
  function show(open: boolean) {
    if (panel.hidden === !open) return
    panel.hidden = !open
    trigger.setAttribute('aria-expanded', String(open))
    if (open) {
      raise()
      bounds.observe(stage)
      bounds.observe(panel)
      heading.focus({ preventScroll: true })
    } else {
      bounds.disconnect()
      if (panel.contains(document.activeElement)) trigger.focus({ preventScroll: true })
    }
    change?.(open)
  }
  trigger.onclick = () => show(panel.hidden)
  close.onclick = () => show(false)
  panel.addEventListener('pointerdown', raise)
  panel.addEventListener('focusin', raise)
  panel.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented) show(false)
  })
  heading.onkeydown = event => {
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
    const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
    if (!dx && !dy) return
    event.preventDefault()
    move(panel.offsetLeft + dx * 16, panel.offsetTop + dy * 16)
  }
  let startX = 0, startY = 0
  heading.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return
    heading.setPointerCapture(event.pointerId)
    startX = event.clientX - panel.offsetLeft
    startY = event.clientY - panel.offsetTop
  }
  heading.onpointermove = event => {
    if (heading.hasPointerCapture(event.pointerId)) move(event.clientX - startX, event.clientY - startY)
  }
  return show
}
