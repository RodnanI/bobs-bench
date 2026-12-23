// The switcher: rail, app bar, workspace transitions, command palette,
// settings and keyboard shortcuts (ported from Ply's core).
import { $, $$, esc, set, clamp, editing, narrow, modKey, mac, saveData, root } from './util.js'
import { move, curves, motion, prefs, applyPrefs, movingOf } from './motion.js'
import { icon, animateGlyph } from './icons.js'
import {
  tip,
  describe,
  ib,
  tgl,
  seg,
  select,
  keyCaps,
  byAct,
  dialog,
  closeDialog,
  closePop,
  popOpen,
  hideTip,
  modalOpen,
  setModalState,
  paletteHooks,
  veilPose,
  alignSurface,
  confirmAction,
  toast,
} from './ui.js'

export const apps = []
const mounted = new Map()
let current = null
let currentEl = null
let activeApp = null
let bar = null
const stage = $('#stage')
const rail = $('#rail')
const globalCommands = []
const barExtras = []

export const register = app => apps.push(app)
export const addCommands = fn => globalCommands.push(fn)
export const addBarItem = fn => barExtras.push(fn)
const shellActions = new Map()
export const addShellAction = (name, fn) => shellActions.set(name, fn)
export const currentWorkspace = () => current?.id

export function mark(size = 32) {
  // Bob's Bench: three woven strokes that settle into a bench seat and legs.
  return `<svg class="ply-mark" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" aria-hidden="true"><path d="M4.2 13.6c4.6 0 6.2-7.2 12.1-7.2h15.4"/><path d="M4.2 21.2h27.6"/><path d="M9.6 21.4c0 4.6-1.6 9-4.8 9.6"/><path d="M26.4 21.4c0 4.6 1.6 9 4.8 9.6"/></svg>`
}

/* ---------- Rail ---------- */

export function buildRail() {
  const buttons = apps
    .map(
      (a, i) =>
        `<button type="button" class="rail-key mobile-slot" data-keyed="${a.id}" data-app="${a.id}" data-pinned="true" ${tip(a.name, 'Alt ' + (i + 1))}>${icon(a.icon || a.id, 22, 1.72)}</button>`
    )
    .join('')
  set(
    rail,
    `<button class="rail-logo" data-shell="apps" ${tip("Bob's Bench", modKey + ' K')}>${mark()}</button>
  <div class="rail-list" data-ui="App switcher"><span class="rail-bg"></span>${buttons}</div>
  <div class="rail-bottom">
    <button class="rail-key" data-shell="keys" ${tip('Keyboard shortcuts', '?')}>${icon('keyboard', 21)}</button>
    <button class="rail-key" data-shell="settings" ${tip('Settings', modKey + ' ,')}>${icon('settings', 21)}</button>
  </div>`
  )
  rail.onclick = handleShellClick
  if (current) placeIndicator(false)
}

