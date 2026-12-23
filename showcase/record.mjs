// Stage 1 of the launch film: record the real app, one exact frame at a time.
//
//   node record.mjs                              every shot, in order
//   node record.mjs --only add,viewer            those shots; what they depend on is replayed first, without frames
//   node record.mjs --only add --overlays        the shots, then their macro overlays (a second run, fresh data)
//   node record.mjs --only add --overlays-only   only the overlays, with the clip and range from the base shot.json
//   --fps 60   --debug (a PNG of the page on failure, in showcase/checks/)   --no-sheets
//
// Headless Chrome with software rendering. clock.js runs in every frame before
// the page does, so the page only moves when the recorder steps it, exactly
// 1/fps per frame, and the CDP document timeline is frozen. Each frame: send
// the pointer, step the clock, hold the film (in real time) while the page
// waits on the network, then capture a JPEG. The compositor draws the pointer
// from the logged positions (cursor) and the sound uses the logged keys.
// Every run restores the bench data first (prepare.mjs startBench()).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { startBench, BASE } from './prepare.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const FRAMES = path.join(here, '.cache', 'frames')
const CHECKS = path.join(here, 'checks')
const SHEETS_DIR = path.join(CHECKS, 'rec')
const argv = process.argv.slice(2)
const flag = name => argv.includes('--' + name)
const arg = (name, fallback) => {
  const i = argv.indexOf('--' + name)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback
}
const FPS = Number(arg('fps', 60))
const DT = 1000 / FPS
const VW = 1440
const VH = 900
const DPR = 2
const ONLY = arg('only', '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean)
const OVERLAYS_ONLY = flag('overlays-only')
const OVERLAYS = OVERLAYS_ONLY || flag('overlays')
const DEBUG = flag('debug')
const SHEETS = !flag('no-sheets')
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const clockSource = fs.readFileSync(path.join(here, 'clock.js'), 'utf8')
const heptagon = fs.readFileSync(path.join(here, 'assets', 'heptagon.html'), 'utf8')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const pad = n => String(n).padStart(5, '0')
const r1 = v => Math.round(v * 10) / 10
const inout = t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
// A hand on a mouse: a quick start and a long, soft landing (minimum jerk, skewed).
const reach = t => {
  const u = t ** 0.86
  return u * u * u * (10 + u * (-15 + 6 * u))
}
const label = t => (typeof t === 'string' ? t : Array.isArray(t) ? `[${t.map(Math.round)}]` : t?.text ? `${t.selector} “${t.text}”` : 'point')

/* Recorder shim, run after clock.js in every frame: what the page still waits
   for (the film holds until it arrives), and smooth scrolling on film time
   instead of the browser's own clock. */
const shim = `;(() => {
  if (window.__filmBusy) return
  const pending = new Map()
  let seq = 0
  // The last requests that came back, for marks such as "the search answered".
  window.__filmFetched = []
  const track = (p, what) => {
    const id = ++seq
    pending.set(id, what)
    const done = () => {
      pending.delete(id)
      window.__filmFetched.push(what)
      if (window.__filmFetched.length > 80) window.__filmFetched.shift()
    }
    Promise.resolve(p).then(done, done)
    return p
  }
  const nativeFetch = window.fetch
  if (nativeFetch) window.fetch = function (input, ...args) { return track(nativeFetch.call(this, input, ...args), 'fetch ' + (input?.url || String(input))) }
  for (const name of ['text', 'json', 'blob', 'arrayBuffer', 'formData']) {
    const read = Response.prototype[name]
    if (read) Response.prototype[name] = function (...args) { return track(read.apply(this, args), 'read ' + this.url) }
  }
  const loaded = new WeakSet()
  // Load events of elements never reach the window: listen on the document.
  document.addEventListener('load', e => { if (e.target instanceof HTMLIFrameElement) loaded.add(e.target) }, true)
  // Lazy pictures load at once: whether Chrome gets round to one depends on
  // real time, and a film frame never shows a card without its picture.
  const eager = n => {
    if (n.nodeType !== 1) return
    if ((n.tagName === 'IMG' || n.tagName === 'IFRAME') && n.loading === 'lazy') n.loading = 'eager'
    for (const el of n.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]')) el.loading = 'eager'
  }
  new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'attributes') eager(m.target)
      else for (const n of m.addedNodes) eager(n)
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['loading'] })
  const laidOut = el => {
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }
  const where = el => {
    const r = el.getBoundingClientRect()
    return ' @ ' + (el.closest('.workspace, .modal, #overlays')?.className || el.parentElement?.className || '') + ' at ' + Math.round(r.x) + ',' + Math.round(r.y)
  }
  // What the page still waits for, skipping what the recorder gave up on.
  window.__filmBusy = (skip = []) => {
    for (const what of pending.values()) if (!skip.includes(what)) return what
    if (document.readyState !== 'complete') return 'document'
    if (document.fonts && document.fonts.status === 'loading') return 'fonts'
    for (const img of document.images) {
      const key = 'image ' + img.getAttribute('src')
      if (!img.complete && img.getAttribute('src') && laidOut(img) && !skip.includes(key)) return key + where(img)
    }
    for (const f of document.querySelectorAll('iframe[src]')) {
      const key = 'frame ' + f.getAttribute('src')
      if (!loaded.has(f) && laidOut(f) && !skip.includes(key)) return key + where(f)
    }
    return ''
  }
  const intoView = Element.prototype.scrollIntoView
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  Element.prototype.scrollIntoView = function (arg) {
    if (!arg || typeof arg !== 'object' || arg.behavior !== 'smooth') return intoView.call(this, arg)
    const boxes = []
    for (let n = this.parentElement; n; n = n.parentElement) boxes.push(n)
    const from = boxes.map(n => [n.scrollLeft, n.scrollTop])
    intoView.call(this, { ...arg, behavior: 'instant' })
    const moves = []
    boxes.forEach((n, i) => {
      const to = [n.scrollLeft, n.scrollTop]
      if (to[0] === from[i][0] && to[1] === from[i][1]) return
      n.scrollLeft = from[i][0]
      n.scrollTop = from[i][1]
      moves.push({ n, from: from[i], to })
    })
    if (!moves.length) return
    const dist = Math.max(...moves.map(m => Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1])))
    const ms = Math.min(700, Math.max(320, 260 + dist * 0.8))
    const start = performance.now()
    const frame = () => {
      const k = Math.min(1, (performance.now() - start) / ms)
      const e = ease(k)
      for (const m of moves) {
        m.n.scrollLeft = m.from[0] + (m.to[0] - m.from[0]) * e
        m.n.scrollTop = m.from[1] + (m.to[1] - m.from[1]) * e
      }
      if (k < 1) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  // Server events land whenever the server gets round to them. The recorder
  // can hold a type (window.__filmHold('thumb')) and hand the held events to
  // the page on the frame it chooses (window.__filmRelease('thumb')).
  const NativeSource = window.EventSource
  if (NativeSource) {
    const held = new Set()
    const queue = []
    window.__filmHold = (type, on = true) => (on ? held.add(type) : held.delete(type))
    window.__filmHeld = type => queue.filter(q => q.type === type).length
    window.__filmRelease = type => {
      held.delete(type)
      for (const q of queue.splice(0).filter(q => q.type === type || (queue.push(q), false))) q.run()
    }
    const listen = NativeSource.prototype.addEventListener
    NativeSource.prototype.addEventListener = function (type, fn, opts) {
      if (typeof fn !== 'function') return listen.call(this, type, fn, opts)
      const source = this
      return listen.call(this, type, function (e) {
        if (held.has(type)) queue.push({ type, run: () => fn.call(source, e) })
        else return fn.call(source, e)
      }, opts)
    }
  }
})()`

/* Hover a chart with synthetic pointer events (real time, no frames) and
   return the centre of the region where its tooltip shows every one of
   `want`: the cell, point or ridge the chart's own hit test reports. */
function probeChart(selector, want) {
  const canvas = document.querySelector(selector)
  if (!canvas) return null
  const tip = canvas.parentElement.querySelector('.tk-tip')
  const r = canvas.getBoundingClientRect()
  const hits = (x, y) => {
    canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: r.left + x, clientY: r.top + y, bubbles: true, pointerType: 'mouse' }))
    return !tip.hidden && want.every(w => tip.textContent.includes(w))
  }
  let seed = null
  for (let y = 3; y < r.height && !seed; y += 6) for (let x = 3; x < r.width && !seed; x += 6) if (hits(x, y)) seed = [x, y]
  if (!seed) return null
  const reach = (x, y, dx, dy) => {
    let n = 0
    while (n < 240 && hits(x + dx * (n + 1), y + dy * (n + 1))) n++
    return n
  }
  let [x, y] = seed
  for (let i = 0; i < 3; i++) {
    x += (reach(x, y, 1, 0) - reach(x, y, -1, 0)) / 2
    y += (reach(x, y, 0, 1) - reach(x, y, 0, -1)) / 2
  }
  hits(x, y)
  const text = tip.innerText.replace(/\s+/g, ' ').trim()
  canvas.dispatchEvent(new PointerEvent('pointerleave'))
  return { x: r.left + x, y: r.top + y, text, plot: { x: r.left, y: r.top, w: r.width, h: r.height } }
}

