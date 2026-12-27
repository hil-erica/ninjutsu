import { onLanguage, t } from '../i18n'
import { element, placeItem } from './dom'

function place(card: HTMLElement, pane: HTMLElement, before: Element | null = null) {
  placeItem(pane, card, before)
  card.classList.toggle('primary', pane.id === 'main')
  card.querySelector('.promote')!.textContent = pane.id === 'main' ? t('サブへ') : t('メインへ')
}

export function bindVideoLayout(moved: () => void) {
  const main = element('main')
  const sub = element('sub')
  const resetSplit = bindSplitter(main, sub)
  // Main also selects command recipients. Only an explicit move back into
  // Main (or leaving this session) should undo the user's decision to clear it.
  let keepMainEmpty = false

  function placeVideo(card: HTMLElement, received: boolean, previous?: HTMLElement) {
    card.classList.toggle('received', received)
    if (previous?.parentElement) {
      place(card, previous.parentElement, previous)
      return
    }
    if (keepMainEmpty) {
      place(card, sub)
      return
    }
    const firstRemote = received && !element('video-grid').querySelector('.received')
    if (firstRemote) {
      // Keep the main previews ahead of the existing secondary cameras.
      const first = sub.firstElementChild
      for (const preview of [...main.children]) place(preview as HTMLElement, sub, first)
    }
    place(card, firstRemote || !main.childElementCount ? main : sub)
  }

  function moveVideo(card: HTMLElement, direction: 'pane' | 'up' | 'down') {
    const pane = card.parentElement!
    if (direction === 'pane') {
      place(card, pane === main ? sub : main)
      keepMainEmpty = !main.childElementCount
      moved()
    } else if (direction === 'up' && card.previousElementSibling) place(card, pane, card.previousElementSibling)
    else if (direction === 'down' && card.nextElementSibling) place(card, pane, card.nextElementSibling.nextElementSibling)
  }

  function reset() {
    keepMainEmpty = false
    resetSplit()
  }
  return { placeVideo, moveVideo, reset }
}

export type VideoLayout = ReturnType<typeof bindVideoLayout>

function bindSplitter(main: HTMLElement, sub: HTMLElement) {
  const grid = element('video-grid')
  const bar = element('splitter')
  const thumbnailWidth = 320
  const columnCapacity = (width: number, gap: number) => Math.max(1, Math.floor(width / (thumbnailWidth + gap)))
  function set(value: number) {
    const next = Math.max(15, Math.min(85, Math.round(value)))
    grid.style.setProperty('--split', next + '%')
    bar.setAttribute('aria-valuenow', String(next))
  }
  function autoSplit() {
    if (grid.hasAttribute('data-manual-split') || !grid.clientWidth || !main.childElementCount || !sub.childElementCount) return
    // Estimate rows from the whole grid, independent of the current split or
    // scrollbar. A Main row gets twice the weight of a Sub row (1:1 stays 66%).
    const style = getComputedStyle(sub)
    const gap = parseFloat(style.columnGap)
    const columns = columnCapacity(grid.clientWidth - 2 * parseFloat(style.paddingLeft) + gap, gap)
    const mainRows = Math.ceil(main.childElementCount / columns)
    const subRows = Math.ceil(sub.childElementCount / columns)
    set(Math.floor(100 * (2 * mainRows) / (2 * mainRows + subRows)))
  }
  function manualSplit(value: number) {
    grid.toggleAttribute('data-manual-split', true)
    set(value)
  }
  function reset() {
    grid.removeAttribute('data-manual-split')
    autoSplit()
  }
  new ResizeObserver(autoSplit).observe(grid)
  const changes = new MutationObserver(autoSplit)
  // Choose only the most efficient 16:9 grid. CSS sizes and fits the actual tiles.
  for (const pane of [main, sub]) {
    changes.observe(pane, { childList: true })
    const fit = () => {
      const count = pane.childElementCount
      if (!count || !pane.clientWidth) return
      const style = getComputedStyle(pane)
      const gap = parseFloat(style.columnGap)
      const width = pane.clientWidth - 2 * parseFloat(style.paddingLeft) + gap
      const height = pane.clientHeight - 2 * parseFloat(style.paddingTop) + gap
      let best = 0, columns = 1
      for (let n = 1; n <= count; n++) {
        const size = Math.min(width / n - gap, (height / Math.ceil(count / n) - gap) * 16 / 9)
        if (size > best) { best = size; columns = n }
      }
      if (pane === sub && best < thumbnailWidth && grid.hasAttribute('data-manual-split')) {
        columns = Math.min(count, columnCapacity(width, gap))
      }
      pane.style.setProperty('--columns', String(columns))
    }
    new ResizeObserver(fit).observe(pane)
    const content = new MutationObserver(fit)
    content.observe(pane, { childList: true })
    // Changing modes can change the minimum row size even at the same ratio.
    if (pane === sub) content.observe(grid, { attributeFilter: ['data-manual-split'] })
  }
  bar.onpointerdown = event => {
    if (event.button === 0) bar.setPointerCapture(event.pointerId)
  }
  bar.onpointermove = event => {
    if (!bar.hasPointerCapture(event.pointerId)) return
    const box = grid.getBoundingClientRect()
    if (box.height > 0) manualSplit(100 * (event.clientY - box.top) / box.height)
  }
  bar.onkeydown = event => {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const value = Number(bar.getAttribute('aria-valuenow'))
    manualSplit(event.key === 'Home' ? 15 : event.key === 'End' ? 85 : value + (event.key === 'ArrowUp' ? -5 : 5))
  }
  bar.ondblclick = reset
  return reset
}

// Only the same-origin child we opened can request this specific track.
// No duplicate audio playback, additional camera access or Room membership.
export function videoWindow(player: HTMLVideoElement, title: () => string, card: HTMLElement) {
  let popup: Window | null = null
  function translate() {
    if (!popup || popup.closed) return
    try {
      if (popup.location.origin !== location.origin) return
      popup.document.title = title() + ' | ' + t('影分身')
      const heading = popup.document.querySelector('h1')
      if (heading) heading.textContent = title()
    } catch { /* the user navigated the child to another origin */ }
  }
  const unsubscribe = onLanguage(translate)
  function ready(event: MessageEvent) {
    if (!popup || event.source !== popup || event.origin !== location.origin || event.data !== 'ninjutsu:display') return
    const screen = popup.document.querySelector('video')
    if (!screen) return
    translate()
    screen.muted = true
    screen.srcObject = player.srcObject
    void screen.play().catch(() => {})
  }
  window.addEventListener('message', ready)
  card.addEventListener('dispose', () => {
    unsubscribe()
    window.removeEventListener('message', ready)
    popup?.close()
    popup = null
  }, { once: true })
  return () => {
    if (popup && !popup.closed) { popup.focus(); return }
    popup = window.open('./sharedscreen.html', '_blank', 'width=900,height=600')
    if (!popup) element('activity').textContent = t('別窓を開けません。ブラウザの設定を確認してください。')
  }
}