function placeIndicator(smoothly = true) {
  if (!current) return
  const buttons = $$('[data-app]', rail)
  const active = buttons.find(b => b.dataset.app === current.id)
  if (!active) return
  buttons.forEach(b => (b === active ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')))
  const markEl = $('.rail-bg', rail)
  if (!smoothly) markEl.style.transition = 'none'
  markEl.style.transform = `translate(${narrow() ? active.offsetLeft : 0}px,${narrow() ? 0 : active.offsetTop}px)`
  if (!smoothly) {
    markEl.getBoundingClientRect()
    markEl.style.transition = ''
  }
}

/* ---------- App bar ---------- */

export function closeShelf(focus = false) {
  if (!bar?.classList.contains('unfolded')) return
  bar.classList.remove('unfolded')
  const b = $('[data-shell=shelf]', bar)
  b.setAttribute('aria-expanded', 'false')
  if (focus) b.focus({ preventScroll: true })
}
function toggleShelf() {
  if (bar.classList.contains('unfolded')) return closeShelf()
  const shelf = $('.shelf', bar)
  if (!shelf) return
  closePop()
  bar.classList.add('unfolded')
  $('[data-shell=shelf]', bar).setAttribute('aria-expanded', 'true')
  move(shelf, [{ clipPath: 'inset(0 14% 96% 82% round 9px)' }, { clipPath: 'inset(0 round 12px)' }], 260, curves.easeBoth)
  $$('button', shelf)
    .filter(b => b.offsetWidth)
    .forEach((b, i) =>
      move(b, [{ transform: 'translateX(9px)', opacity: 0.1 }, { transform: 'none', opacity: 1 }], 225, curves.ease, Math.min(i, 6) * 13 + 40)
    )
}
document.addEventListener(
  'pointerdown',
  e => {
    if (!e.target.closest?.('.shelf,[data-shell=shelf],.pop')) closeShelf()
  },
  true
)

function drawBar() {
  const header = document.createElement('header')
  header.className = 'app-bar'
  set(
    header,
    `<button class="hit app-title" data-shell="apps" aria-label="${esc(current.name)} · All workspaces"><span>${esc(current.name)}</span>${icon(current.icon || current.id, 20)}${icon('down', 14, 2.15)}</button>
    <span class="sep" aria-hidden="true"></span><div class="bar-context"></div>
    <div class="bar-slot"></div>
    <div class="right-bar">
     <button class="ib shelf-btn" data-shell="shelf" aria-expanded="false" ${tip('More actions')}>${icon('more', 19)}</button>
     <div class="bar-extras"></div>
     <span class="sep"></span><button class="hit cmd" data-shell="search" ${describe('Find anything', modKey + ' K')} aria-label="Find anything · ${modKey} K" aria-keyshortcuts="${mac ? 'Meta' : 'Control'}+k">${icon('search', 18)}<kbd>${modKey} K</kbd></button>
    </div>`
  )
  header.addEventListener('click', e => {
    if (e.target.closest('[data-shell]')) {
      e.stopPropagation()
      handleShellClick(e)
    }
    if (e.target.closest('.shelf button') && !e.target.closest('[data-keep]'))
      queueMicrotask(() => {
        if (!popOpen() && !$('.shelf input:focus', header)) closeShelf()
      })
  })
  return header
}

function mountBar(host, header) {
  const tools = $('.tools', host)
  if (tools) $('.bar-slot', header).append(tools)
  // Extras such as the stopwatch sit just before the workspace's main button,
  // so that button stays where it is when one appears.
  const grow = tools && $(':scope > .grow', tools)
  if (grow) grow.after($('.bar-extras', header))
  host.prepend(header)
}

export function refreshBarExtras() {
  for (const { bar: b } of mounted.values()) {
    const slot = $('.bar-extras', b)
    if (!slot) continue
    const had = !!slot.firstElementChild
    set(slot, barExtras.map(fn => fn()).join(''))
    if (!had) for (const el of $$('.fresh', slot)) growIn(el)
  }
}
/* Something new in the bar grows out of the main button's edge; nothing
   else moves, because the free space beside it gives way. */
function growIn(el) {
  if (motion.still || !el.animate || !el.offsetWidth) return
  const width = el.getBoundingClientRect().width
  const { paddingLeft, paddingRight } = getComputedStyle(el)
  el.style.overflow = 'hidden'
  const a = move(
    el,
    [
      { width: '0px', minWidth: '0px', paddingLeft: '0px', paddingRight: '0px', opacity: 0 },
      { opacity: 1, offset: 0.55 },
      { width: width + 'px', minWidth: '0px', paddingLeft, paddingRight, opacity: 1 },
    ],
    260,
    curves.easeSnap
  )
  const done = () => (el.style.overflow = '')
  if (a) a.finished.then(done, done)
  else done()
}

/* ---------- Workspace transitions ---------- */

const routes = []
let routeBase
let routeRevision = 0
function finishRoutes() {
  routeRevision++
  for (const hop of routes) {
    for (const a of hop.tracks) a.cancel()
    hop.shade.remove()
  }
  routes.length = 0
  routeBase = null
  for (const el of $$('.workspace', stage)) {
    el.hidden = el !== currentEl
    el.style.zIndex = ''
  }
}

function showWorkspace(from, el, d) {
  if (!from || motion.still || !el.animate) {
    finishRoutes()
    return
  }
  if (!routes.length) {
    routeBase = from
    routeBase.style.zIndex = '1'
  }
  const id = ++routeRevision
  let target = routeBase === el ? 0 : routes.findIndex(r => r.el === el) + 1
  if (!target && el !== routeBase) {
    const previous = routes.at(-1)?.el || routeBase
    const vertical = !narrow()
    const crop = vertical ? (d > 0 ? '100% 0% 0% 0%' : '0% 0% 100% 0%') : d > 0 ? '0% 0% 0% 100%' : '0% 100% 0% 0%'
    const shade = document.createElement('div')
    shade.className = 'route-shade'
    shade.setAttribute('aria-hidden', 'true')
    previous.append(shade)
    el.style.zIndex = String(routes.length + 2)
    const options = { duration: 345 * motion.pace, easing: curves.easeBoth, fill: 'both' }
    const tracks = [
      el.animate(
        [
          { clipPath: `inset(${crop} round 22px)`, transform: `translate${vertical ? 'Y' : 'X'}(${d * 7}%)` },
          { clipPath: 'inset(0% 0% 0% 0% round 0px)', transform: 'none' },
        ],
        options
      ),
      previous.animate([{ translate: 'none' }, { translate: vertical ? `0 ${-d * 8}%` : `${-d * 8}% 0` }], options),
      shade.animate([{ opacity: 0 }, { opacity: 0.34 }], options),
      $('.bar-context', bar).animate(
        [
          { clipPath: 'inset(0 100% 0 0)' },
          { clipPath: 'inset(0 100% 0 0)', offset: 0.1, easing: curves.easeBoth },
          { clipPath: 'inset(0 0% 0 0)', offset: 0.92 },
          { clipPath: 'inset(0 0% 0 0)' },
        ],
        { duration: options.duration, fill: 'both' }
      ),
    ]
    routes.push({ el, tracks, shade, rate: 1 })
    target = routes.length
  }
  const pending = []
  for (const [i, hop] of routes.entries()) {
    const rate = i < target ? 1 : -1
    const lead = hop.tracks[0]
    const at = lead.currentTime || 0
    const end = lead.effect.getComputedTiming().endTime
    if (rate !== hop.rate) {
      hop.rate = rate
      for (const track of hop.tracks) {
        track.currentTime = clamp(at, 0, end)
        track.playbackRate = rate
        if (rate < 0 ? at > 0 : at < end) track.play()
        else track.finish()
      }
    }
    pending.push(...hop.tracks.map(a => a.finished.catch(() => {})))
  }
  Promise.all(pending).then(() => {
    if (id === routeRevision) finishRoutes()
  })
}

function workspaceElement(app) {
  const el = document.createElement('section')
  el.className = 'workspace ' + (app.cl || app.id)
  el.setAttribute('aria-label', app.name)
  return el
}

/* Open a workspace, optionally at a sub-route such as "prompts/12". */
export function workspace(id, arg = null, write = true) {
  const app = apps.find(a => a.id === id) || apps[0]
  if (!app) return
  closeDialog()
  closePop()
  hideTip()
  if (current === app) {
    if (arg != null) activeApp.open?.(arg)
    if (write) writeHash(app.id, arg ?? activeApp.route?.())
    return
  }
  closeShelf()
  activeApp?.leave?.()
  const from = currentEl
  const direction = current ? Math.sign(apps.indexOf(app) - apps.indexOf(current)) : 0
  current = app
  document.title = app.name + " · Bob's Bench"
  root.dataset.app = app.id
  placeIndicator(!!from)
  if (from) from.inert = true
  let entry = mounted.get(app.id)
  if (!entry) {
    const el = workspaceElement(app)
    stage.append(el)
    currentEl = el
    bar = drawBar()
    const api = app.init(el)
    mountBar(el, bar)
    entry = { el, api, bar }
    mounted.set(app.id, entry)
    refreshBarExtras()
  }
  const { el, api } = entry
  currentEl = el
  bar = entry.bar
  activeApp = api
  el.hidden = false
  el.inert = false
  api.enter?.(arg)
  if (arg != null) api.open?.(arg)
  if (write) writeHash(app.id, arg ?? api.route?.())
  showWorkspace(from, el, direction)
}

/* Open a workspace and run one of its own palette commands, found by label. */
export function runAppCommand(id, match) {
  workspace(id)
  if (current?.id !== id) return false
  const command = (activeApp?.commands?.() || []).find(c => match.test(c.label))
  command?.run?.()
  return !!command
}

export function writeHash(id, arg) {
  const hash = '#' + id + (arg != null && arg !== '' ? '/' + arg : '')
  if (location.hash !== hash) {
    try {
      history.replaceState(null, '', hash)
    } catch {}
  }
}
export function routeFromHash() {
  const [id, ...rest] = location.hash.slice(1).split('/')
  return { id: id || apps[0].id, arg: rest.length ? decodeURIComponent(rest.join('/')) : null }
}

/* ---------- Settings and shortcuts ---------- */

const settingsSections = []
export const addSettings = fn => settingsSections.push(fn)

/* One settings row: the label and an optional hint on the left, the control flush right. */
export const settingRow = (label, control, hint = '', attrs = '') =>
  `<div class="bb-setting" ${attrs}><div class="bb-setting-text"><span class="bb-setting-label">${esc(label)}</span>${
    hint ? `<small class="bb-setting-hint">${esc(hint)}</small>` : ''
  }</div><div class="bb-setting-control">${control}</div></div>`
export const settingHead = title => `<h3 class="bb-setting-head">${esc(title)}</h3>`

export function settings() {
  const el = dialog({
    title: 'Settings',
    cl: 'settings',
    width: 520,
    autoFocus: false,
    body: `<div class="settings-list">
 ${settingHead('Interface')}
 ${settingRow('Motion', `<select class="field" aria-label="Motion" name="motion"><option value="system">Use system</option><option value="full">Full</option><option value="reduced">Reduced</option></select>`)}
 ${settingRow('Animation speed', seg([[2, '0.5×'], [1, '1×'], [0.67, '1.5×']], prefs.pace, 'speed'))}
 ${settingRow('Compact spacing', tgl('Compact spacing', prefs.compact, 'compact'))}
 ${settingRow('Control hints', tgl('Control hints', prefs.labels, 'labels'), 'Names and shortcuts when you point at a button')}
 <button type="button" class="bb-setting bb-setting-link" data-act="shortcuts"><span class="bb-setting-text"><span class="bb-setting-label">Keyboard shortcuts</span></span><span class="bb-setting-control">${keyCaps('?')}${icon('right', 15, 2)}</span></button>
 ${settingsSections.map(fn => fn.html()).join('')}
 </div>`,
  })
  $('[name=motion]', el).value = prefs.motion
  el.focus({ preventScroll: true })
  const change = () => {
    saveData('settings', prefs)
    applyPrefs()
  }
  el.addEventListener('change', e => {
    if (e.target.name === 'motion') {
      prefs.motion = e.target.value
      change()
    }
  })
  settingsSections.forEach(fn => fn.wire?.(el))
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    const a = b.dataset.act
    if (a === 'shortcuts') return shortcuts()
    if (a === 'speed') {
      prefs.pace = +b.dataset.value
      select(el, 'speed', b.dataset.value)
    } else if (a === 'labels' || a === 'compact') {
      prefs[a] = !prefs[a]
      b.setAttribute('aria-checked', prefs[a])
    } else return
    change()
  })
}