/* The start and arc for a glide onto a chart target that crosses the fewest
   other parts of the chart (each would flash its own tooltip on the way) and
   the fewest controls (each would light up as the pointer passes), preferring
   gentle arcs. Runs in the page. */
function quietArc(selector, to, want, starts, arcs) {
  const canvas = document.querySelector(selector)
  const tip = canvas.parentElement.querySelector('.tk-tip')
  const r = canvas.getBoundingClientRect()
  const at = (x, y) => {
    if (x < r.left || y < r.top || x > r.right || y > r.bottom) return ''
    canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, pointerType: 'mouse' }))
    return tip.hidden ? '' : tip.textContent
  }
  const reacts = (x, y) => {
    const el = document.elementFromPoint(x, y)
    if (!el || el === canvas || canvas.contains(el)) return false
    return !!el.closest('button, a[href], input, select, textarea, canvas, [role=button], [data-tip], [data-act], .tk-band')
  }
  let best = null
  for (const from of starts)
    for (const arc of arcs) {
      const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1
      const cx = (from.x + to.x) / 2 - ((to.y - from.y) / dist) * dist * arc
      const cy = (from.y + to.y) / 2 + ((to.x - from.x) / dist) * dist * arc
      let cost = Math.abs(arc) * 8
      for (let i = 1; i <= 80; i++) {
        const t = i / 80
        const x = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * cx + t * t * to.x
        const y = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * cy + t * t * to.y
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
        const text = at(x, y)
        if (text && !want.every(w => text.includes(w))) cost += 1
        if (reacts(x, y)) cost += 1.5
      }
      if (!best || cost < best.cost - 1e-9) best = { from, arc, cost: Math.round(cost * 10) / 10 }
    }
  canvas.dispatchEvent(new PointerEvent('pointerleave'))
  return best
}
const ARCS = [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, 0.16, -0.16, 0.2, -0.2, 0.25, -0.25]

/* ---------- A recording session: one browser page, one pass ---------- */

