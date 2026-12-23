// Controls, tooltips, toasts, popovers, menus and dialogs (ported from Ply's core).
import { $, $$, esc, set, clamp, editing, narrow, pxAligned, modKey } from './util.js'
import { move, curves, motion, prefs, movingOf } from './motion.js'
import { icon, animateGlyph, stopGlyph } from './icons.js'

/* ---------- Builders ---------- */

export const tip = (title, shortcut = '') =>
  `aria-label="${esc(title)}" data-tip="${esc(title)}"${shortcut ? ` data-key="${esc(shortcut)}"` : ''}`
export const describe = (text, shortcut = '') =>
  `aria-description="${esc(text)}" data-tip="${esc(text)}"${shortcut ? ` data-key="${esc(shortcut)}"` : ''}`
export function ib(name, label, action, cl = '', size = 18, attrs = '', key = '') {
  return `<button type="button" class="ib ${cl}" data-act="${action}" ${tip(label, key)} ${attrs}>${icon(name, size)}</button>`
}
export function btn(name, label, action, cl = 'line', attrs = '') {
  return `<button type="button" class="btn ${cl}" data-act="${action}" ${attrs.includes('aria-label') ? '' : `aria-label="${esc(label)}"`} ${attrs}>${icon(name, 17)}<span>${esc(label)}</span></button>`
}
export const tgl = (name, on, action) =>
  `<button type="button" class="switch" role="switch" aria-label="${esc(name)}" aria-checked="${!!on}" data-act="${action}"></button>`
export const seg = (values, sel, act) =>
  `<div class="segment">${values
    .map(
      ([value, label, svg, hint]) =>
        `<button type="button" class="${String(sel) === String(value) ? 'selected' : ''}" data-act="${act}" data-value="${esc(value)}" aria-pressed="${String(sel) === String(value)}" ${hint ? describe(hint) : ''}>${icon(svg, 16)}${esc(label)}</button>`
    )
    .join('')}</div>`
export const empty = (msg, sub = '', action = '', ic = '') =>
  `<div class="empty">${icon(ic, 26)}<b>${esc(msg)}</b>${sub ? `<div>${esc(sub)}</div>` : ''}${action}</div>`
/* A KPI value with its units and currency sign small and soft, the same way
   in every tile: "10m 05s", "$1.27", "9.5/10". */
export const unitsHtml = text =>
  esc(String(text ?? ''))
    .replace(/^\$/, '<small class="pre">$</small>')
    .replace(/(\d)([a-zA-Z%]+)/g, '$1<small>$2</small>')
    .replace(/\/(\d+)$/, '<small class="of">/$1</small>')
export const sep = '<span class="sep" aria-hidden="true"></span>'
/* A shortcut as key caps: "Ctrl ⇧ K" → three caps, "1 – 5" → two caps and a dash.
   Lower-case words ("for", "or") and dashes stay plain text between the caps. */
export function keyCaps(text) {
  return String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(part => {
      const comma = part.length > 1 && part.endsWith(',')
      const key = comma ? part.slice(0, -1) : part
      // "10" in "0 for 10" is a value, not a key: numbers of two digits or more stay text.
      const glue = key === '–' || key === '-' || /^[a-z]{2,}$/.test(key) || /^\d{2,}$/.test(key)
      return (glue ? `<span class="key-glue">${esc(key)}</span>` : `<kbd>${esc(key)}</kbd>`) + (comma ? '<span class="key-glue">,</span>' : '')
    })
    .join('')
}
/* The tool row a workspace hands to the app bar (Ply's studio.tools). */
export const tools = (extras = '', main = '', left = '') =>
  `<div class="tools st-tools">${left}${extras ? `<div class="shelf">${extras}</div>` : ''}<span class="grow"></span>${main}</div>`
export const contextBtn = (label, glyph = '', attrs = '') =>
  `<button type="button" class="hit context-btn" aria-haspopup="true" ${attrs}>${icon(glyph, 16)}<span class="clip">${esc(label)}</span>${icon('down', 14, 2)}</button>`
export const byAct = (el, action) => $(`[data-act="${action}"]`, el)
export const press = (el, on) => el?.setAttribute('aria-pressed', !!on)
export function select(host, action, value) {
  for (const b of $$(`[data-act="${action}"]`, host)) {
    const match = String(value) === b.dataset.value
    b.classList.toggle('selected', match)
    press(b, match)
  }
}