export function shortcuts() {
  const everywhere = [
    ['Find anything', modKey + ' K'],
    ['All workspaces', modKey + (mac ? ' ⇧ K' : ' Shift K')],
    ['Switch workspace', 'Alt 1 – ' + apps.length],
    ['Add a result', 'N'],
    ['Paste an HTML output', modKey + ' V'],
    ['Undo a delete', modKey + ' Z'],
    ['Settings', modKey + ' ,'],
    ['Keyboard shortcuts', '?'],
    ['Close', 'Esc'],
  ]
  const here = activeApp?.keys || []
  const list = rows => rows.map(([label, key]) => `<div class="bb-key-row"><span>${esc(label)}</span><span class="keys">${keyCaps(key)}</span></div>`).join('')
  dialog({
    title: 'Keyboard shortcuts',
    cl: 'shortcuts',
    width: 460,
    body: `<div class="bb-keys">${here.length ? settingHead(current.name) + list(here) : ''}${settingHead('Everywhere')}${list(everywhere)}</div>`,
  })
}

/* ---------- Command palette ---------- */

export function commandMotion(state, anchor) {
  const { el, wrap } = state
  if (motion.still || !el.animate) return
  const pane = $('.cmd-pane', el)
  const frame = $('.cmd-skin', el)
  const r = el.getBoundingClientRect()
  const lens = $('.searchbar>.i-search', el).getBoundingClientRect()
  const source = anchor?.getBoundingClientRect()
  const valid = source?.width && source?.height
  const resume = state.previousFlight
  const dx = resume?.dx ?? (valid ? source.left + source.width / 2 - lens.x - lens.width / 2 : r.width * 0.4)
  const dy = resume?.dy ?? (valid ? source.top + source.height / 2 - lens.y - lens.height / 2 : -32)
  const cx = lens.x + lens.width / 2 - r.x
  const cy = lens.y + lens.height / 2 - r.y
  const left = cx - 19
  const top = cy - 19
  const shrink = width => `calc(100% - ${width}px)`
  const barHeight = $('.searchbar', el).getBoundingClientRect().height + 2
  const one = { top: top + 'px', left: left + 'px', bottom: shrink(top + 38), right: shrink(left + 38) }
  const two = { top: '0px', left: '0px', right: '0px', bottom: shrink(barHeight) }
  const full = { top: '0px', left: '0px', right: '0px', bottom: '0px' }
  const crop = s => `inset(${s.top} ${s.right} ${s.bottom} ${s.left} round 17px)`
  const lift = 'cubic-bezier(.38,0,.15,1)'
  const unfurl = 'cubic-bezier(.22,.55,.15,1)'
  const length = 390 * motion.pace
  const tracks = []
  const track = (element, keyframes) => tracks.push(element.animate(keyframes, { duration: length, fill: 'both' }))
  track(el, [
    { transform: `translate(${dx}px,${dy}px)`, opacity: 0, easing: lift },
    { transform: `translate(${dx * 0.074}px,${dy * 0.074}px)`, opacity: 1, offset: 0.33, easing: unfurl },
    { transform: 'none', opacity: 1, offset: 0.59 },
    { transform: 'none', opacity: 1 },
  ])
  const flight = shape => [{ ...shape(one), easing: lift }, { ...shape(two), offset: 0.46, easing: unfurl }, { ...shape(full) }]
  track(frame, flight(v => v))
  track(pane, flight(v => ({ clipPath: crop(v) })))
  track($('.searchbar input', el), [
    { opacity: 0, offset: 0 },
    { opacity: 0, offset: 0.16, easing: curves.easeBoth },
    { opacity: 1, offset: 0.47 },
    { opacity: 1 },
  ])
  track($('.results', el), [
    { translate: '0 -11px', opacity: 0 },
    { translate: '0 -11px', opacity: 0, offset: 0.34, easing: curves.ease },
    { translate: '0 0', opacity: 1, offset: 0.86 },
    { translate: '0 0', opacity: 1 },
  ])
  const veil = $('.veil', wrap)
  const lead = tracks[0]
  const handoff = state.replacing && (!resume || resume.handoff)
  const fullVeil = veilPose(wrap)
  let exchange
  function exchangeVeil(from, opening, ms) {
    exchange?.cancel()
    exchange = veil.animate([from, { ...fullVeil, opacity: opening ? 1 : 0 }], {
      duration: Math.max(1, ms),
      easing: curves.easeBoth,
      fill: 'both',
    })
  }
  if (handoff) exchangeVeil(state.replacing, true, Math.min(length * 0.68, 190 * motion.pace))
  else track(veil, [{ opacity: 0, easing: curves.easeBoth }, { opacity: 1, offset: 0.83 }, { opacity: 1 }])
  if (resume) for (const a of tracks) a.currentTime = resume.fraction * length
  state.flight = () => ({ dx, dy, handoff: !!handoff, fraction: clamp((lead.currentTime || 0) / length) })
  let ticket = 0
  state.dispose = () => {
    ticket++
    if (paletteHooks.closing === state) paletteHooks.closing = null
    wrap.remove()
    exchange?.cancel()
    tracks.forEach(a => a.cancel())
    state.disconnect?.()
  }
  const direct = rate => {
    const at = clamp(lead.currentTime || 0, 0, length)
    if (handoff) exchangeVeil(veilPose(wrap), rate > 0, rate > 0 ? Math.min((length - at) / rate, 190 * motion.pace) : at / -rate)
    for (const a of tracks) {
      a.currentTime = at
      a.playbackRate = rate
      a.play()
    }
  }
  state.reopen = () => {
    ticket++
    paletteHooks.closing = null
    setModalState(state)
    wrap.classList.replace('cmd-out', 'palette')
    wrap.inert = false
    wrap.removeAttribute('aria-hidden')
    direct(1)
    $('input', el).focus({ preventScroll: true })
  }
  state.exit = () => {
    if (motion.still || (lead.currentTime || 0) < 1) return state.dispose()
    const id = ++ticket
    paletteHooks.closing = state
    wrap.inert = true
    wrap.classList.replace('palette', 'cmd-out')
    wrap.setAttribute('aria-hidden', 'true')
    direct(-1.57)
    const clean = () => {
      if (id === ticket && paletteHooks.closing === state) state.dispose()
    }
    lead.finished.then(clean, clean)
  }
}