class Session {
  constructor(page, cdp) {
    this.page = page
    this.cdp = cdp
    this.mode = 'replay' // 'base' captures the shot, 'overlay' its macro clips, 'replay' only steps the clock
    this.shot = null
    this.doing = 'start'
    this.frame = 0
    this.cursor = { x: -80, y: VH * 0.6, down: false, chip: null, visible: false, ghost: false }
    this.sent = { x: null, y: null, down: false }
    this.inflight = new Map()
    this.log = []
    this.keys = []
    this.marks = {}
    this.watches = []
    this.cues = []
    this.stale = new Set()
    page.on('request', r => {
      if (!r.url().includes('/api/events')) this.inflight.set(r, Date.now())
    })
    const done = r => this.inflight.delete(r)
    page.on('requestfinished', done)
    page.on('requestfailed', done)
    page.on('pageerror', e => console.log('  [page error]', e.message))
    page.on('console', m => {
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) console.log('  [console]', m.text())
    })
  }
  get time() {
    return this.frame / FPS
  }
  where() {
    return `${this.shot?.name || 'setup'}: ${this.doing}`
  }
  childFrames() {
    const main = this.page.mainFrame()
    return this.page.frames().filter(f => f !== main && !f.detached)
  }

  /* ---------- Real time: the film clock holds still ---------- */

  async busyNow() {
    const skip = [...this.stale]
    let why = await this.page.evaluate(skip => (window.__filmBusy ? window.__filmBusy(skip) : 'shim'), skip).catch(() => 'page')
    if (!why)
      for (const f of this.childFrames()) {
        why = await f.evaluate(() => (document.readyState === 'complete' ? '' : 'frame ' + location.href)).catch(() => '')
        if (why && this.stale.has(why)) why = ''
        if (why) break
      }
    if (!why) {
      const now = Date.now()
      for (const [r, t] of this.inflight) if (now - t < 10000 && !this.stale.has('request ' + r.url())) return 'request ' + r.url()
    }
    return why
  }
  /* Hold the film (real time) until the page waits on nothing. Something that
     never arrives is reported once and then skipped for the rest of the shot. */
  async settle({ quiet = 120, min = 0, timeout = 20000 } = {}) {
    const t0 = Date.now()
    if (min) await sleep(min)
    let calm = 0
    let why = ''
    while (Date.now() - t0 < timeout) {
      why = await this.busyNow()
      if (!why) {
        calm += 25
        if (calm >= quiet) return
      } else calm = 0
      await sleep(25)
    }
    this.stale.add(why.split(' @ ')[0])
    console.log(`    note: gave up waiting on ${why} after ${timeout / 1000} s (${this.where()})`)
  }
  async until(fn, arg = null, what = '', timeout = 15000) {
    const end = Date.now() + timeout
    let err = null
    while (Date.now() < end) {
      try {
        if (await this.page.evaluate(fn, arg)) return
      } catch (e) {
        err = e
      }
      await sleep(60)
    }
    throw new Error(`waited ${timeout / 1000} s for ${what || fn.toString().slice(0, 120)}${err ? ' (' + err.message + ')' : ''}`)
  }
  /* The rect of an element on screen, waiting for it to appear. */
  async rect(target, timeout = 15000) {
    const end = Date.now() + timeout
    for (;;) {
      const box = await this.page
        .evaluate(t => {
          const shown = e => e.getClientRects().length > 0 && e.checkVisibility({ checkVisibilityCSS: true })
          const all = [...document.querySelectorAll(typeof t === 'string' ? t : t.selector)].filter(shown)
          const el = typeof t === 'string' ? all[0] : all.find(e => ((e.getAttribute('aria-label') || '') + ' ' + e.textContent).includes(t.text))
          if (!el) return null
          const r = el.getBoundingClientRect()
          return r.width || r.height ? { x: r.x, y: r.y, w: r.width, h: r.height } : null
        }, target)
        .catch(() => null)
      if (box) return box
      if (Date.now() > end) throw new Error(`${label(target)} is not on screen after ${timeout / 1000} s`)
      await sleep(60)
    }
  }
  async rects(selectors) {
    const out = []
    for (const s of selectors) out.push(await this.rect(s))
    return out
  }
  async open(route, storage = {}) {
    this.doing = `open #${route}`
    this.stale = new Set()
    await this.park()
    // A same-origin page without the app, to reset the saved UI state.
    await this.page.goto(BASE + '/favicon.svg')
    await this.page.evaluate(entries => {
      localStorage.clear()
      for (const [k, v] of entries) localStorage.setItem('bench.1.' + k, JSON.stringify(v))
    }, Object.entries(storage))
    await this.page.goto(BASE + '/#' + route, { waitUntil: 'load' })
    await this.until(() => !!document.querySelector('.workspace:not([hidden]) .app-bar'), null, 'the workspace')
    // Every face the app may use, so no text ever draws in a fallback font.
    await this.page.evaluate(() => Promise.all([...document.fonts].map(f => f.load().catch(() => {}))))
    await this.settle({ quiet: 300 })
  }
  /* The real pointer waits off the page, so nothing shows a hover it didn't get. */
  async park() {
    this.cursor = { x: -80, y: VH * 0.6, down: false, chip: null, visible: false, ghost: false }
    await this.syncMouse()
  }

  /* ---------- Film time ---------- */

  async syncMouse() {
    const c = this.cursor
    let change = ''
    if (!c.ghost && (c.x !== this.sent.x || c.y !== this.sent.y)) {
      await this.page.mouse.move(c.x, c.y)
      this.sent.x = c.x
      this.sent.y = c.y
    }
    if (c.down !== this.sent.down) {
      if (c.down) await this.page.mouse.down()
      else await this.page.mouse.up()
      this.sent.down = c.down
      change = c.down ? 'down' : 'up'
    }
    return change
  }
  async advance(dt = DT) {
    let busy = await this.page.evaluate(
      (dt, skip) => {
        window.__filmStep(dt)
        return window.__filmBusy(skip)
      },
      dt,
      [...this.stale]
    )
    for (const f of this.childFrames()) {
      const b = await f
        .evaluate(dt => {
          window.__filmStep?.(dt)
          return document.readyState === 'complete' ? '' : 'frame ' + location.href
        }, dt)
        .catch(() => '')
      if (b && !this.stale.has(b)) busy ||= b
    }
    return busy
  }
  async step(n = 1) {
    for (let k = 0; k < n; k++) {
      while (this.cues.length && this.cues[0].frame <= this.frame) await this.cues.shift().fn()
      // A click handler may wait on the browser (clipboard, files): let it land first.
      if ((await this.syncMouse()) === 'up') await this.settle({ quiet: 60 })
      if (await this.advance()) await this.settle()
      await this.capture()
      for (const w of [...this.watches]) {
        if (!(await this.page.evaluate(w.test).catch(() => false))) continue
        this.marks[w.name] = this.frame
        this.watches.splice(this.watches.indexOf(w), 1)
      }
      const c = this.cursor
      this.log.push([r1(c.x), r1(c.y), c.down ? 1 : 0, c.visible ? 1 : 0, c.chip || 0])
      this.frame++
      if (this.mode !== 'replay' && this.frame % 120 === 0) console.log(`    ${this.frame} frames, ${((Date.now() - this.started) / this.frame).toFixed(0)} ms each`)
    }
  }
  /* Mark the first frame that shows `test` (a page function) true. */
  watch(name, test) {
    this.watches.push({ name, test })
  }
  /* Run `fn` when the shot reaches `seconds`, even in the middle of a move. */
  cue(seconds, fn) {
    this.cues.push({ frame: Math.round(seconds * FPS), fn })
    this.cues.sort((a, b) => a.frame - b.frame)
  }
  /* Step until a watched mark has landed. */
  async seen(name, limit = 10) {
    for (let i = 0; this.marks[name] == null; i++) {
      if (i > limit * FPS) throw new Error(`${name} did not happen within ${limit} s`)
      await this.step()
    }
    return this.marks[name] / FPS
  }
  async capture() {
    const shot = (clip, scale, quality = 93) => this.cdp.send('Page.captureScreenshot', { format: 'jpeg', quality, optimizeForSpeed: true, clip: { ...clip, scale } })
    if (this.mode === 'base') {
      const { data } = await shot({ x: 0, y: 0, width: VW, height: VH }, DPR)
      fs.writeFileSync(path.join(this.dir, pad(this.frame) + '.jpg'), Buffer.from(data, 'base64'))
    } else if (this.mode === 'overlay') {
      let taken = false
      for (const o of this.overlays) {
        if (this.frame < o.start || this.frame > o.end) continue
        const { data } = await shot(o.clip, o.dpr)
        fs.writeFileSync(path.join(o.dir, pad(this.frame - o.start) + '.jpg'), Buffer.from(data, 'base64'))
        taken = true
      }
      // Outside its ranges the pass still renders every frame, as the base run did.
      if (!taken) await shot({ x: 0, y: 0, width: 8, height: 8 }, DPR, 10)
    }
  }
  wait(seconds) {
    return this.step(Math.max(0, Math.round(seconds * FPS)))
  }
  async at(seconds) {
    const f = Math.round(seconds * FPS)
    if (f > this.frame) await this.step(f - this.frame)
  }
  mark(name) {
    this.marks[name] = this.frame
  }
  /* Skip film time without frames; the last 4 s are one step, so whatever was in motion lands. */
  async jump(ms) {
    const last = Math.min(ms, 4000)
    await this.page.evaluate(
      (skip, last) => {
        window.__filmJump(skip)
        window.__filmStep(last)
      },
      ms - last,
      last
    )
    for (const f of this.childFrames()) await f.evaluate(last => window.__filmStep?.(last), last).catch(() => {})
    await this.settle()
  }

  /* ---------- Pointer and keys ---------- */

  async point(target, fx = 0.5, fy = 0.5) {
    if (Array.isArray(target)) return { x: target[0], y: target[1] }
    const b = await this.rect(target)
    return { x: b.x + b.w * fx, y: b.y + b.h * fy }
  }
  /* Glide along a gentle arc. `start` and `arrive` are shot seconds. An element
     target is measured again on every frame, so the pointer lands on it even
     while it still moves (a page sliding in, a list filling up). */
  async moveTo(target, { duration, start, arrive, fx, fy, arc = 0.08, ease = reach, each, what } = {}) {
    this.doing = what || `move to ${label(target)}`
    if (start != null) await this.at(start)
    let to = await this.point(target, fx, fy)
    const from = { x: this.cursor.x, y: this.cursor.y }
    const dist0 = Math.hypot(to.x - from.x, to.y - from.y)
    const secs = arrive != null ? arrive - this.time : duration ?? clamp(0.32 + dist0 / 2400, 0.34, 0.9)
    if (secs < 0.1) console.log(`    note: ${this.doing} is ${(0.1 - secs).toFixed(2)} s behind its schedule`)
    const frames = Math.max(1, Math.round(secs * FPS))
    this.cursor.visible = true
    for (let i = 1; i <= frames; i++) {
      if (i > 1 && !Array.isArray(target)) to = await this.point(target, fx, fy)
      const dist = Math.hypot(to.x - from.x, to.y - from.y)
      const nx = -(to.y - from.y) / (dist || 1)
      const ny = (to.x - from.x) / (dist || 1)
      const cx = (from.x + to.x) / 2 + nx * dist * arc
      const cy = (from.y + to.y) / 2 + ny * dist * arc
      const t = ease(i / frames)
      this.cursor.x = (1 - t) ** 2 * from.x + 2 * (1 - t) * t * cx + t * t * to.x
      this.cursor.y = (1 - t) ** 2 * from.y + 2 * (1 - t) * t * cy + t * t * to.y
      if (each) await each(this.cursor)
      await this.step()
    }
    return to
  }
  /* Press and release. `press` is the shot second of the press (and of `mark`). */
  async click(target, opts = {}) {
    const { press, hold = 0.07, mark, what } = opts
    this.doing = what || `click ${label(target)}`
    if (target != null) await this.moveTo(target, { ...opts, arrive: press != null ? press - hold : opts.arrive, what: this.doing })
    if (press != null) await this.at(press)
    else await this.wait(hold)
    if (mark) this.mark(mark)
    this.cursor.down = true
    await this.step(5)
    this.cursor.down = false
    await this.step(1)
  }
  async drift(dx, dy, seconds, ease = inout) {
    this.doing = `drift ${Math.round(dx)}, ${Math.round(dy)}`
    const from = { x: this.cursor.x, y: this.cursor.y }
    const frames = Math.max(1, Math.round(seconds * FPS))
    for (let i = 1; i <= frames; i++) {
      const t = ease(i / frames)
      this.cursor.x = from.x + dx * t
      this.cursor.y = from.y + dy * t
      await this.step()
    }
  }
  /* A key or chord such as 'Control+k', logged for the sound. `blur` first
     drops the focus a click left on a button, so the key doesn't light up
     a focus ring there. */
  async press(combo, { blur = false } = {}) {
    this.doing = `press ${combo}`
    const parts = combo.length > 1 ? combo.split('+') : [combo]
    const key = parts.pop()
    if (blur) await this.page.evaluate(() => document.activeElement?.blur?.())
    this.keys.push([this.frame, combo])
    for (const m of parts) await this.page.keyboard.down(m)
    await this.page.keyboard.press(key)
    for (const m of parts.reverse()) await this.page.keyboard.up(m)
    await this.settle({ quiet: 60 })
  }
  async type(text, every = 5) {
    this.doing = `type “${text}”`
    for (const ch of text) {
      this.keys.push([this.frame, ch])
      await this.page.keyboard.type(ch)
      await this.settle({ quiet: 30 })
      await this.step(every)
    }
  }
  async scroll(selector, to, seconds, ease = inout) {
    this.doing = `scroll ${selector}`
    const from = await this.page.evaluate(s => document.querySelector(s).scrollTop, selector)
    const frames = Math.max(1, Math.round(seconds * FPS))
    for (let i = 1; i <= frames; i++) {
      await this.page.evaluate((s, y) => (document.querySelector(s).scrollTop = y), selector, from + (to - from) * ease(i / frames))
      await this.step()
    }
  }
  async probe(selector, want) {
    this.doing = `find ${want.join(' + ')} on ${selector}`
    await this.rect(selector)
    const hit = await this.page.evaluate(probeChart, selector, want)
    if (!hit) throw new Error(`no part of ${selector} shows ${want.join(' + ')}`)
    return hit
  }
  /* The quietest way onto `to` (see quietArc): { from, arc }. */
  async approach(selector, to, want, starts, maxArc = 0.25) {
    this.doing = `plan the glide onto ${want.join(' + ')}`
    const best = await this.page.evaluate(quietArc, selector, to, want, starts, ARCS.filter(a => Math.abs(a) <= maxArc + 1e-9))
    console.log(`    glide onto ${want.join(' + ')}: from ${Math.round(best.from.x)},${Math.round(best.from.y)}, arc ${best.arc}, crossing cost ${best.cost}`)
    return best
  }

  /* ---------- A shot ---------- */

  begin() {
    const name = this.shot.name
    this.frame = 0
    this.log = []
    this.keys = []
    this.marks = {}
    this.watches = []
    this.cues = []
    this.stale = new Set()
    this.overlayDefs = []
    this.started = Date.now()
    this.doing = 'begin'
    if (this.mode === 'base') {
      this.dir = path.join(FRAMES, name)
      fs.rmSync(this.dir, { recursive: true, force: true })
      fs.mkdirSync(this.dir, { recursive: true })
    }
    if (this.mode === 'overlay') {
      const base = readShot(name)
      if (!base?.overlays?.length) throw new Error(`${name} has no overlays in its shot.json: record it first`)
      this.base = base
      this.overlays = base.overlays.map(o => ({ ...o, dir: path.join(FRAMES, o.shot) }))
      for (const o of this.overlays) {
        fs.rmSync(o.dir, { recursive: true, force: true })
        fs.mkdirSync(o.dir, { recursive: true })
      }
    }
    console.log(`\n  ${this.mode === 'replay' ? '○' : '●'} ${name}${this.mode === 'replay' ? ' (replay)' : this.mode === 'overlay' ? ' (overlays ' + this.overlays.map(o => o.name).join(', ') + ')' : ''}`)
  }
  /* A macro overlay: `clip` in CSS px, from/to as [mark, seconds] | seconds | 'end'. */
  overlay(name, clip, { dpr = 6, from, to }) {
    const x = Math.max(0, Math.floor(clip.x))
    const y = Math.max(0, Math.floor(clip.y))
    const right = Math.min(VW, Math.ceil(clip.x + clip.width))
    const bottom = Math.min(VH, Math.ceil(clip.y + clip.height))
    this.overlayDefs.push({ name, clip: { x, y, width: right - x, height: bottom - y }, dpr, from, to })
  }
  async end() {
    const name = this.shot.name
    const frames = this.frame
    for (const w of this.watches) console.log(`    note: ${w.name} never happened`)
    for (const c of this.cues) console.log(`    note: a cue at ${(c.frame / FPS).toFixed(2)} s never ran`)
    const secs = ((Date.now() - this.started) / 1000).toFixed(1)
    const marks = Object.entries(this.marks)
      .map(([k, f]) => `${k} ${(f / FPS).toFixed(2)}`)
      .join(' · ')
    if (this.mode === 'replay') {
      console.log(`    ${frames} frames replayed in ${secs} s`)
      return
    }
    if (this.mode === 'base') {
      const at = v => (v === 'end' ? frames - 1 : Array.isArray(v) ? this.marks[v[0]] + Math.round(v[1] * FPS) : Math.round(v * FPS))
      const overlays = this.overlayDefs.map(d => ({
        name: d.name,
        shot: `${name}~${d.name}`,
        clip: d.clip,
        dpr: d.dpr,
        start: clamp(at(d.from), 0, frames - 1),
        end: clamp(at(d.to), 0, frames - 1),
      }))
      const info = { name, fps: FPS, width: VW, height: VH, dpr: DPR, frames, marks: this.marks, cursor: this.log, keys: this.keys }
      if (overlays.length) info.overlays = overlays
      fs.writeFileSync(path.join(this.dir, 'shot.json'), JSON.stringify(info))
      console.log(`    ${frames} frames, ${(frames / FPS).toFixed(2)} s${marks ? ' · ' + marks : ''}  (${secs} s)`)
      for (const o of overlays) console.log(`    overlay ${o.name}: ${o.clip.width}×${o.clip.height} at ${o.clip.x},${o.clip.y} ×${o.dpr}, frames ${o.start}–${o.end}`)
      summary.set(name, info)
      if (SHEETS) sheet(this.dir, frames, `sheet-${name}.jpg`)
      return
    }
    // Overlay pass: the run must have gone exactly like the base run.
    const same = frames === this.base.frames && JSON.stringify(this.marks) === JSON.stringify(this.base.marks)
    if (!same) console.log(`    WARNING: this run differs from the base run (${frames} frames, marks ${JSON.stringify(this.marks)}; base ${this.base.frames}, ${JSON.stringify(this.base.marks)})`)
    for (const o of this.overlays) {
      const count = o.end - o.start + 1
      const inside = Object.fromEntries(Object.entries(this.marks).filter(([, f]) => f >= o.start && f <= o.end).map(([k, f]) => [k, f - o.start]))
      fs.writeFileSync(
        path.join(o.dir, 'shot.json'),
        JSON.stringify({ name: o.shot, base: name, fps: FPS, width: o.clip.width, height: o.clip.height, dpr: o.dpr, frames: count, clip: o.clip, start: o.start, marks: inside, cursor: [], keys: [] })
      )
      console.log(`    ${o.shot}: ${count} frames from base frame ${o.start} (${(o.start / FPS).toFixed(2)}–${(o.end / FPS).toFixed(2)} s), ${o.clip.width * o.dpr}×${o.clip.height * o.dpr} px  (${secs} s)`)
      summary.set(o.shot, { overlayOf: name, clip: o.clip, dpr: o.dpr, start: o.start, frames: count })
      if (SHEETS) sheet(o.dir, count, `sheet-${o.shot}.jpg`, 320)
    }
  }
}