/* One click handler per surface, dispatching on data-act. */
export function events(host, handlers) {
  host.addEventListener('click', e => {
    const el = e.target.closest('button[data-act],a[data-act]')
    if (el && !el.disabled && host.contains(el) && Object.hasOwn(handlers, el.dataset.act)) {
      handlers[el.dataset.act](el, el.dataset.value, e)
    }
  })
}

/* ---------- Tooltips ---------- */

let tipTarget = null
let tipTimer = 0
let tipLast = 0
export function hideTip() {
  clearTimeout(tipTimer)
  const t = $('#tip')
  if (!t) return
  if (!t.hidden) tipLast = performance.now()
  t.hidden = true
  tipTarget = null
}
function showTip(el, warm = false) {
  if (!el?.isConnected || el.disabled || !prefs.labels || document.body.classList.contains('dragging')) return
  const t = $('#tip')
  const r = el.getBoundingClientRect()
  set(t, `<span>${esc(el.dataset.tip)}</span>` + (el.dataset.key ? `<span class="shortcut">${keyCaps(el.dataset.key)}</span>` : ''))
  t.classList.toggle('warm', warm)
  t.hidden = false
  const side = el.closest('#rail')
  let left = side ? r.right + 12 : r.left + r.width / 2 - t.offsetWidth / 2
  let top = side ? r.top + r.height / 2 - t.offsetHeight / 2 : r.bottom + 9
  if (top + t.offsetHeight > innerHeight - 5) top = r.top - t.offsetHeight - 9
  t.style.left = clamp(left, 6, innerWidth - t.offsetWidth - 6) + 'px'
  t.style.top = clamp(top, 5, innerHeight - t.offsetHeight - 5) + 'px'
}
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'touch') return
  const el = e.target.closest?.('[data-tip]')
  if (tipTarget === el) return
  hideTip()
  if (!el || narrow()) return
  tipTarget = el
  // The first tooltip waits for a deliberate hover. Right after one was showing,
  // the next one appears at once, so moving along a toolbar reads as one gesture.
  const warm = performance.now() - tipLast < 600
  tipTimer = setTimeout(() => showTip(el, warm), warm ? 40 : el.closest('#rail') ? 260 : 480)
})
document.addEventListener('pointerout', e => {
  if (tipTarget && !tipTarget.contains(e.relatedTarget)) hideTip()
})
document.addEventListener('scroll', hideTip, true)
document.addEventListener('pointerdown', hideTip, true)

/* ---------- Toasts ---------- */
// Up to three toasts stack at the bottom centre, the newest nearest the edge.
// A newer toast never pushes out one that still offers Undo. `delay` is the
// time on screen in ms (0 or null keeps it until dismissed), or
// { delay, icon } where icon names a glyph ('' for none). Without one, the
// words choose it: a trash can for an Undo after a delete, an alert for
// trouble, a check for plain confirmations ("Saved", "Copied …").

const TOAST_LIMIT = 3
const toastList = []
let toastHeld = false
const DONE = /^(copied|saved|added|tracking|linked|restored|exported|removed|key (saved|removed)|files? added)\b/i
const TROUBLE = /\b(fail(ed|s)?|error|could ?n[o’']t|cannot|can[’']t|not reachable|(did|does|is|was) not)\b/i