export function commandRank(item, words) {
  const name = item.label.toLocaleLowerCase()
  const search = `${item.group} ${item.info || ''}`.toLocaleLowerCase()
  let cost = 0
  for (const word of words) {
    if (!word) continue
    if (name === word) cost -= 40
    else if (name.startsWith(word)) cost -= 15
    else if (name.includes(word)) cost += name.indexOf(word) * 0.3
    else if (search.includes(word)) cost += 12
    else {
      let pos = -1
      let hops = 0
      for (const letter of word) {
        const next = name.indexOf(letter, pos + 1)
        if (next < 0) return Infinity
        hops += next - pos - 1
        pos = next
      }
      cost += 18 + hops
    }
  }
  return cost
}

/* Groups that say nothing a search result needs: their name stays out of the row. */
const quietGroups = new Set(['Actions', 'Help and settings'])

/* The label with each searched word marked where it first appears. */
function marked(label, words) {
  const lower = label.toLocaleLowerCase()
  const spans = words
    .filter(Boolean)
    .map(w => [lower.indexOf(w), w.length])
    .filter(([at]) => at >= 0)
    .map(([at, n]) => [at, at + n])
    .sort((a, b) => a[0] - b[0])
  let html = ''
  let pos = 0
  for (const [a, b] of spans) {
    if (b <= pos) continue
    const from = Math.max(a, pos)
    html += esc(label.slice(pos, from)) + '<mark>' + esc(label.slice(from, b)) + '</mark>'
    pos = b
  }
  return html + esc(label.slice(pos))
}

