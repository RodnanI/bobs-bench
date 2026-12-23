// Film clock. Injected into every frame before any page script runs, so the
// page only moves when the recorder advances time. Timers, requestAnimationFrame,
// performance.now, Date and every CSS or Web Animation step together, exactly
// 1/60 s per frame, however long a screenshot takes in real time.
;(() => {
  if (window.__filmStep) return
  const nativeNow = performance.now.bind(performance)
  const NativeDate = Date
  const nativeSetTimeout = setTimeout
  const base = nativeNow()
  const dateBase = NativeDate.now()
  let vt = 0
  let seq = 0
  let rafSeq = 0
  let rafs = new Map()
  const timers = new Map()
  const now = () => base + vt
  const report = err => nativeSetTimeout(() => {
    throw err
  })

  performance.now = now
  class FilmDate extends NativeDate {
    constructor(...args) {
      if (args.length === 0) super(dateBase + vt)
      else super(...args)
    }
    static now() {
      return dateBase + vt
    }
  }
  window.Date = new Proxy(FilmDate, {
    apply: () => new FilmDate().toString(),
  })

  window.setTimeout = (fn, ms = 0, ...args) => {
    const id = ++seq
    if (typeof fn === 'function') timers.set(id, { at: vt + Math.max(0, Number(ms) || 0), fn, args, every: 0 })
    return id
  }
  window.setInterval = (fn, ms = 0, ...args) => {
    const id = ++seq
    const every = Math.max(1, Number(ms) || 0)
    if (typeof fn === 'function') timers.set(id, { at: vt + every, fn, args, every })
    return id
  }
  window.clearTimeout = window.clearInterval = id => timers.delete(id)
  window.requestAnimationFrame = fn => {
    const id = ++rafSeq
    rafs.set(id, fn)
    return id
  }
  window.cancelAnimationFrame = id => rafs.delete(id)
  window.requestIdleCallback = fn => window.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 12 }), 1)
  window.cancelIdleCallback = id => timers.delete(id)

  function runTimers(end) {
    for (let guard = 0; guard < 20000; guard++) {
      let pick = null
      for (const [id, t] of timers) if (t.at <= end && (!pick || t.at < pick.t.at || (t.at === pick.t.at && id < pick.id))) pick = { id, t }
      if (!pick) return
      vt = Math.max(vt, pick.t.at)
      if (pick.t.every) pick.t.at += pick.t.every
      else timers.delete(pick.id)
      try {
        pick.t.fn(...pick.t.args)
      } catch (err) {
        report(err)
      }
    }
  }

  // The document timeline is frozen by the recorder, so each running
  // animation advances only here, by exactly one step.
  function runAnimations(dt) {
    for (const a of document.getAnimations()) {
      if (a.playState !== 'running') continue
      const t = a.currentTime
      if (t == null) continue
      try {
        a.currentTime = t + dt * a.playbackRate
      } catch {}
    }
  }

  window.__filmStep = dt => {
    const end = vt + dt
    runTimers(end)
    vt = end
    runAnimations(dt)
    const list = rafs
    rafs = new Map()
    for (const fn of list.values()) {
      try {
        fn(now())
      } catch (err) {
        report(err)
      }
    }
    return vt
  }
  // Skip ahead between shots without recording, firing what falls due.
  window.__filmJump = ms => {
    const end = vt + ms
    runTimers(end)
    vt = end
    return vt
  }
  window.__filmTime = () => vt
})()