function toastHost() {
  const host = $('#toasts')
  if (host && !host.dataset.wired) {
    // Pointing at the stack, or tabbing into it, holds every toast in place.
    host.dataset.wired = '1'
    const hold = on => {
      if (toastHeld === on) return
      toastHeld = on
      for (const t of toastList) on ? t.pause() : t.resume()
    }
    host.addEventListener('pointerenter', () => hold(true))
    host.addEventListener('pointerleave', () => hold(host.contains(document.activeElement)))
    host.addEventListener('focusin', () => hold(true))
    host.addEventListener('focusout', e => hold(host.contains(e.relatedTarget) || host.matches(':hover')))
  }
  return host
}
const toastPlaces = () => new Map(toastList.map(t => [t, t.el.getBoundingClientRect()]))
/* FLIP: the toasts that stay glide from where they were to their new places. */
function slideToasts(before) {
  for (const t of toastList) movingOf(t.el)?.slide?.cancel()
  for (const t of toastList) {
    const old = before.get(t)
    if (!old || !t.el.isConnected) continue
    const dy = old.top - t.el.getBoundingClientRect().top
    if (Math.abs(dy) > 0.5) move(t.el, [{ translate: `0 ${dy}px` }, { translate: '0 0' }], 320, curves.ease, 0, 'slide')
  }
}
function leaveToast(t, ms = 160) {
  if (t.gone) return
  t.gone = true
  clearTimeout(t.timer)
  if (toastList.includes(t)) toastList.splice(toastList.indexOf(t), 1)
  const { el } = t
  if (!el.isConnected) return
  if (tipTarget && el.contains(tipTarget)) hideTip()
  if (motion.still || !el.animate) {
    el.remove()
    return
  }
  // Lift it out of the stack where it stands, so the others close the gap while it fades.
  const before = toastPlaces()
  const r = el.getBoundingClientRect()
  movingOf(el)?.slide?.cancel()
  el.inert = true
  document.body.append(el)
  Object.assign(el.style, { position: 'fixed', zIndex: 220, margin: '0', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', pointerEvents: 'none' })
  slideToasts(before)
  const out = move(el, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px) scale(0.97)' }], ms, curves.ease)
  if (out) out.finished.then(() => el.remove(), () => el.remove())
  else el.remove()
}

export function toast(msg, action, callback, delay = 2800) {
  const host = toastHost()
  if (!host) return { el: null, dismiss() {} }
  const options = delay && typeof delay === 'object' ? delay : { delay }
  const ms = options.delay === undefined ? 2800 : options.delay
  const undo = action === 'Undo'
  const glyph =
    options.icon ?? (undo ? (/delet|remov/i.test(msg) ? 'trash' : 'undo') : TROUBLE.test(msg) ? 'alert' : DONE.test(msg) ? 'check' : '')
  if (!action) {
    // The same message again: keep the one on screen and restart its clock.
    const same = toastList.find(t => !t.action && t.msg === msg)
    if (same) {
      same.restart(ms)
      move(same.el, [{ scale: 1 }, { scale: 1.03, offset: 0.35 }, { scale: 1 }], 280, curves.ease, 0, 'bump')
      return same.handle
    }
  }
  const before = toastPlaces()
  // Three at most: the oldest goes first, never one that still offers Undo.
  if (toastList.length >= TOAST_LIMIT) {
    const oldest = toastList.find(t => !t.undo)
    if (oldest) leaveToast(oldest, 120)
  }
  const el = document.createElement('div')
  el.className = 'toast' + (undo ? ' can-undo' : '')
  set(
    el,
    `${glyph ? `<span class="toast-icon" aria-hidden="true">${icon(glyph, 15, 2)}</span>` : ''}<span class="toast-msg">${esc(msg)}</span>${
      action
        ? `<button type="button" class="btn sm toast-act"${undo ? ` data-tip="Undo" data-key="${modKey} Z" aria-keyshortcuts="${modKey === 'Ctrl' ? 'Control' : 'Meta'}+Z"` : ''}>${esc(action)}</button>`
        : ''
    }`
  )
  const t = { el, msg, action, undo, timer: 0, total: ms, left: ms, since: 0, gone: false }
  const start = wait => {
    t.left = wait
    t.since = performance.now()
    t.timer = setTimeout(() => leaveToast(t), wait)
  }
  t.pause = () => {
    if (!t.timer) return
    clearTimeout(t.timer)
    t.timer = 0
    t.left = Math.max(0, t.left - (performance.now() - t.since))
  }
  t.resume = () => {
    if (!t.gone && !t.timer && t.total) start(Math.max(t.left, 1200))
  }
  t.restart = next => {
    clearTimeout(t.timer)
    t.timer = 0
    t.total = t.left = next
    if (next && !toastHeld) start(next)
  }
  t.act = () => {
    leaveToast(t, 120)
    try {
      callback?.()?.catch?.(err => toast(err.message))
    } catch (err) {
      toast(err.message)
    }
  }
  t.handle = { el, dismiss: () => leaveToast(t) }
  const button = $('.toast-act', el)
  if (button) button.onclick = t.act
  toastList.push(t)
  host.append(el)
  slideToasts(before)
  move(
    el,
    [
      { opacity: 0, transform: 'translateY(14px)', clipPath: 'inset(0 20% round 14px)' },
      { opacity: 1, transform: 'none', clipPath: 'inset(0 0% round 12px)' },
    ],
    310,
    curves.easeSnap
  )
  if (glyph === 'check') traceIcon(el)
  if (ms && !toastHeld) start(ms)
  return t.handle
}

/* A dialog or popover that opens takes the stage: toasts that only passed on
   news step aside, so none sits over it. A toast that offers Undo stays. */
export function clearToasts() {
  for (const t of [...toastList]) if (!t.undo) leaveToast(t, 120)
}

/* Ctrl or ⌘ Z takes back the newest delete while its toast is on screen. */
document.addEventListener('keydown', e => {
  if (e.defaultPrevented || e.repeat || e.altKey || e.shiftKey || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || editing(e)) return
  const t = toastList.findLast(o => o.undo)
  if (!t) return
  e.preventDefault()
  t.act()
})

/* Words for screen readers when something changed in place, without a toast. */
let announceTimer = 0
export function announce(text) {
  const sr = $('#sr')
  if (!sr || !text) return
  sr.textContent = ''
  clearTimeout(announceTimer)
  announceTimer = setTimeout(() => (sr.textContent = text), 80)
}

/* In-place confirmation: the button says what just happened ("Copied", "Saved")
   beside a drawn check, then returns to its own label. Icon buttons keep only the check. */
const confirming = new WeakMap()
export function confirmButton(button, label = 'Done', ms = 1400) {
  if (!button?.isConnected) return
  const state = confirming.get(button) || { html: button.innerHTML, width: button.style.minWidth }
  // The exact width (offsetWidth rounds), so the button keeps its edges to the pixel.
  if (!confirming.has(button)) button.style.minWidth = button.getBoundingClientRect().width + 'px'
  clearTimeout(state.timer)
  confirming.set(button, state)
  const size = $('svg.i', button)?.getAttribute('width') || 17
  set(button, icon('check', size, 2) + (button.classList.contains('ib') ? '' : `<span>${esc(label)}</span>`))
  button.classList.add('bb-confirmed')
  traceIcon(button)
  announce(label)
  state.timer = setTimeout(() => {
    confirming.delete(button)
    if (!button.isConnected) return
    set(button, state.html)
    button.style.minWidth = state.width
    button.classList.remove('bb-confirmed')
  }, ms)
}

/* ---------- Popovers and menus ---------- */

let fly = null
let retiringPop = null
export const popOpen = () => !!fly

export function closePop(restore = false) {
  if (!fly) return
  const { anchor, node, close, delta } = fly
  fly = null
  anchor?.removeAttribute?.('aria-expanded')
  if (motion.still || !node.isConnected) node.remove()
  else {
    retiringPop?.remove()
    retiringPop = node
    const current = getComputedStyle(node)
    const pose = { opacity: current.opacity, translate: current.translate }
    node.inert = true
    node.setAttribute('aria-hidden', 'true')
    const exit = move(node, [pose, { opacity: 0, translate: `0 ${delta * 0.76}px` }], 129, 'cubic-bezier(.42,.02,.66,.97)')
    const finish = () => {
      node.remove()
      if (retiringPop === node) retiringPop = null
    }
    if (exit) exit.finished.then(finish, finish)
    else finish()
  }
  hideTip()
  if (restore && anchor?.isConnected) anchor.focus({ preventScroll: true })
  close?.()
}

export function pop(anchor, content, options = {}) {
  if (!anchor) return
  if (fly?.anchor === anchor && !options.replace) {
    closePop()
    return
  }
  closePop()
  hideTip()
  clearToasts()
  retiringPop?.remove()
  retiringPop = null
  const node = document.createElement('div')
  node.className = 'pop ' + (options.cl || '')
  if (options.width) node.style.width = options.width + 'px'
  node.tabIndex = -1
  set(node, content)
  $('#overlays').append(node)
  anchor.setAttribute?.('aria-expanded', 'true')
  fly = { node, anchor, close: options.close }
  const r = anchor.getBoundingClientRect?.() || { left: anchor.x, top: anchor.y, bottom: anchor.y, right: anchor.x }
  const w = node.offsetWidth
  const h = node.offsetHeight
  const side = options.side
  const left = side
    ? r.right + 11
    : options.align === 'right'
      ? r.right - w
      : options.align === 'center'
        ? (r.left + r.right - w) / 2
        : r.left
  const up = !side && r.bottom + 7 + h > innerHeight - 10 && r.top > innerHeight - r.bottom
  const top = side ? r.top : up ? r.top - h - 7 : r.bottom + 7
  // The height left on its side of the anchor, for surfaces that fill up later (pickers).
  node.style.setProperty('--room', Math.max(140, Math.floor(side ? innerHeight - 20 : up ? r.top - 17 : innerHeight - r.bottom - 17)) + 'px')
  node.style.left = pxAligned(clamp(left, 10, innerWidth - w - 10)) + 'px'
  node.style.top = pxAligned(clamp(top, 10, innerHeight - h - 10)) + 'px'
  const delta = (fly.delta = (up ? 1 : -1) * 7)
  move(node, [{ opacity: 0, translate: `0 ${delta}px` }, { opacity: 1, translate: '0 0' }], 184, curves.ease)
  if (node.classList.contains('menu')) {
    const inner = document.createElement('div')
    inner.className = 'menu-lines'
    inner.append(...node.childNodes)
    node.append(inner)
    move(inner, [{ clipPath: up ? 'inset(56% 0 0 0)' : 'inset(0 0 56% 0)' }, { clipPath: 'inset(0 0 0 0)' }], 206, curves.ease)
  }
  node.onkeydown = e => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closePop(true)
      return
    }
    if (editing(e) && !['ArrowDown', 'ArrowUp'].includes(e.key)) return
    const items = $$('button:not(:disabled)', node).filter(b => !b.closest('[data-skip-nav]'))
    if (!items.length) return
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      if (editing(e) && (e.key === 'Home' || e.key === 'End')) return
      e.preventDefault()
      const i = items.indexOf(document.activeElement)
      const n = items.length
      items[e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : e.key === 'ArrowDown' ? (i + 1) % n : i < 0 ? n - 1 : (i - 1 + n) % n].focus()
    } else if (e.key === 'Tab' && !options.keepTab) closePop(true)
  }
  ;(options.focus ? $(options.focus, node) : node)?.focus({ preventScroll: true })
  return node
}
document.addEventListener(
  'pointerdown',
  e => {
    if (fly && !fly.node.contains(e.target) && !fly.anchor.contains?.(e.target)) closePop()
  },
  true
)