function readShot(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(FRAMES, name, 'shot.json'), 'utf8'))
  } catch {
    return null
  }
}

/* A contact sheet of 24 frames with their shot times. */
function sheet(dir, frames, file, width = 480) {
  const every = Math.max(1, Math.ceil(frames / 24))
  const font = fs.existsSync('C:/Windows/Fonts/arial.ttf') ? "fontfile='C\\:/Windows/Fonts/arial.ttf':" : ''
  const vf = `select='not(mod(n\\,${every}))',scale=${width}:-2,drawtext=${font}text='%{pts\\:flt}':x=6:y=6:fontsize=15:fontcolor=white:box=1:boxcolor=black@0.65:boxborderw=3,tile=6x4:padding=4:margin=4:color=0x303030`
  fs.mkdirSync(SHEETS_DIR, { recursive: true })
  const out = path.join(SHEETS_DIR, file)
  const res = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS), '-start_number', '0', '-i', path.join(dir, '%05d.jpg'), '-vf', vf, '-frames:v', '1', '-q:v', '3', out], { encoding: 'utf8' })
  if (res.status !== 0) console.log('    (no contact sheet: ' + (res.stderr || res.error?.message || '').trim().split('\n')[0] + ')')
}

/* ---------- The shots ---------- */

const ids = {}
async function lookup() {
  const boot = await (await fetch(BASE + '/api/bootstrap')).json()
  const prompt = t => boot.prompts.find(p => p.title === t)?.id
  Object.assign(ids, {
    solar: prompt('Solar system in 3D'),
    heptagon: prompt('Balls in a spinning heptagon'),
    coffee: prompt('Landing page for a coffee roaster'),
    fable: boot.models.find(m => m.name === 'Claude Fable 5.2')?.id,
  })
  for (const [k, v] of Object.entries(ids)) if (v == null) throw new Error(`The demo data has no ${k}`)
}

