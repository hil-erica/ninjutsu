import type { Operation, Point, Target } from '../protocol/v1/operations'

export interface PointerTarget extends Target {
  current: () => boolean
  send: (operation: Operation) => void
  hand: string
}

const near = (a: Point, b: Point) => a.remotepeerid === b.remotepeerid &&
  a.trackid === b.trackid && Math.hypot(a.x - b.x, a.y - b.y) <= 100

// One recognizer per displayed frame. All pending gestures belong to the original call.
export function bindPointer(surface: HTMLElement, target: () => PointerTarget | undefined) {
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  type Press = { point: Point; target: PointerTarget; pointerId: number }
  let last: Press | undefined
  let down: Press | undefined
  let single: ReturnType<typeof setTimeout> | undefined
  let hold: ReturnType<typeof setTimeout> | undefined
  let outside: ReturnType<typeof setTimeout> | undefined
  let dragging = false
  let second = false
  let marked: ReturnType<typeof setTimeout> | undefined
  const icon = document.createElement('img')
  icon.alt = ''
  icon.className = 'pointer-mark'
  icon.hidden = true

  function show(point: Point, hand?: string) {
    clearTimeout(marked)
    const frame = surface.closest('.frame')
    if (!frame) return
    if (icon.parentElement !== frame) frame.append(icon)
    const gesture = hand && ['pointing', 'palmup', 'palmside', 'raisehand'].includes(hand) ? hand : ''
    const path = gesture ? './pics/gestures/' + gesture + '-oncanvas.svg' : './pics/attention.svg'
    if (icon.getAttribute('src') !== path) icon.src = path
    icon.classList.toggle('hand-mark', !!gesture)
    if (gesture) {
      // Match Ninjutsu2's canvas transform in displayed pixels. The left edge
      // of the hand is anchored at the pointer, with its wrist toward the centre.
      const dx = point.x - point.width / 2
      const dy = point.y - point.height / 2
      const angle = dx === 0 && dy === 0 ? Math.PI / 2 : Math.atan2(dy, dx)
      icon.style.transform = `translateY(-50%) rotate(${angle + Math.PI}rad) scaleY(${dx >= 0 ? -1 : 1})`
    } else icon.style.removeProperty('transform')
    icon.style.left = 100 * point.x / point.width + '%'
    icon.style.top = 100 * point.y / point.height + '%'
    icon.hidden = false
    if (dragging) return
    marked = setTimeout(() => {
      icon.hidden = true
      if (!down && !single) last = undefined
    }, 1000)
  }

  function position(event: PointerEvent, peer: Target): Point {
    const { width, height, left, top } = surface.getBoundingClientRect()
    return { remotepeerid: peer.remotepeerid, trackid: peer.trackid, width, height,
      x: event.clientX - left, y: event.clientY - top }
  }
  function inside(point: Point) {
    return point.width > 0 && point.height > 0 &&
      point.x >= 0 && point.y >= 0 && point.x <= point.width && point.y <= point.height
  }
  function reset() {
    clearTimeout(hold)
    clearTimeout(outside)
    clearTimeout(marked)
    icon.hidden = true
    clearTimeout(single)
    hold = outside = single = undefined
    down = last = undefined
    dragging = second = false
  }
  function endOutside() {
    if (dragging && down?.target.current()) {
      down.target.send({ kind: 'dragEnd', hand: 'none', point: { ...down.point, x: 0, y: 0 } })
    }
    reset()
  }

  surface.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || down) return
    const peer = target()
    if (!peer?.current()) return
    const point = position(event, peer)
    if (!inside(point)) return
    surface.setPointerCapture(event.pointerId)
    down = { point, target: peer, pointerId: event.pointerId }
    second = false
    if (last?.target.current() && near(last.point, point)) {
      second = single !== undefined
      clearTimeout(single)
      single = undefined
      hold = setTimeout(() => {
        if (!down || !peer.current()) return
        dragging = true
        show(point, peer.hand)
        peer.send({ kind: 'drag', point, hand: peer.hand })
      }, 200)
    }
  }, options)
  surface.addEventListener('pointermove', event => {
    if (!dragging || !down || down.pointerId !== event.pointerId || !down.target.current()) return
    const point = position(event, down.target)
    if (!inside(point)) {
      outside ??= setTimeout(endOutside, 1000)
      return
    }
    clearTimeout(outside)
    outside = undefined
    show(point, down.target.hand)
    down.target.send({ kind: 'drag', point, hand: down.target.hand })
  }, options)
  surface.addEventListener('pointerup', event => {
    if (!down || down.pointerId !== event.pointerId) return
    clearTimeout(hold)
    const peer = down.target
    const point = position(event, peer)
    if (!peer.current() || !inside(point)) { endOutside(); return }
    if (dragging) {
      peer.send({ kind: 'dragEnd', point, hand: peer.hand })
      reset()
      if (peer.current()) show(point, peer.hand)
      return
    }
    if (second && last && near(last.point, point)) {
      show(point, peer.hand)
      peer.send({ kind: 'double', point, hand: peer.hand })
    } else {
      if (single && last?.target.current()) last.target.send({ kind: 'click', point: last.point })
      clearTimeout(single)
      single = setTimeout(() => {
        single = undefined
        if (peer.current()) {
          show(point)
          peer.send({ kind: 'click', point })
        } else last = undefined
      }, 300)
    }
    last = { ...down, point }
    down = undefined
  }, options)
  surface.addEventListener('pointercancel', endOutside, options)
  return { reset, dispose() { reset(); listeners.abort(); icon.remove() } }
}