export function menu(anchor, items, options = {}) {
  // When some rows have an icon, the others keep its slot so every label lines up.
  const slot = items.some(it => it && typeof it === 'object' && (it.icon || it.before)) ? '<span class="item-slot" aria-hidden="true"></span>' : ''
  const html = items
    .map((it, i) => {
      if (!it) return '<hr>'
      if (typeof it === 'string') return `<div class="menu-label">${esc(it)}</div>`
      return `<button class="item ${it.danger ? 'danger' : ''} ${it.active ? 'active' : ''}" role="menuitem" type="button" data-index="${i}" ${it.disabled ? 'disabled' : ''}>${it.before || icon(it.icon, 17) || slot}<span class="clip grow">${esc(it.label)}</span>${it.active ? icon('check', 16) : it.key ? `<span class="end">${esc(it.key)}</span>` : ''}</button>`
    })
    .join('')
  const node = pop(anchor, html, { ...options, cl: 'menu ' + (options.cl || '') })
  if (!node) return
  node.setAttribute('role', 'menu')
  node.onclick = e => {
    const row = e.target.closest('[data-index]')
    if (!row || row.disabled) return
    const it = items[row.dataset.index]
    closePop()
    it.run?.(anchor)
  }
  return node
}
export const rowItem = (ic, label, run, extra = {}) => ({ icon: ic, label, run, ...extra })