const OVERVIEW_PLOT = '.workspace.overview .tk-plot canvas'

async function overview(s) {
  // Prompts opens on another prompt, so the heptagon click in the next shot shows.
  const storage = { 'prompts.current': ids.solar }
  // Find the two cells with the app's own hit test on a first load, then take a fresh one.
  await s.open('overview', storage)
  await s.jump(3000)
  const fable = ['Pelican riding a bicycle', 'Claude Fable 5.2']
  const opus = ['Balls in a spinning heptagon', 'Claude Opus 5.5', 'Not tested']
  const cell = await s.probe(OVERVIEW_PLOT, fable)
  const empty = await s.probe(OVERVIEW_PLOT, opus)
  const a = { x: cell.x + 8, y: cell.y + 3 }
  const b = { x: empty.x - 14, y: empty.y + 2 }
  const into = await s.approach(OVERVIEW_PLOT, a, fable, [
    { x: 1480, y: 975 },
    { x: 1480, y: 860 },
    { x: 1480, y: 720 },
    { x: 1480, y: 580 },
  ])
  const across = await s.approach(OVERVIEW_PLOT, b, opus, [a], 0.12)
  await s.open('overview', storage)
  s.cursor = { ...s.cursor, ...into.from }
  s.begin()
  await s.moveTo([a.x, a.y], { start: 1.2, arrive: 2.1, arc: into.arc, what: 'to the Claude Fable 5.2 × Pelican cell' })
  s.mark('cellHover')
  await s.moveTo([b.x, b.y], { start: 3.2, arrive: 3.7, arc: across.arc, what: 'to the empty Claude Opus 5.5 × heptagon cell' })
  s.mark('emptyHover')
  await s.at(5.0)
  // Slowly up and to the right, staying on the cell.
  await s.drift(40, -6, 1.9)
  await s.at(8.0)
  await s.end()
}

async function prompts(s) {
  // Continues on the overview.
  s.begin()
  await s.click('#rail [data-app="prompts"]', { press: 0.6, arc: 0.06, mark: 'rail' })
  await s.click({ selector: '.workspace.prompts .nt-item', text: 'Balls in a spinning heptagon' }, { start: 1.15, press: 1.7, fx: 0.42, mark: 'row' })
  const copy = '.workspace.prompts .bar-slot [data-act="copy"]'
  await s.click(copy, { start: 2.2, press: 3.0, fx: 0.46, arc: 0.07, mark: 'copy' })
  // Down off the bar, clear of the pill that grows in on the left.
  await s.drift(-64, 82, 1.2)
  // The stopwatch pill grows in just left of the Copy button: both, with air round them.
  const [pill, button] = await s.rects(['.workspace.prompts .bar-slot .bb-timer', copy])
  const left = Math.min(pill.x, button.x) - 18
  const right = Math.max(pill.x + pill.w, button.x + button.w) + 18
  s.overlay('bar', { x: left, y: 0, width: right - left, height: 64 }, { dpr: 6, from: ['copy', -0.6], to: 'end' })
  await s.at(6.0)
  await s.end()
}