/* A sliding highlight that stretches between rows, shared by the palette and choosers. */
export function sledder(results, sled) {
  return function place(node, slide = true) {
    if (!slide || !node) movingOf(sled)?.move?.cancel()
    if (!node) {
      sled.hidden = true
      return
    }
    const from = slide && !sled.hidden ? sled.getBoundingClientRect() : null
    const x = node.offsetLeft
    const y = node.offsetTop
    const w = node.offsetWidth
    const h = node.offsetHeight
    const final = `translate3d(${x}px,${y}px,0)`
    sled.hidden = false
    Object.assign(sled.style, { width: w + 'px', height: h + 'px', transform: final })
    if (!from || !from.width || !h || !w || motion.still) return
    const r = results.getBoundingClientRect()
    const ax = from.left - r.x
    const ay = from.top - r.y + results.scrollTop
    const dx = ax - x
    const dy = ay - y
    if (Math.abs(dy) + Math.abs(dx) > 0.7 && Math.abs(dy) < r.height * 1.2) {
      const wide = Math.min(Math.abs(dx) * 0.21, w * 0.18)
      const high = Math.min(Math.abs(dy) * 0.29, h * 0.55)
      move(
        sled,
        [
          { transform: `translate3d(${ax}px,${ay}px,0) scale(${from.width / w},${from.height / h})` },
          {
            transform: `translate3d(${x + dx * 0.36 - wide * 0.5}px,${y + dy * 0.36 - high * 0.5}px,0) scale(${1 + wide / w},${1 + high / h})`,
            offset: 0.49,
          },
          { transform: final },
        ],
        Math.min(285, 188 + Math.hypot(dx, dy) * 0.23),
        curves.ease
      )
    }
  }
}