/* ---------- Dialogs ---------- */

let modalState = null
let retiringSheet = null
export const modalOpen = () => modalState
export const setModalState = s => (modalState = s)

function alignSurface(el) {
  const r = el.getBoundingClientRect()
  el.style.left = pxAligned(r.x) - r.x + 'px'
  el.style.top = pxAligned(r.y) - r.y + 'px'
}
export { alignSurface }

export function veilPose(wrap) {
  if (!wrap?.isConnected) return
  const style = getComputedStyle($('.veil', wrap))
  return { opacity: style.opacity, backgroundColor: style.backgroundColor }
}

function sheetMotion(state) {
  const { wrap, el, replacing } = state
  if (motion.still || !el.animate) return
  const veil = $('.veil', wrap)
  move(veil, [replacing || { opacity: 0 }, { ...veilPose(wrap), offset: 0.87 }, { opacity: 1 }], replacing ? 175 : 211, curves.ease)
  const body = $('.modal-body', el)
  move(
    el,
    [
      { translate: replacing ? '0 5px' : '0 15px', opacity: 0 },
      { translate: '0 0', opacity: 1, offset: 0.95 },
      { translate: '0 0', opacity: 1 },
    ],
    replacing ? 185 : 265,
    curves.ease
  )
  if (body)
    move(
      body,
      [
        { clipPath: 'inset(0 0 54% 0 round 5px)', opacity: 0.14 },
        { clipPath: 'inset(0 0 0% 0 round 0px)', opacity: 1 },
      ],
      replacing ? 177 : 238,
      curves.ease,
      14
    )
  state.exit = () => {
    if (motion.still || !wrap.isConnected) return wrap.remove()
    const a = getComputedStyle(el)
    const from = { translate: a.translate, opacity: a.opacity }
    const mask = veilPose(wrap)
    retiringSheet = wrap
    wrap.inert = true
    wrap.classList.add('departing')
    wrap.setAttribute('aria-hidden', 'true')
    el.removeAttribute('role')
    const finish = () => {
      if (retiringSheet === wrap) retiringSheet = null
      wrap.remove()
    }
    const options = { duration: 160 * motion.pace, fill: 'both', easing: curves.easeBoth }
    veil.animate([mask, { opacity: 0, backgroundColor: mask.backgroundColor }], options)
    const out = el.animate([from, { translate: '0 10px', opacity: 0 }], options)
    out.finished.then(finish, finish)
  }
}