async function add(s) {
  // Four minutes later the model has answered.
  await s.jump(252000)
  await s.page.evaluate(html => {
    window.__file = new File([html], 'heptagon.html', { type: 'text/html' })
    window.__drag = (type, x, y) => {
      const dt = new DataTransfer()
      dt.items.add(window.__file)
      const target = document.elementFromPoint(Math.min(innerWidth - 2, Math.max(1, x)), y) || document.body
      target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: x, clientY: y }))
    }
  }, heptagon)
  // While a file is dragged the page gets drag events, not mouse moves: the real pointer stays put.
  // From just outside the right edge: in at 0.1 s, at the centre by 1.2 s.
  s.cursor = { x: VW + 9, y: 566, down: false, chip: 'heptagon.html', visible: true, ghost: true }
  s.begin()
  const drag = (type, x = s.cursor.x, y = s.cursor.y) => s.page.evaluate((t, x, y) => window.__drag(t, x, y), type, x, y)
  let entered = false
  await s.moveTo([VW / 2, VH / 2], {
    arrive: 1.2,
    arc: -0.05,
    what: 'drag the file to the centre',
    each: async c => {
      if (entered || c.x >= VW) return
      entered = true
      await drag('dragenter')
      s.mark('dragenter')
    },
  })
  await s.at(1.4)
  await drag('dragover')
  await drag('drop')
  s.mark('drop')
  s.cursor.chip = null
  s.cursor.ghost = false
  await s.settle()
  await s.wait(0.3)
  s.mark('dialog')
  // The Time taken field, its caption and the Cost field beside it, with the
  // dialog's left gutter, where the stopwatch digits come down into the field.
  const [pair, note] = await s.rects(['.bb-add .tk-pair', '.bb-add .bb-time-note'])
  const top = Math.min(pair.y, note.y) - 12
  const bottom = Math.max(pair.y + pair.h, note.y + note.h) + 12
  s.overlay('time', { x: pair.x - 60, y: top, width: pair.w + 74, height: bottom - top }, { dpr: 6, from: ['dialog', -0.4], to: ['dialog', 2.2] })
  await s.click('.bb-add [data-pick="model"]', { start: 2.0, press: 2.6, fx: 0.3, mark: 'picker' })
  // Marked when the catalog has answered the whole word.
  s.watch('search', () => window.__filmFetched.some(u => u.startsWith('read ') && /catalog\/search\?q=astra&/.test(u)))
  await s.at(3.0)
  await s.type('astra', 5)
  const search = await s.seen('search')
  // Towards its right end, so the pointer is clear of the score marks when the picker closes.
  const picked = search + 1.5
  await s.click({ selector: '.bb-picker .bb-pick-release', text: 'GPT-6.3 Astra' }, { start: picked - 0.6, press: picked, fx: 0.8, mark: 'picked' })
  await s.until(
    () => document.querySelector('.bb-add [data-pick="model"]')?.textContent.includes('GPT-6.3 Astra') && document.querySelectorAll('.bb-add [data-act="effort"]').length > 0,
    null,
    'GPT-6.3 Astra and its reasoning levels in the dialog'
  )
  const effort = picked + 1.9
  await s.click('.bb-add [data-act="effort"][data-value="high"]', { start: effort - 0.7, press: effort, mark: 'effort' })
  // The score: rest on 6, then 8, then a click on the 10th mark.
  const scored = effort + 2.5
  const mark = n => `.bb-add .bb-rating [data-mark="${n}"]`
  await s.moveTo(mark(6), { start: scored - 1.95, arrive: scored - 1.3, fy: 0.55, what: 'to score mark 6' })
  await s.moveTo(mark(8), { start: scored - 0.95, arrive: scored - 0.7, fy: 0.55, ease: inout, what: 'to score mark 8' })
  await s.click(mark(10), { start: scored - 0.36, press: scored, fy: 0.55, hold: 0.09, ease: inout, mark: 'scored' })
  const row = await s.rect('.bb-add .bb-score-row')
  s.overlay('score', { x: row.x - 14, y: row.y - 10, width: row.w + 28, height: row.h + 20 }, { dpr: 6, from: ['scored', -1.2], to: ['scored', 1.0] })
  // Off the marks straight down, so nothing previews on the way to Save.
  await s.drift(0, 40, 0.32)
  const saved = scored + 1.7
  // The card shows its live page first. Its thumbnail renders on the server
  // in real time: hold that event and hand it over on a chosen frame.
  await s.page.evaluate(() => window.__filmHold('thumb'))
  await s.click('.bb-add .modal-foot button[type="submit"]', { start: saved - 0.7, press: saved, fx: 0.55, mark: 'saved' })
  s.watch('arrived', () => !!document.querySelector('.workspace.prompts .bb-card .fl-art.bb-arrived'))
  // Out of the way of the cards while the page brings the new one into view.
  await s.moveTo([1330, 520], { start: saved + 0.2, duration: 0.75, arc: 0.1, what: 'clear of the cards' })
  const arrived = await s.seen('arrived')
  await s.at(arrived + 0.8)
  s.doing = 'wait for the thumbnail of the new card'
  await s.until(() => window.__filmHeld('thumb') > 0, null, 'the thumbnail of the new card', 90000)
  await s.page.evaluate(() => window.__filmRelease('thumb'))
  await s.settle()
  // The picture fades in once it has decoded: start that on this frame.
  await s.until(
    () => {
      const art = [...document.querySelectorAll('.workspace.prompts .bb-card')].find(c => (c.getAttribute('aria-label') || '').startsWith('GPT-6.3 Astra'))?.querySelector('.fl-art')
      const img = art?.querySelector('img')
      return !!img && img.complete && (!art.querySelector('.bb-live') || img.style.opacity === '1')
    },
    null,
    'the thumbnail fading in over the live card'
  )
  s.mark('thumb')
  await s.at(arrived + 1.8)
  await s.end()
}

async function viewer(s) {
  // Continues on the Prompts page with the new card in view.
  s.begin()
  const card = { selector: '.workspace.prompts .bb-card', text: 'GPT-6.3 Astra' }
  await s.click(card, { start: 0.15, press: 0.8, fy: 0.32, mark: 'open' })
  await s.until(() => !!document.querySelector('.bb-viewer iframe'), null, 'the viewer')
  const phone = '.bb-viewer [data-act="device"][data-value="phone"]'
  const desktop = '.bb-viewer [data-act="device"][data-value="desktop"]'
  const p = await s.rect(phone)
  await s.moveTo([p.x + p.w * 0.3, p.y + p.h + 26], { start: 1.6, arrive: 2.45, what: 'near the device switch' })
  await s.click(phone, { start: 2.85, press: 3.2, mark: 'phone' })
  await s.click(desktop, { start: 5.4, press: 5.8, mark: 'desktop' })
  await s.drift(-30, 34, 0.9)
  await s.at(8.4)
  await s.end()
}

async function heatfill(s) {
  await s.open('overview')
  await s.jump(3000)
  const astra = ['Balls in a spinning heptagon', 'GPT-6.3 Astra']
  const cell = await s.probe(OVERVIEW_PLOT, astra)
  const a = { x: cell.x + 8, y: cell.y + 3 }
  const into = await s.approach(OVERVIEW_PLOT, a, astra, [
    { x: 1480, y: 760 },
    { x: 1480, y: 900 },
    { x: 1480, y: 600 },
    { x: 1480, y: 480 },
  ])
  await s.open('overview')
  s.cursor = { ...s.cursor, ...into.from }
  s.begin()
  await s.moveTo([a.x, a.y], { start: 0.45, arrive: 1.4, arc: into.arc, what: 'to the new GPT-6.3 Astra cell' })
  s.mark('hover')
  await s.at(3.5)
  await s.end()
}