export function palette(onlyApps = false, origin) {
  closeShelf()
  let grid = !!onlyApps
  const trigger = origin || $(grid ? '.app-title' : '.cmd', bar)
  if (paletteHooks.closing) {
    const old = paletteHooks.closing
    if (!motion.still && old.owner === current && !old.consumed) {
      old.reopen()
      if (old.wrap.classList.contains('cmd-grid') !== grid) old.switchView(grid)
      return
    }
  }
  const applications = apps.map((a, i) => ({
    group: 'Workspaces',
    label: a.name,
    app: a.id,
    info: a.tags,
    icon: a.icon || a.id,
    key: 'Alt ' + (i + 1),
    run: () => workspace(a.id),
  }))
  const primary = (activeApp?.commands?.() || []).map(it => ({ ...it, group: it.group || current.name }))
  // A workspace's own command wins over a global one with the same name.
  const own = new Set(primary.map(it => it.label.toLocaleLowerCase()))
  const extra = globalCommands
    .flatMap(fn => fn())
    .filter(it => !own.has(it.label.toLocaleLowerCase()))
    .map(it => ({ ...it, group: it.group || 'Actions' }))
  const settingsItems = [
    { label: 'Keyboard shortcuts', icon: 'keyboard', key: '?', run: shortcuts },
    { label: 'Settings', icon: 'settings', key: modKey + ' ,', run: settings },
  ].map(it => ({ ...it, group: 'Help and settings' }))
  const searchable = extra.filter(it => it.searchOnly)
  const always = extra.filter(it => !it.searchOnly)
  // Without a query: this workspace's first commands, the app's own, every workspace, then help.
  const browse = [...primary.slice(0, 5), ...always, ...applications, ...settingsItems]
  const items = [...browse, ...primary.slice(5), ...searchable]
  items.forEach((it, i) => (it.uid = it.app ? 'choice-app-' + it.app : 'choice-' + i))
  let matches = []
  let index = -1
  let choices = []
  let lastPick = null
  let wasGrid = grid
  let mouseX = -1
  let mouseY = -1
  const el = dialog({
    cl: 'palette commands',
    width: 598,
    customMotion: true,
    autoFocus: false,
    raw: `<div aria-hidden="true" class="cmd-skin"></div><div class="cmd-pane"><div class="searchbar">${icon('search', 21, 1.85)}<input class="grow" role="combobox" aria-expanded="true" aria-controls="bench-choices" aria-autocomplete="list" spellcheck="false" autocomplete="off" autocapitalize="none" aria-label="Search workspaces, prompts, models, results and actions" autofocus>
      ${ib('close', 'Clear search', 'clear', 'sm', 15, 'hidden')}<div class="cmd-mode flex" aria-label="View">${ib('list', 'Commands', 'actions', 'sm', 17) + ib('appgrid', 'All workspaces', 'all', 'sm', 15)}</div>
      <button class="cmd-esc hit" data-dismiss aria-label="Close">Esc</button></div>
      <div class="results scroll slim"><div class="cmd-sled" hidden></div><div role="listbox" id="bench-choices"></div></div>
      <div class="cmd-bottom flex">${ib('settings', 'Settings', 'settings', 'sm', 17)}${ib('keyboard', 'Keyboard shortcuts', 'keys', 'sm', 18)}
      <span class="grow"></span><button class="cmd-go btn subtle sm" data-act="run"></button></div></div>`,
  })
  const modal = modalOpen()
  const wrap = modal.wrap
  const input = $('input', el)
  const results = $('.results', el)
  const list = $('#bench-choices', el)
  const sled = $('.cmd-sled', el)
  const place = sledder(results, sled)
  modal.owner = current
  const go = byAct(el, 'run')
  function affordance() {
    const item = matches[index]
    go.disabled = !item
    go.hidden = !item
    if (!item) return
    const verb = item.verb || (item.app ? 'Open' : 'Run')
    if (go.textContent !== verb) set(go, `<span>${esc(verb)}</span>${icon('enter', 15)}`)
    go.setAttribute('aria-label', verb + ' ' + item.label)
  }
  function pick(i, scroll = false, animate = true) {
    const prev = choices[index]
    if (prev) {
      prev.classList.remove('current')
      prev.setAttribute('aria-selected', 'false')
    }
    index = matches.length ? (i + matches.length) % matches.length : -1
    const active = choices[index]
    if (active) {
      active.classList.add('current')
      active.setAttribute('aria-selected', 'true')
      input.setAttribute('aria-activedescendant', active.id)
      if (scroll) {
        const y = active.offsetTop
        const edge = y + active.offsetHeight
        if (y < results.scrollTop) results.scrollTop = Math.max(0, y - 7)
        else if (edge > results.scrollTop + results.clientHeight) results.scrollTop = edge - results.clientHeight + 7
      }
      if (animate && lastPick !== active.id) animateGlyph(active)
      lastPick = active.id
    } else input.removeAttribute('aria-activedescendant')
    place(active, animate)
    affordance()
  }
  function pieces(node) {
    const glyph = $('svg.i', node)
    const label = $('.clip', node)
    const range = document.createRange()
    range.selectNodeContents(label)
    const center = rect => ({ x: rect.x + rect.width * 0.5, y: rect.y + rect.height * 0.5, w: rect.width, h: rect.height })
    const rect = glyph.getBoundingClientRect()
    return [
      [glyph, center(rect), rect],
      [label, center(range.getBoundingClientRect()), label.getBoundingClientRect()],
    ]
  }
  function transfer(old, now, delay) {
    for (let j = 0; j < now.length; j++) {
      const [node, to, bounds] = now[j]
      const from = old[j][1]
      if (!from.w || !to.w) continue
      const sx = from.w / to.w
      const sy = from.h / to.h
      const dx = to.x - bounds.x - bounds.width * 0.5
      const dy = to.y - bounds.y - bounds.height * 0.5
      const x = from.x - to.x - dx * (sx - 1)
      const y = from.y - to.y - dy * (sy - 1)
      move(node, [{ transform: `translate(${x}px,${y}px) scale(${sx},${sy})` }, { transform: 'none' }], j ? 329 : 351, curves.easeBoth, delay)
    }
  }
  function paint(initial = false, keep = '') {
    const query = input.value.trim().toLocaleLowerCase()
    const words = query.split(/\s+/)
    const currentHeight = initial ? 0 : results.getBoundingClientRect().height
    const switching = wasGrid !== grid
    const previous = new Map()
    const origins = new Map()
    if (!initial && !motion.still) {
      const view = results.getBoundingClientRect()
      for (const n of choices) {
        const r = n.getBoundingClientRect()
        if (r.bottom < view.top || r.top > view.bottom + 4) continue
        previous.set(n.id, r)
        if (switching && n.dataset.choice) origins.set(n.id, pieces(n))
      }
    }
    wasGrid = grid
    const pool = grid ? applications : items
    if (query) {
      matches = pool
        .map(it => [it, commandRank(it, words)])
        .filter(([, cost]) => Number.isFinite(cost))
        .sort((a, b) => a[1] - b[1])
        .map(([it]) => it)
        .slice(0, 60)
    } else if (!grid) {
      matches = browse
    } else matches = pool
    wrap.classList.toggle('cmd-grid', grid)
    input.placeholder = grid ? 'Switch workspace…' : 'Search prompts, models, results and actions…'
    byAct(el, 'clear').hidden = !input.value
    for (const b of $$('.cmd-mode button', el)) b.setAttribute('aria-pressed', grid === (b.dataset.act === 'all'))
    const chosen = keep || (!query && grid ? applications.find(a => a.app === current.id)?.uid : '')
    const selected = Math.max(0, matches.findIndex(it => it.uid === chosen))
    const markup = matches
      .map((it, i) => {
        const startGroup = !query && !grid && it.group !== matches[i - 1]?.group
        // While searching, the hint says the most useful thing, else the group when it tells something.
        const aside = query ? it.hint || (quietGroups.has(it.group) ? '' : it.group) : it.hint
        return `${startGroup ? `<div role="presentation" class="menu-label">${esc(it.group)}</div>` : ''}<button type="button" role="option" tabindex="-1" id="${it.uid}" class="item" data-id="${i}" aria-selected="false" ${it.app ? `data-choice="${it.app}"` : ''}>
       ${icon(it.icon || 'enter', grid ? 25 : 18, grid ? 1.6 : 1.8)}<span class="clip">${marked(it.label, words)}</span>
       ${grid ? '' : `<span class="grow"></span>${aside ? `<span class="cmd-group">${esc(aside)}</span>` : ''}${it.key ? `<span class="end keys">${keyCaps(it.key)}</span>` : ''}`}
      </button>`
      })
      .join('')
    set(
      list,
      markup ||
        `<div class="empty" role="status"><b>No matches for “${esc(query.slice(0, 40))}”</b><div>Try the name of a prompt, a model or an action.</div></div>`
    )
    results.scrollTop = 0
    choices = $$('button', list)
    index = -1
    movingOf(results)?.move?.cancel()
    pick(selected, grid && !query, false)
    if (initial || motion.still) return
    const bounds = results.getBoundingClientRect()
    if (Math.abs(currentHeight - bounds.height) > 1)
      move(
        results,
        [
          { height: currentHeight + 'px', maxHeight: currentHeight + 'px' },
          { height: bounds.height + 'px', maxHeight: bounds.height + 'px' },
        ],
        260,
        curves.easeBoth
      )
    const onScreen = choices.map(n => ({ n, r: n.getBoundingClientRect() })).filter(({ r }) => r.bottom > bounds.top && r.top < bounds.bottom + 10)
    for (const item of onScreen) if (origins.has(item.n.id)) item.parts = pieces(item.n)
    onScreen.forEach(({ n, r, parts }, i) => {
      const old = previous.get(n.id)
      if (parts) {
        transfer(origins.get(n.id), parts, Math.min(i, 7) * 7)
        const extraNode = $('.keys,.cmd-group', n)
        if (extraNode) move(extraNode, [{ opacity: 0, translate: '8px 0' }, { opacity: 1, translate: 'none' }], 170, curves.ease, 122)
      } else if (old && old.bottom > bounds.top && old.top < bounds.top + currentHeight) {
        const dx = old.x - r.x
        const dy = old.y - r.y
        if (switching || Math.abs(dx) + Math.abs(dy) > 1)
          move(n, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], switching ? 365 : 245, curves.easeBoth, switching ? Math.min(i, 10) * 9 : 0)
      } else {
        const row = Math.floor((r.top - bounds.top) / Math.max(r.height, 1))
        move(n, [{ translate: grid ? '-9px 0' : '0 -6px', opacity: 0 }, { translate: '0 0', opacity: 1 }], 204, curves.ease, clamp(row, 0, 8) * 9)
      }
    })
    if (switching)
      move(sled, [{ clipPath: 'inset(0 100% 0 0 round 10px)' }, { clipPath: 'inset(0 0% 0 0 round 10px)' }], 330, curves.easeBoth, 35, 'stroke')
  }
  function changeView(appsOnly) {
    if (grid === appsOnly) return
    grid = appsOnly
    paint(false, matches[index]?.app ? matches[index].uid : '')
    input.focus({ preventScroll: true })
  }
  const run = i => {
    const item = matches[i]
    if (!item) return
    modal.consumed = true
    closeDialog()
    item.run?.()
  }
  results.onpointermove = e => {
    if (e.pointerType !== 'mouse' || (e.clientX === mouseX && e.clientY === mouseY)) return
    mouseX = e.clientX
    mouseY = e.clientY
    const n = e.target.closest('button[data-id]')
    if (n && +n.dataset.id !== index) pick(+n.dataset.id)
  }
  results.onpointerdown = e => {
    if (e.pointerType === 'mouse' && e.target.closest('button')) e.preventDefault()
  }
  el.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b || b.disabled) return
    if (b.dataset.id != null) return run(+b.dataset.id)
    switch (b.dataset.act) {
      case 'run':
        run(index)
        break
      case 'all':
        changeView(true)
        break
      case 'actions':
        changeView(false)
        break
      case 'clear':
        input.value = ''
        paint()
        input.focus()
        break
      case 'settings':
        settings()
        break
      case 'keys':
        shortcuts()
        break
    }
  })
  input.oninput = () => paint()
  input.onkeydown = e => {
    if (e.isComposing || popOpen()) return
    const key = e.key
    if (key === 'Enter') {
      e.preventDefault()
      run(index)
      return
    }
    if (!choices.length) return
    const w = grid ? Math.max(1, Math.round(list.clientWidth / choices[0].offsetWidth)) : 1
    let step
    if (key === 'ArrowDown') step = w
    else if (key === 'ArrowUp') step = -w
    else if (grid && !input.value && key === 'ArrowLeft') step = -1
    else if (grid && !input.value && key === 'ArrowRight') step = 1
    else if (key === 'PageDown' || key === 'PageUp')
      step = (key === 'PageUp' ? -1 : 1) * w * Math.max(1, Math.floor(results.clientHeight / choices[0].offsetHeight) - 1)
    else return
    e.preventDefault()
    pick(index + step, true)
  }
  modal.switchView = changeView
  paint(true)
  alignSurface(el)
  commandMotion(modal, trigger)
  input.focus({ preventScroll: true })
  const sizing = new ResizeObserver(() => {
    if (modalOpen() === modal) place(choices[index], false)
  })
  sizing.observe(list)
  modal.disconnect = () => sizing.disconnect()
  modal.close = () => {
    if (paletteHooks.closing !== modal) modal.disconnect()
  }
}

