export const epoch = 1_700_000_000_000

// Only synchronous callbacks are needed for the legacy gesture and UI timers.
export function createClock() {
  const timers = new Map()
  let now = epoch
  let serial = 0

  function schedule(fn, delay = 0, period = 0) {
    const id = ++serial
    timers.set(id, { fn, at: now + Number(delay), period })
    return id
  }

  function advance(ms) {
    const until = now + ms
    for (;;) {
      let next
      for (const [id, timer] of timers) {
        if (timer.at <= until && (!next || timer.at < next.at)) next = { id, ...timer }
      }
      if (!next) break
      now = next.at
      if (next.period) timers.get(next.id).at += next.period
      else timers.delete(next.id)
      next.fn()
    }
    now = until
  }

  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])) }
    static now() { return now }
  }
  return {
    advance,
    globals: {
      Date: ClockDate,
      setTimeout: (fn, ms) => schedule(fn, ms),
      setInterval: (fn, ms) => schedule(fn, ms, Math.max(1, ms)),
      clearTimeout: id => timers.delete(id),
      clearInterval: id => timers.delete(id),
    },
  }
}