async function compare(s) {
  const storage = { 'compare.layout': 'grid', 'compare.device': 'desktop' }
  await s.open('compare/' + ids.coffee, storage)
  await s.until(() => document.querySelectorAll('.workspace.compare .cp-tile iframe').length >= 9, null, 'nine live tiles')
  await s.settle({ quiet: 500 })
  s.cursor = { ...s.cursor, x: 1480, y: 700 }
  s.begin()
  const tile = await s.rect('.workspace.compare .cp-grid .cp-tile')
  await s.moveTo([tile.x + tile.w * 0.34, tile.y + tile.h * 0.62], { start: 1.0, arrive: 1.7, what: 'onto the top-left tile' })
  await s.click('.workspace.compare [data-act="layout"][data-value="split"]', { start: 1.95, press: 2.4, mark: 'split' })
  const screen = await s.rect('.workspace.compare .cp-split-screen')
  const d = await s.rect('.workspace.compare .cp-divider span')
  const y = d.y + d.h / 2
  await s.moveTo([d.x + d.w / 2, y], { start: 2.65, arrive: 3.12, what: 'onto the divider' })
  await s.at(3.2)
  s.mark('drag')
  s.cursor.down = true
  await s.step(4)
  await s.moveTo([screen.x + screen.w * 0.26, y + 14], { duration: 1.15, arc: 0.03, ease: inout, what: 'drag the divider to 26%' })
  await s.wait(0.3)
  await s.moveTo([screen.x + screen.w * 0.76, y + 4], { duration: 1.4, arc: -0.03, ease: inout, what: 'drag the divider to 76%' })
  await s.wait(0.1)
  s.cursor.down = false
  await s.step(1)
  await s.click('.workspace.compare [data-act="layout"][data-value="focus"]', { start: 6.4, press: 7.0, mark: 'focus' })
  await s.drift(150, 120, 0.9)
  await s.at(8.2)
  s.mark('rate')
  await s.press('8', { blur: true })
  await s.at(10.0)
  await s.end()
}

async function models(s) {
  await s.open('models/' + ids.fable)
  await s.until(() => !!document.querySelector('.workspace.models .mo-public:not(.is-loading)') && !!document.querySelector('.workspace.models .mo-history canvas'), null, 'the catalog cards and the Arena history')
  await s.settle({ quiet: 500 })
  const scroller = '.workspace.models .nt-scroll'
  const target = await s.page.evaluate(sel => {
    const box = document.querySelector(sel)
    const top = box.getBoundingClientRect().top
    const cards = document.querySelector('.workspace.models .mo-public').getBoundingClientRect()
    return Math.round(box.scrollTop + cards.top - top - 30)
  }, scroller)
  s.cursor = { ...s.cursor, x: 1480, y: 860 }
  s.begin()
  await s.at(0.6)
  await s.scroll(scroller, target, 2.4)
  s.mark('cards')
  const chart = await s.rect('.workspace.models .mo-history canvas')
  await s.moveTo([chart.x + chart.w * 0.86, Math.min(VH - 40, chart.y + 30)], { start: 3.2, arrive: 4.2, what: 'near the Arena history chart' })
  await s.at(6.0)
  await s.end()
}

const BOARD_PLOT = '.workspace.leaderboard .tk-plot canvas'

async function leaderboard(s) {
  const storage = { 'board.view': 0 }
  const ready = () => s.until(() => !!document.querySelector('.workspace.leaderboard .tk-rows .tk-row'), null, 'the leaderboard rows')
  await s.open('leaderboard', storage)
  await ready()
  await s.jump(3000)
  const fable = ['Claude Fable 5.2']
  const astra = ['GPT-6.3 Astra']
  const leader = await s.probe(BOARD_PLOT, fable)
  const a = { x: leader.x + 2, y: leader.y + 2 }
  const into = await s.approach(BOARD_PLOT, a, fable, [
    { x: 1480, y: 330 },
    { x: 1480, y: 200 },
    { x: 1480, y: 470 },
  ])
  await s.press('2')
  await s.jump(3000)
  const value = await s.probe(BOARD_PLOT, astra)
  const b = { x: value.x + 2, y: value.y + 2 }
  const across = await s.approach(BOARD_PLOT, b, astra, [a], 0.12)
  await s.open('leaderboard', storage)
  await ready()
  await s.settle({ quiet: 300 })
  s.cursor = { ...s.cursor, ...into.from }
  s.begin()
  await s.moveTo([a.x, a.y], { start: 0.85, arrive: 1.8, arc: into.arc, what: 'to the leader' })
  s.mark('leader')
  await s.at(3.4)
  s.mark('value')
  await s.press('2')
  await s.moveTo([b.x, b.y], { start: 3.95, arrive: 4.75, arc: across.arc, what: 'to GPT-6.3 Astra' })
  await s.at(6.0)
  await s.end()
}

async function results(s) {
  await s.open('results')
  s.cursor = { ...s.cursor, x: 300, y: 960 }
  s.begin()
  const cards = await s.page.evaluate(() =>
    [...document.querySelectorAll('.workspace.results .bb-grid .bb-card .fl-art')].slice(5, 8).map(a => {
      const r = a.getBoundingClientRect()
      return [r.x, r.y, r.width, r.height]
    })
  )
  if (cards.length < 3) throw new Error('the results grid has fewer than eight cards')
  const on = ([x, y, w, h]) => [x + w * 0.5, y + h * 0.62]
  await s.moveTo(on(cards[0]), { start: 0.05, arrive: 0.6, arc: 0.12, what: 'over the first card' })
  await s.moveTo(on(cards[1]), { start: 0.95, arrive: 1.35, arc: 0.06, what: 'over the second card' })
  await s.moveTo(on(cards[2]), { start: 1.7, arrive: 2.1, arc: 0.06, what: 'over the third card' })
  await s.at(2.6)
  await s.end()
}

async function palette(s) {
  // Continues on the Results page. The pointer leaves the card it rested on,
  // down and out of where the palette opens, before the shortcut.
  s.begin()
  s.cue(0.45, async () => {
    s.mark('open')
    await s.press('Control+k')
  })
  await s.drift(150, 120, 0.7, reach)
  await s.at(1.0)
  await s.type('pel', 4)
  await s.wait(0.22)
  await s.type('ican', 4)
  s.mark('typed')
  await s.at(2.6)
  await s.press('ArrowDown')
  await s.at(4.0)
  await s.end()
}

// Every finite animation of the page has finished: the content is in place.
const calm = () => !document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime))

async function terrain(s) {
  await s.open('overview')
  await s.jump(2000)
  await s.press('2')
  await s.jump(2000)
  const fable = ['Pelican riding a bicycle', 'Claude Fable 5.2']
  const ridge = await s.probe(OVERVIEW_PLOT, fable)
  const a = { x: ridge.x + 4, y: ridge.y + 10 }
  const into = await s.approach(OVERVIEW_PLOT, a, fable, [
    { x: 1480, y: 640 },
    { x: 1480, y: 420 },
    { x: 1480, y: 560 },
    { x: 1480, y: 860 },
  ])
  await s.open('overview')
  s.cursor = { ...s.cursor, ...into.from }
  s.begin()
  await s.at(0.1)
  await s.press('2')
  // The chart's own entrance runs 640 ms on the canvas, which no animation list shows.
  s.cue(0.1 + 0.64, () => s.mark('in'))
  await s.moveTo([a.x, a.y], { start: 0.7, arrive: 1.45, arc: into.arc, what: 'onto a ridge' })
  await s.at(2.2)
  await s.end()
}