let closingPalette = null
export const paletteHooks = {
  get closing() {
    return closingPalette
  },
  set closing(v) {
    closingPalette = v
  },
}

export function closeDialog() {
  if (!modalState) return
  closePop()
  hideTip()
  const { wrap, origin, close, exit } = modalState
  modalState = null
  if (exit) exit()
  else wrap.remove()
  if (origin?.isConnected) origin.focus({ preventScroll: true })
  close?.()
}

export function dialog({
  title = '',
  body = '',
  actions = '',
  accept = '',
  cancel = 'Cancel',
  cl = '',
  width = 436,
  submit,
  close,
  onOpen,
  danger = false,
  raw = '',
  customMotion = false,
  autoFocus = true,
  head = '',
}) {
  closePop()
  clearToasts()
  retiringPop?.remove()
  retiringPop = null
  const previous = modalState || closingPalette
  const replacing = veilPose(previous?.wrap || retiringSheet)
  const previousFlight = previous?.flight?.()
  closeDialog()
  retiringSheet?.remove()
  retiringSheet = null
  if (closingPalette) closingPalette.dispose()
  hideTip()
  const wrap = document.createElement('div')
  wrap.className = 'blanket ' + cl
  const footer =
    actions ||
    (!accept
      ? ''
      : `<button type="button" class="btn subtle" data-dismiss>${esc(cancel)}</button><button class="btn ${danger ? 'destroy' : 'solid'}" type="submit">${esc(accept)}</button>`)
  set(
    wrap,
    `<div class="veil" aria-hidden="true"></div><section class="modal" role="dialog" aria-modal="true" aria-label="${esc(title || 'Dialog')}" tabindex="-1" style="width:${typeof width === 'number' ? width + 'px' : width}">${
      raw ||
      `<form novalidate><div class="modal-head"><h2>${esc(title)}</h2>${head}${ib('close', 'Close', 'dismiss', 'sm', 17, 'data-dismiss')}</div><div class="modal-body">${body}</div>${footer ? `<div class="modal-foot">${footer}</div>` : ''}</form>`
    }</section>`
  )
  const origin = document.activeElement
  $('#overlays').append(wrap)
  const el = $('.modal', wrap)
  modalState = { wrap, el, origin, close, replacing, previousFlight }
  wrap.addEventListener('click', e => {
    if (modalState?.wrap === wrap && (e.target === wrap || e.target.closest('[data-dismiss]'))) closeDialog()
  })
  const form = $('form', el)
  if (form)
    form.onsubmit = async e => {
      e.preventDefault()
      const error = $('.error', el)
      if (error) error.textContent = ''
      const buttons = $$('[type=submit]', el)
      buttons.forEach(b => (b.disabled = true))
      try {
        const result = await submit?.(Object.fromEntries(new FormData(e.target)), el, e)
        if (result !== false && modalState?.el === el) closeDialog()
      } catch (err) {
        const box = $('.error', el)
        if (box) box.textContent = err.message
        else toast(err.message)
      } finally {
        buttons.forEach(b => {
          if (b.isConnected) b.disabled = false
        })
      }
    }
  if (!customMotion) {
    alignSurface(el)
    sheetMotion(modalState)
  }
  // A hairline under the title once the content scrolls beneath it.
  const scroller = $('.modal-body', el)
  if (scroller) scroller.addEventListener('scroll', () => el.classList.toggle('scrolled', scroller.scrollTop > 1), { passive: true })
  if (autoFocus)
    ($('[autofocus],input:not([disabled]):not([type=hidden]):not([type=file]),textarea,button[type=submit]', el) || el).focus({
      preventScroll: true,
    })
  onOpen?.(el)
  return el
}

