// Scope pointer capture to the Setup camera strip. No drag handlers are
// installed on in-call video, its heading, or the main/secondary panes.
export function bindCameraDrag(list: HTMLElement, drop: (from: HTMLElement, to: HTMLElement) => void) {
  let cancel: (() => void) | undefined
  list.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return
    const source = event.target.closest('.camera-preview')?.closest<HTMLElement>('.camera')
    if (!source || source.parentElement !== list) return
    cancel?.()
    event.preventDefault()
    const { pointerId, clientX, clientY } = event
    const controller = new AbortController()
    const options = { signal: controller.signal }
    let target: HTMLElement | undefined
    let active = false
    let animation = 0
    let x = clientX, y = clientY
    const highlight = () => {
      const card = document.elementFromPoint(x, y)?.closest<HTMLElement>('.camera')
      const next = card && card !== source && card.parentElement === list ? card : undefined
      if (next === target) return
      target?.classList.remove('drop-target')
      target = next
      target?.classList.add('drop-target')
    }
    // While holding near either edge, reveal off-screen cameras without
    // scrolling the rest of the dialog. Stop the loop at the ends.
    const scroll = () => {
      animation = 0
      highlight()
      const { left, right, top, bottom } = list.getBoundingClientRect()
      if (y < top || y > bottom || x < left || x > right) return
      const delta = x - left < 32 ? -8 : right - x < 32 ? 8 : 0
      if (!delta) return
      const previous = list.scrollLeft
      list.scrollLeft += delta
      if (previous !== list.scrollLeft) animation = requestAnimationFrame(scroll)
    }
    const reset = () => {
      cancel = undefined
      controller.abort()
      cancelAnimationFrame(animation)
      if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId)
      source.classList.remove('reordering')
      target?.classList.remove('drop-target')
    }
    cancel = reset
    list.setPointerCapture(pointerId)
    list.addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (!active && Math.hypot(x - clientX, y - clientY) < 5) return
      active = true
      source.classList.add('reordering')
      if (!animation) scroll()
    }, options)
    list.addEventListener('pointerup', e => {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (active) highlight()
      reset()
      if (target && source.parentElement === list) drop(source, target)
    }, options)
    for (const type of ['lostpointercapture', 'pointercancel'] as const) {
      list.addEventListener(type, e => { if (e.pointerId === pointerId) reset() }, options)
    }
    window.addEventListener('keydown', e => { if (e.key === 'Escape') reset() }, options)
    window.addEventListener('blur', reset, options)
  })
  return () => cancel?.()
}