async function phones(s) {
  await s.open('compare/' + ids.coffee, { 'compare.layout': 'grid', 'compare.device': 'phone' })
  await s.until(() => document.querySelectorAll('.workspace.compare .cp-tile iframe').length >= 9, null, 'nine live tiles')
  await s.settle({ quiet: 500 })
  s.begin()
  s.watch('in', calm)
  await s.at(2.2)
  await s.end()
}

async function settings(s) {
  await s.open('overview')
  await s.jump(2000)
  s.begin()
  await s.at(0.2)
  await s.press('Control+,')
  s.watch('in', calm)
  await s.at(2.2)
  await s.end()
}

async function shortcuts(s) {
  await s.open('overview')
  await s.jump(2000)
  s.begin()
  await s.at(0.2)
  await s.press('?')
  s.watch('in', calm)
  await s.at(2.2)
  await s.end()
}

async function list(s) {
  await s.open('results', { 'results.layout': 'list' })
  s.begin()
  s.watch('in', calm)
  await s.at(2.2)
  await s.end()
}

/* Order, page chains and the shots that change data (later shots replay them). */
const SHOTS = [
  { name: 'overview', run: overview },
  { name: 'prompts', chain: 'overview', run: prompts },
  { name: 'add', chain: 'prompts', writes: true, run: add },
  { name: 'viewer', chain: 'add', run: viewer },
  { name: 'heatfill', run: heatfill },
  { name: 'compare', writes: true, run: compare },
  { name: 'models', run: models },
  { name: 'leaderboard', run: leaderboard },
  { name: 'results', run: results },
  { name: 'palette', chain: 'results', run: palette },
  { name: 'terrain', run: terrain },
  { name: 'phones', run: phones },
  { name: 'settings', run: settings },
  { name: 'shortcuts', run: shortcuts },
  { name: 'list', run: list },
]
const ORDER = SHOTS.map(s => s.name)
const BY = Object.fromEntries(SHOTS.map(s => [s.name, s]))

/* The shots to run for `wanted`, in order: each one's chain, and every
   earlier shot that changes the data. */
function plan(wanted) {
  const keep = new Set()
  const need = name => {
    if (keep.has(name)) return
    keep.add(name)
    if (BY[name].chain) need(BY[name].chain)
    for (const earlier of ORDER.slice(0, ORDER.indexOf(name))) if (BY[earlier].writes) need(earlier)
  }
  wanted.forEach(need)
  return ORDER.filter(n => keep.has(n))
}

/* ---------- Run ---------- */

const unknown = ONLY.filter(n => !BY[n])
if (unknown.length) {
  console.error(`Unknown shot: ${unknown.join(', ')}. Shots: ${ORDER.join(', ')}`)
  process.exit(1)
}
const wanted = ONLY.length ? ORDER.filter(n => ONLY.includes(n)) : ORDER
const summary = new Map()

/* One pass: fresh data, a fresh browser, the planned shots in order. */
async function pass(names, modeOf, { macro = false } = {}) {
  const bench = await startBench()
  let browser = null
  let session = null
  try {
    await lookup()
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: true,
      // Software rendering: GPU readback in headless Chrome costs over a second
      // per frame here. Software compositing draws no backdrop-filter in a clip
      // captured above the device scale, though (the drop overlay and dialog
      // veil come out sharp), so the macro pass composites with SwiftShader,
      // which still renders on the CPU.
      args: [
        '--hide-scrollbars',
        ...(macro ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu']),
        '--disable-lcd-text',
        '--force-color-profile=srgb',
        '--disable-features=IsolateSandboxedIframes',
        '--disable-checker-imaging',
        '--mute-audio',
        '--window-size=1440,900',
      ],
    })
    const page = await browser.newPage()
    await browser.defaultBrowserContext().overridePermissions(BASE, ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'])
    await page.setViewport({ width: VW, height: VH, deviceScaleFactor: DPR })
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await page.evaluateOnNewDocument(clockSource)
    await page.evaluateOnNewDocument(shim)
    const cdp = await page.createCDPSession()
    await cdp.send('Animation.enable')
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 })
    session = new Session(page, cdp)
    for (const name of names) {
      session.shot = BY[name]
      session.mode = modeOf(name)
      await BY[name].run(session)
    }
  } catch (err) {
    err.message = `[${session?.where() || 'setup'}] ${err.message}`
    if (DEBUG && session) {
      const file = path.join(CHECKS, `record-fail-${session.shot?.name || 'setup'}.png`)
      await session.page.screenshot({ path: file }).catch(() => {})
      console.log(`  saved ${file}`)
    }
    throw err
  } finally {
    await browser?.close().catch(() => {})
    await bench.stop()
  }
}

function writeSummary() {
  const file = path.join(SHEETS_DIR, 'marks.json')
  let all = {}
  try {
    all = JSON.parse(fs.readFileSync(file, 'utf8')).shots || {}
  } catch {}
  for (const [name, info] of summary) {
    if (info.overlayOf) all[name] = { overlayOf: info.overlayOf, frames: info.frames, start: info.start, startSec: +(info.start / FPS).toFixed(3), clip: info.clip, dpr: info.dpr }
    else
      all[name] = {
        frames: info.frames,
        duration: +(info.frames / FPS).toFixed(3),
        marks: Object.fromEntries(Object.entries(info.marks).map(([k, f]) => [k, +(f / FPS).toFixed(3)])),
        markFrames: info.marks,
        keys: info.keys.length,
        overlays: info.overlays || [],
      }
  }
  const ordered = Object.fromEntries(Object.keys(all).sort((a, b) => ORDER.indexOf(a.split('~')[0]) - ORDER.indexOf(b.split('~')[0]) || a.localeCompare(b)).map(k => [k, all[k]]))
  fs.mkdirSync(SHEETS_DIR, { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ fps: FPS, updated: new Date().toISOString(), shots: ordered }, null, 1))
}

const t0 = Date.now()
const day = new Date().toDateString()
try {
  if (!OVERLAYS_ONLY) {
    console.log(`  recording ${wanted.join(', ')}`)
    await pass(plan(wanted), name => (wanted.includes(name) ? 'base' : 'replay'))
  }
  if (OVERLAYS) {
    const withOverlays = wanted.filter(n => readShot(n)?.overlays?.length)
    if (withOverlays.length) {
      console.log(`\n  overlays of ${withOverlays.join(', ')} (a second run, same inputs, fresh data)`)
      await pass(plan(withOverlays), name => (withOverlays.includes(name) ? 'overlay' : 'replay'), { macro: true })
    } else console.log('\n  no overlays to record for ' + wanted.join(', '))
  }
} finally {
  if (summary.size) writeSummary()
}
// The app shows real dates (today, "1d ago", a new result's time): shots
// recorded on different days, or across midnight, don't match each other.
if (new Date().toDateString() !== day) console.log(`\n  WARNING: this run crossed midnight: dates on screen differ between its shots. Record again.`)
console.log(`\n  done in ${((Date.now() - t0) / 60000).toFixed(1)} min`)