export function ask(title, label, value, accept, run, extra = {}) {
  return dialog({
    title,
    body: `<div class="fields"><label>${esc(label)}<input class="field" required maxlength="${extra.max || 160}" name="value" spellcheck="false" value="${esc(value)}" placeholder="${esc(extra.placeholder || '')}" autocomplete="off"></label><div role="alert" class="error"></div></div>`,
    accept,
    submit: async ({ value }, el) => {
      const msg = value.trim() ? await run(value.trim(), el) : 'Enter a value.'
      if (typeof msg === 'string') {
        $('.error', el).textContent = msg
        $('input', el).focus()
        return false
      }
      return msg
    },
    onOpen: el => $('input', el).select(),
    ...extra,
  })
}

export function confirmAction(title, content, accept, run, danger = false) {
  dialog({
    title,
    body: `<p>${esc(content)}</p>`,
    accept,
    danger,
    submit: run,
    autoFocus: !danger,
    onOpen: el => {
      if (danger) $('[data-dismiss].btn', el)?.focus()
    },
  })
}

/* ---------- Segments: one shared backdrop travels between options ---------- */

const segmentHops = new WeakMap()
document.addEventListener(
  'click',
  e => {
    if (motion.still) return
    const button = e.target.closest?.('.segment button:not(.selected)')
    if (!button) return
    const scope = button.closest('.modal,.pop,.workspace,#bar,.app-bar')
    const line = button.closest('.segment')
    const old = $('.selected', line)
    if (!scope || !old) return
    const source = $('.segment-track', line) || old
    const from = source.getBoundingClientRect()
    const lineBox = line.getBoundingClientRect()
    if (!from.width) return
    const index = $$('.segment', scope).indexOf(line)
    const id = requestAnimationFrame(() => {
      if (!scope.isConnected || motion.still) return
      const row = line.isConnected ? line : $$('.segment', scope)[index]
      if (!row) return
      const destination = $('.selected', row)
      if (!destination || button.dataset.value !== destination.dataset.value || !destination.offsetWidth) return
      const to = destination.getBoundingClientRect()
      const box = row.getBoundingClientRect()
      if (Math.abs(box.width - lineBox.width) > 8 || Math.abs(to.height - from.height) > 1) return
      let thumb = $('.segment-track', row)
      const start = thumb ? thumb.getBoundingClientRect() : from
      if (!thumb) {
        thumb = document.createElement('i')
        thumb.className = 'segment-track'
        thumb.setAttribute('aria-hidden', 'true')
        row.append(thumb)
      }
      const a = move(
        thumb,
        [
          { left: start.x - (thumb === source ? box.x : lineBox.x) + 'px', width: start.width + 'px' },
          { left: to.x - box.x + 'px', width: to.width + 'px' },
        ],
        237,
        curves.ease,
        0,
        'segment'
      )
      thumb.style.top = to.y - box.y + 'px'
      thumb.style.height = to.height + 'px'
      thumb.style.left = to.x - box.x + 'px'
      thumb.style.width = to.width + 'px'
      if (!a) return thumb.remove()
      const retire = () => {
        if (!movingOf(thumb)?.segment || movingOf(thumb)?.segment === a) thumb.remove()
      }
      a.finished.then(retire, retire)
    })
    cancelAnimationFrame(segmentHops.get(line))
    segmentHops.set(line, id)
  },
  true
)