/* ---------- Shell clicks and keys ---------- */

function handleShellClick(e) {
  const b = e.target.closest('button')
  if (!b || b.disabled) return
  const a = b.dataset.shell
  if (b.dataset.app) return workspace(b.dataset.app)
  if (shellActions.has(a)) return shellActions.get(a)(b, e)
  if (a === 'apps') palette(true, b)
  if (a === 'keys') shortcuts()
  if (a === 'shelf') toggleShelf()
  if (a === 'settings') settings()
  if (a === 'search') palette(false, b)
}

const keyHandlers = []
export const addKeys = fn => keyHandlers.push(fn)

function handleKey(e) {
  if (e.defaultPrevented || e.isComposing) return
  const key = e.key.toLowerCase()
  const mod = e.metaKey || e.ctrlKey
  if (popOpen()) {
    if (key === 'escape') {
      e.preventDefault()
      closePop(true)
    }
    return
  }
  const modal = modalOpen()
  if (mod && key === 'k' && (!modal || modal.wrap.classList.contains('palette'))) {
    e.preventDefault()
    if (modal && modal.wrap.classList.contains('cmd-grid') !== e.shiftKey) modal.switchView(e.shiftKey)
    else if (modal) closeDialog()
    else palette(e.shiftKey)
    return
  }
  if (modal) {
    if (key === 'escape') {
      e.preventDefault()
      if (modal.escape) modal.escape()
      else closeDialog()
    }
    if (key === 'tab') {
      const f = $$('input,button,select,textarea,a[href],[tabindex="0"]', modal.el).filter(x => !x.disabled && x.getClientRects().length)
      const i = f.indexOf(document.activeElement)
      if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) {
        e.preventDefault()
        f[e.shiftKey ? f.length - 1 : 0]?.focus()
      }
    }
    modal.key?.(e, key, mod)
    return
  }
  if (key === 'escape' && bar?.classList.contains('unfolded')) {
    e.preventDefault()
    closeShelf(true)
    return
  }
  if (editing(e)) {
    if (key === 'escape') e.target.blur()
    return
  }
  if (mod && key === ',') {
    e.preventDefault()
    settings()
    return
  }
  if (e.altKey && !mod && apps[+key - 1]) {
    e.preventDefault()
    workspace(apps[+key - 1].id)
    return
  }
  if (e.altKey && /^Digit\d$/.test(e.code) && apps[+e.code.slice(5) - 1]) {
    e.preventDefault()
    workspace(apps[+e.code.slice(5) - 1].id)
    return
  }
  if (!mod && key === '?') {
    e.preventDefault()
    shortcuts()
    return
  }
  if ((key === ' ' || key === 'enter') && e.target.closest?.('button')) return
  for (const fn of keyHandlers) if (fn(e, key, mod)) return
  activeApp?.key?.(e, key, mod)
}

export function startShell() {
  buildRail()
  document.addEventListener('keydown', handleKey)
  addEventListener('resize', () => {
    placeIndicator(false)
    activeApp?.resize?.()
  })
  addEventListener('hashchange', () => {
    const { id, arg } = routeFromHash()
    workspace(id, arg, false)
  })
  const { id, arg } = routeFromHash()
  workspace(id, arg)
}

export { confirmAction, toast }