/* A segment chosen with the pointer lets go of the focus, so a key pressed
   next (arrows paging the viewer, a score in Compare) draws no ring round it.
   Keyboard choices keep the focus; so do segments inside forms, where Tab
   should go on from them. */
document.addEventListener('click', e => {
  const b = e.target.closest?.('.segment button')
  if (b && e.detail > 0 && !b.closest('form') && document.activeElement === b) b.blur()
})

/* ---------- Pointer drags with a threshold ---------- */

export function drag(e, handlers) {
  if (e.button !== 0 || e.isPrimary === false) return
  const x = e.clientX
  const y = e.clientY
  const id = e.pointerId
  let started = false
  const target = e.currentTarget
  const ac = new AbortController()
  const opts = { capture: true, signal: ac.signal }
  const point = ev => ({ x: ev.clientX, y: ev.clientY, dx: ev.clientX - x, dy: ev.clientY - y, e: ev })
  function go(ev) {
    if (ev.pointerId !== id) return
    const p = point(ev)
    if (!started && Math.hypot(p.dx, p.dy) >= (handlers.slop ?? 4)) {
      started = true
      hideTip()
      document.body.classList.add('dragging')
      document.body.style.setProperty('--drag-cursor', handlers.cursor || 'grabbing')
      try {
        target.setPointerCapture(id)
      } catch {}
      handlers.start?.(p)
    }
    if (started) {
      if (ev.cancelable) ev.preventDefault()
      handlers.move?.(p)
    }
  }
  function done(ev, cancel = false) {
    if (ac.signal.aborted || (ev.pointerId != null && ev.pointerId !== id)) return
    ac.abort()
    if (started) {
      document.body.classList.remove('dragging')
      document.body.style.removeProperty('--drag-cursor')
      const suppress = ev2 => {
        ev2.preventDefault()
        ev2.stopImmediatePropagation()
      }
      window.addEventListener('click', suppress, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', suppress, true), 0)
      if (cancel) handlers.cancel?.()
      else handlers.end?.(point(ev))
    } else if (!cancel) handlers.tap?.(point(ev))
  }
  window.addEventListener('pointermove', go, opts)
  window.addEventListener('pointerup', ev => done(ev), opts)
  window.addEventListener('pointercancel', ev => done(ev, true), opts)
  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      ev.stopPropagation()
      done(ev, true)
    }
  }, opts)
  if (handlers.slop === 0) go(e)
  return () => done(e, true)
}

/* ---------- Clipboard ---------- */

export function traceIcon(el) {
  const line = $('.i path', el)
  if (!line || motion.still) return
  const length = line.getTotalLength()
  move(line, [{ strokeDasharray: length, strokeDashoffset: length }, { strokeDasharray: length, strokeDashoffset: 0 }], 330, curves.easeBoth)
}

export async function copyText(value, msg = 'Copied', origin) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    const tmp = document.createElement('textarea')
    tmp.value = value
    tmp.style.cssText = 'position:fixed;top:-999px'
    document.body.appendChild(tmp)
    tmp.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {}
    tmp.remove()
    if (!ok) {
      dialog({
        title: 'Copy text',
        body: `<textarea readonly class="field" rows="8">${esc(value)}</textarea>`,
        onOpen: el => $('textarea', el).select(),
      })
      return false
    }
  }
  if (origin?.isConnected && $('.i-copy', origin)) {
    // Swap the glyph for a drawn check, then put the original back.
    const original = $('.i-copy', origin)
    stopGlyph(original)
    const temp = document.createElement('span')
    temp.innerHTML = icon('check', original.getAttribute('width'), original.getAttribute('stroke-width'))
    const checkmark = temp.firstElementChild
    original.replaceWith(checkmark)
    traceIcon(origin)
    setTimeout(() => {
      if (checkmark.isConnected) checkmark.replaceWith(original)
    }, 1250)
    if (msg) toast(msg)
    else announce('Copied')
  } else if (msg) toast(msg)
  else announce('Copied')
  return true
}

export { animateGlyph }
