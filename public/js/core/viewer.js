// A result, full screen: the output runs sandboxed at a chosen viewport,
// with its score and details beside it. Edits save as you go.
import { $, $$, esc, set, debounce, loadData, saveData, editing } from './util.js'
import { move, curves, motion } from './motion.js'
import { icon } from './icons.js'
import { dialog, closeDialog, modalOpen, toast, ib, tip, describe, seg, select, menu, rowItem, unitsHtml } from './ui.js'
import { store, saveRun, removeRun, uploadArtifact, primary, artifactUrl, thumbUrl, api, refreshRun, runsOf } from './store.js'
import { ratingHtml, wireRating } from './rating.js'
import { EFFORTS, EFFORT_LABELS, fmtDuration, parseDuration, parseCost, parseTokens, fmtCost, fmtLongDate, fmtTime, effortLabel, fmt, fixed } from './format.js'
import { interfaceSuggestions } from './addResult.js'
import { fetchRelease } from './release.js'
import { workspace } from './shell.js'

export const DEVICES = [
  ['desktop', 'Desktop', 1440, 900],
  ['laptop', 'Laptop', 1280, 800],
  ['tablet', 'Tablet', 820, 1180],
  ['phone', 'Phone', 390, 844],
  ['fill', 'Fill', 0, 0],
]
export const deviceOf = key => DEVICES.find(d => d[0] === key) || DEVICES[0]
// Screen corner radius and bezel of each device, in its own pixels.
export const RADII = { desktop: 10, laptop: 10, tablet: 24, phone: 44, fill: 10 }
const BEZEL = { tablet: 10, phone: 10 }

/* The box's layout size. Its drawn size (getBoundingClientRect) shrinks while
   an entrance transform such as scale(.985) plays, and nothing measures again
   once that transform ends. Computed sizes keep their fractions, so the frame
   meets the edges exactly. */
function layoutBox(el) {
  const cs = getComputedStyle(el)
  const width = parseFloat(cs.width)
  const height = parseFloat(cs.height)
  return Number.isFinite(width) && Number.isFinite(height) ? { width, height } : { width: el.clientWidth, height: el.clientHeight }
}

/* Fit a fixed viewport into a box, scaling down only. */
export function fitFrame(screen, device, frame, pad = 24) {
  const [key, , w, h] = device
  const box = layoutBox(screen)
  frame.dataset.device = key
  if (key === 'fill' || !w) {
    Object.assign(frame.style, { width: '100%', height: '100%', transform: 'none', left: '0', top: '0' })
    return 1
  }
  const scale = Math.min(1, (box.width - pad) / w, (box.height - pad) / h)
  Object.assign(frame.style, {
    width: w + 'px',
    height: h + 'px',
    transform: `scale(${scale})`,
    left: Math.max(0, (box.width - w * scale) / 2) + 'px',
    top: Math.max(0, (box.height - h * scale) / 2) + 'px',
  })
  return scale
}

/* Change device with a morph: the frame glides to its new size while the
   page inside reflows at every step. Returns the animation. */
export function morphFrame(screen, device, frame, pad = 24, delay = 0) {
  const keys = ['width', 'height', 'left', 'top', 'transform']
  const from = Object.fromEntries(keys.map(k => [k, getComputedStyle(frame)[k]]))
  fitFrame(screen, device, frame, pad)
  const to = Object.fromEntries(keys.map(k => [k, frame.style[k]]))
  // A filled screen has percentage sizes; measure them in pixels.
  if (to.width.endsWith('%')) {
    const box = layoutBox(screen)
    Object.assign(to, { width: box.width + 'px', height: box.height + 'px', left: '0px', top: '0px', transform: 'none' })
  }
  return move(frame, [from, to], 520, curves.easeBoth, delay, 'device')
}

export const SANDBOX = 'allow-scripts allow-modals allow-pointer-lock allow-popups allow-forms allow-downloads'

export function frameFor(a, { lazy = false, title = 'Model output' } = {}) {
  if (!a) return `<div class="bb-noframe center stack">${icon('alert', 22)}<span>No output file</span></div>`
  if (a.mime.startsWith('image/'))
    return `<img class="bb-media" src="${artifactUrl(a)}" alt="${esc(title)}" ${lazy ? 'loading="lazy"' : ''}>`
  if (a.mime.startsWith('video/')) return `<video class="bb-media" src="${artifactUrl(a)}" controls muted playsinline></video>`
  if (a.mime === 'text/html')
    return `<iframe class="bb-iframe" title="${esc(title)}" sandbox="${SANDBOX}" ${lazy ? 'loading="lazy"' : ''} src="${artifactUrl(a)}" referrerpolicy="no-referrer"></iframe>`
  return `<iframe class="bb-iframe bb-plain" title="${esc(title)}" sandbox="" src="${artifactUrl(a)}"></iframe>`
}

/* Outputs fade in once they have loaded, so a page never flashes half drawn.
   A slow page shows anyway after a moment. */
export function revealFrames(scope, onReady) {
  scope.addEventListener(
    'load',
    e => {
      if (!e.target.matches?.('iframe.bb-iframe')) return
      e.target.classList.add('ready')
      onReady?.(e.target)
    },
    true
  )
}
export function revealSoon(scope, ms = 1400) {
  setTimeout(() => $$('iframe.bb-iframe:not(.ready)', scope).forEach(f => f.classList.add('ready')), ms)
}

const describeRun = r => {
  const m = store.models.get(r.modelId)
  return (m?.name || 'Unknown model') + (r.reasoning ? ' · ' + effortLabel(r.reasoning) : '')
}
const STATUS = { ok: 'Works', partial: 'Partly works', failed: 'Failed' }
const ERRORS = {
  durationS: 'Try 4m 12s, 4:12 or 252',
  costUsd: 'Try 0.42',
  tokensOut: 'Try 12,400 or 12.4k',
  tokensIn: 'Try 900 or 1.2k',
  attempts: 'A whole number, 1 or more',
}
const kb = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
/* Long names lose their middle, never their extension. */
function fileName(name) {
  const dot = name.lastIndexOf('.')
  const keep = Math.min(name.length, Math.max(12, dot > 0 ? name.length - dot + 6 : 8))
  if (name.length <= keep + 4) return `<span class="bb-fname" title="${esc(name)}"><span class="a">${esc(name)}</span></span>`
  return `<span class="bb-fname" title="${esc(name)}"><span class="a">${esc(name.slice(0, -keep))}</span><span class="b">${esc(name.slice(-keep))}</span></span>`
}

/* A picture that flies between a card and the viewer's frame. */
function fly(src, a, b, { from = 10, to = 10, ms = 420, curve = curves.easeBoth } = {}) {
  const ghost = document.createElement('div')
  ghost.className = 'bb-fly'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.innerHTML = `<img src="${esc(src)}" alt="">`
  Object.assign(ghost.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', borderRadius: to + 'px' })
  $('#overlays').append(ghost)
  const anim = ghost.animate(
    [
      { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px', borderRadius: from + 'px' },
      { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px', borderRadius: to + 'px' },
    ],
    { duration: ms * motion.pace, easing: curve, fill: 'both' }
  )
  return { ghost, anim }
}
const onScreen = r => r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth

export function openResult(runId, ids, { from } = {}) {
  let order = ids?.length ? ids : runsOf({ promptId: store.runs.get(runId)?.promptId }).map(r => r.id)
  if (!order.includes(runId)) order = [runId, ...order]
  let index = order.indexOf(runId)
  let device = deviceOf(loadData('viewer.device', 'desktop'))
  let panel = loadData('viewer.panel', true)
  let rating
  let leaving = false
  const wide = ['desktop', 'laptop', 'fill'].includes(device[0])
  const flight = wide && !motion.still && from?.isConnected && $('img', from)?.complete ? from : null
  // The size readout waits for the frame: while the picture flies in from the card, it would sit under nothing.
  let opened = !flight
  const el = dialog({
    cl: 'bb-viewer',
    width: '100%',
    customMotion: !!flight,
    raw: `<div class="bb-viewer-head">
      <div class="flex bb-nav">${ib('left', 'Previous result', 'prev', 'sm', 17, '', '←')}${ib('right', 'Next result', 'next', 'sm', 17, '', '→')}</div>
      <div class="stack bb-viewer-title grow"></div>
      <div class="bb-devices">${seg(DEVICES.map(([k, label]) => [k, label]), device[0], 'device')}</div>
      <span class="sep"></span>
      ${ib('reset', 'Reload output', 'reload', 'sm', 17, '', 'R')}
      <a class="ib sm" data-act="open" target="_blank" rel="noopener" ${tip('Open in a new tab')}>${icon('expand', 17)}</a>
      <a class="ib sm" data-act="download" ${tip('Download file')}>${icon('transfers', 17)}</a>
      ${ib('sidebar', 'Details panel', 'panel', 'sm', 17, `aria-pressed="${panel}"`, 'D')}
      ${ib('close', 'Close', 'dismiss', 'sm', 17, 'data-dismiss', 'Esc')}
    </div>
    <div class="bb-viewer-body${panel ? '' : ' no-panel'}">
      <div class="bb-screen"><div class="bb-fit"><div class="bb-frame" data-device="${device[0]}"></div></div><div class="bb-readout bb-size" aria-hidden="true" hidden></div></div>
      <aside class="bb-side scroll slim" aria-label="Result details"></aside>
    </div>`,
  })
  const modal = modalOpen()
  const screen = $('.bb-screen', el)
  const fitBox = $('.bb-fit', el)
  const frame = $('.bb-frame', el)
  const side = $('.bb-side', el)
  const size = $('.bb-size', el)
  const fit = () => {
    fitFrame(fitBox, device, frame, 0)
    readout()
  }
  const resize = new ResizeObserver(fit)
  resize.observe(fitBox)
  modal.close = () => {
    resize.disconnect()
    cancelAnimationFrame(tracking)
    off()
    if (pending.size) send()
  }
  revealFrames(screen, () => frame.classList.remove('loading'))

  const run = () => store.runs.get(order[index])
  // Field edits are merged per result and sent together, so a quick edit
  // to one field never drops a pending edit to another.
  const pending = new Map()
  const send = async () => {
    const batch = [...pending.entries()]
    pending.clear()
    for (const [id, fields] of batch) {
      try {
        await saveRun(id, fields)
        flash()
      } catch (err) {
        toast(err.message)
      }
    }
  }
  const later = debounce(send, 450)
  const patch = (id, fields) => {
    pending.set(id, { ...(pending.get(id) || {}), ...fields })
    later()
  }
  patch.flush = (id, fields) => {
    pending.set(id, { ...(pending.get(id) || {}), ...fields })
    later.cancel()
    send()
  }
  function flash() {
    const s = $('.bb-saved', side)
    if (!s) return
    s.hidden = false
    move(s, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 1600, 'linear')
  }

  /* ---------- The device readout under the frame ---------- */

  let tracking = 0
  const frameScale = () => {
    const t = getComputedStyle(frame).transform
    return t && t !== 'none' ? new DOMMatrixReadOnly(t).a : 1
  }
  function readout() {
    const a = primary(run())
    if (!a || !frame.isConnected || !opened) return (size.hidden = true)
    const cs = getComputedStyle(frame)
    const w = parseFloat(cs.width)
    const h = parseFloat(cs.height)
    const scale = frameScale()
    if (!w || !h) return (size.hidden = true)
    size.innerHTML = `<b>${Math.round(w)}</b> × <b>${Math.round(h)}</b><i>·</i><b>${Math.round(scale * 100)}</b> %`
    const f = frame.getBoundingClientRect()
    const s = screen.getBoundingClientRect()
    const below = f.bottom - s.top + 10 + (BEZEL[device[0]] || 0) * scale
    size.style.transform = `translate(${Math.round(f.left - s.left + f.width / 2)}px, ${Math.round(Math.min(below, s.height - 26))}px) translateX(-50%)`
    size.hidden = false
  }
  // While the frame morphs, the numbers follow it.
  function follow(anim) {
    cancelAnimationFrame(tracking)
    const step = () => {
      readout()
      if (anim?.playState === 'running' || anim?.playState === 'pending') tracking = requestAnimationFrame(step)
    }
    step()
  }

  function paintHead() {
    const r = run()
    const p = store.prompts.get(r?.promptId)
    set(
      $('.bb-viewer-title', el),
      r
        ? `<b class="clip">${esc(describeRun(r))}</b><span class="clip">${esc(p?.title || '')} · ${esc(fmtLongDate(r.runAt))}${order.length > 1 ? ` · <span class="tnum">${index + 1} of ${order.length}</span>` : ''}</span>`
        : ''
    )
    $('[data-act=prev]', el).disabled = order.length < 2
    $('[data-act=next]', el).disabled = order.length < 2
    const a = primary(r)
    const open = $('[data-act=open]', el)
    const down = $('[data-act=download]', el)
    open.hidden = down.hidden = !a
    if (a) {
      open.href = artifactUrl(a)
      down.href = artifactUrl(a) + '?download'
      down.setAttribute('download', a.filename)
    }
  }
  function paintFrame(animate = false) {
    const r = run()
    const a = primary(r)
    set(frame, frameFor(a, { title: describeRun(r) }))
    frame.dataset.kind = a ? a.mime.split('/')[0] : 'none'
    frame.classList.toggle('loading', !!a && a.mime === 'text/html')
    screen.classList.toggle('media', !!a && !a.mime.includes('html'))
    revealSoon(frame)
    fit()
    if (animate) move(frame, [{ opacity: 0, transform: frame.style.transform + ' translateY(6px)' }, { opacity: 1, transform: frame.style.transform }], 260, curves.ease)
  }

  /* ---------- Side panel ---------- */

  const editAttrs = (name, value, label, extra = '') =>
    `class="bb-edit num" name="${name}" value="${esc(value)}" placeholder="Add" autocomplete="off" spellcheck="false" aria-label="${esc(label)}" ${extra}`
  // A KPI tile you can edit: the value reads like every other KPI (units
  // small and soft); the field under it takes over while you type.
  const stat = (label, name, value, spoken = label, extra = '') =>
    `<label class="bb-fact bb-kpi"><span class="bb-fact-label">${esc(label)}</span><b class="bb-fact-value" aria-hidden="true">${unitsHtml(value)}</b><input ${editAttrs(name, value, spoken, extra)}><small class="bb-fact-error" hidden></small></label>`
  function row(label, inner, cl = '') {
    return `<div class="bb-detail ${cl}"><span class="bb-label">${esc(label)}</span>${inner}</div>`
  }
  function paintSide() {
    const r = run()
    if (!r) return set(side, '')
    const m = store.models.get(r.modelId)
    const p = store.prompts.get(r.promptId)
    const files = r.artifacts || []
    const stale = p && r.promptRevision < p.revision
    set(
      side,
      `<section class="bb-hero">
        <div class="bb-hero-head">
          <h2>Score</h2>
          <span class="bb-saved" hidden>${icon('check', 13, 2.2)}Saved</span>
          <span class="grow"></span>
          ${r.status !== 'ok' ? `<span class="bb-pill">${esc(STATUS[r.status])}</span>` : ''}
          ${ib('star', r.starred ? 'Remove from favourites' : 'Mark as favourite', 'star', 'sm ' + (r.starred ? 'starred' : ''), 17, `aria-pressed="${r.starred}"`, 'S')}
        </div>
        ${ratingHtml(r.score, { label: 'Score' })}
      </section>
      <section class="bb-facts">
        <div class="bb-fact-grid">
          ${stat('Time', 'durationS', r.durationS != null ? fmtDuration(r.durationS) : '', 'Time taken')}
          ${stat('Cost', 'costUsd', r.costUsd != null ? fmtCost(r.costUsd) : '')}
          <div class="bb-fact bb-kpi"><span class="bb-fact-label">Tokens</span><b class="bb-fact-value" aria-hidden="true">${unitsHtml(r.tokensOut != null ? fmt(r.tokensOut) : '')}</b><input ${editAttrs('tokensOut', r.tokensOut != null ? fmt(r.tokensOut) : '', 'Output tokens')}><label class="bb-fact-sub"><input class="bb-edit num" name="tokensIn" value="${esc(r.tokensIn != null ? fmt(r.tokensIn) : '')}" placeholder="Add input tokens" autocomplete="off" spellcheck="false" aria-label="Input tokens"><span>in</span></label><small class="bb-fact-error" hidden></small></div>
          ${stat('Attempts', 'attempts', String(r.attempts || 1), 'Attempts', 'inputmode="numeric"')}
        </div>
        <button type="button" class="hit bb-public" data-act="model" hidden></button>
      </section>
      <section class="st-section bb-details">
        <h2>Details</h2>
        ${row('Model', `<button type="button" class="hit bb-link" data-act="model"><span class="clip">${esc(m?.name || '—')}</span>${icon('right', 13, 2)}</button>`)}
        ${row('Prompt', `<button type="button" class="hit bb-link" data-act="prompt"><span class="clip">${esc(p?.title || '—')}</span>${icon('right', 13, 2)}</button>`)}
        ${stale ? `<p class="bb-warn">${icon('alert', 14)}<span>Made with revision ${r.promptRevision}. The prompt has changed since.</span></p>` : ''}
        ${row('Reasoning', `<button type="button" class="hit bb-value" data-act="effort"><span class="bb-u">${esc(r.reasoning ? effortLabel(r.reasoning) : 'Default')}</span>${icon('down', 13, 2)}</button>`)}
        ${row('Outcome', `<button type="button" class="hit bb-value" data-act="status"><span class="bb-u">${esc(STATUS[r.status] || 'Works')}</span>${icon('down', 13, 2)}</button>`)}
        ${row('Where it ran', `<input class="bb-edit" name="interface" list="bb-viewer-interfaces" value="${esc(r.interface)}" placeholder="Add" autocomplete="off" spellcheck="false" aria-label="Where it ran">`)}
        ${row('Date', `<span class="bb-static tnum">${esc(fmtLongDate(r.runAt))}, ${esc(fmtTime(r.runAt))}</span>`)}
        <datalist id="bb-viewer-interfaces">${interfaceSuggestions().map(v => `<option value="${esc(v)}">`).join('')}</datalist>
      </section>
      <section class="st-section">
        <h2>Notes</h2>
        <textarea class="field bb-notes" name="notes" rows="4" placeholder="What stood out?">${esc(r.notes)}</textarea>
      </section>
      <section class="st-section">
        <div class="between"><h2>Files</h2>${ib('add', 'Add a file', 'add-file', 'sm', 16)}</div>
        <div class="bb-files">${
          files
            .map(
              a => `<div class="bb-file-row ${a.primary ? 'primary' : ''}" data-file="${a.id}">${icon(a.mime === 'text/html' ? 'codefile' : a.mime.startsWith('image') ? 'photo' : 'file', 16)}<span class="bb-file-text">${fileName(a.filename)}<small class="tnum">${kb(a.size)}${a.primary ? ' · shown' : ''}</small></span>${ib('more', 'File actions', 'file-menu', 'xs', 15, `data-value="${a.id}"`)}</div>`
            )
            .join('') || '<p class="hint small">No file yet. Drop the output here or add it.</p>'
        }</div>
      </section>
      <section class="st-section">
        <button type="button" class="btn subtle danger bb-delete" data-act="delete">${icon('trash', 16)}<span>Delete result</span></button>
      </section>`
    )
    rating = wireRating(side, v => patch(r.id, { score: v }))
    publicLine(r)
  }
  // One line of public context for the model, when the catalog knows it.
  async function publicLine(r) {
    const m = store.models.get(r.modelId)
    if (!m?.releaseKey) return
    let data = null
    try {
      data = await fetchRelease(m.releaseKey)
    } catch {}
    const slot = $('.bb-public', side)
    if (!data?.release || run()?.id !== r.id || !slot) return
    const rel = data.release
    const vs = rel.variants || []
    const v = vs.find(x => (x.effort || '') === (r.reasoning || '')) || vs.find(x => x.id === rel.summary?.bestVariant)
    const score = v ? v.intelligence : rel.summary?.intelligence
    const cost = v ? v.costPerTask : rel.summary?.costPerTask
    if (score == null && cost == null) return
    const parts = [score != null ? `AA ${fixed(score, 1)}${v?.effort ? ' at ' + effortLabel(v.effort) : ''}` : '', cost != null ? `${fmtCost(cost)} per task` : ''].filter(Boolean)
    set(slot, `${icon('world', 14)}<span class="clip tnum">${esc(parts.join(' · '))}</span>`)
    for (const [k, val] of Object.entries({ 'aria-description': 'Artificial Analysis: intelligence index and average cost per index task. Opens the model page.', 'data-tip': 'Artificial Analysis intelligence index and cost per task. Opens the model page.' }))
      slot.setAttribute(k, val)
    slot.hidden = false
    move(slot, [{ opacity: 0 }, { opacity: 1 }], 220, curves.ease)
  }
  function paint(animate = false) {
    paintHead()
    paintFrame(animate)
    paintSide()
  }
  function go(step) {
    if (order.length < 2) return
    index = (index + step + order.length) % order.length
    paint(true)
  }
  const fields = {
    durationS: v => parseDuration(v),
    costUsd: v => parseCost(v),
    tokensIn: v => parseTokens(v),
    tokensOut: v => parseTokens(v),
    attempts: v => (String(v).trim() === '' ? 1 : /^\d+$/.test(String(v).trim()) && Number(v) >= 1 ? Number(v) : NaN),
    interface: v => v.trim(),
  }
  const shown = {
    durationS: v => fmtDuration(v),
    costUsd: v => fmtCost(v),
    tokensIn: v => fmt(v),
    tokensOut: v => fmt(v),
    attempts: v => String(v),
  }
  function fieldError(input, message) {
    const box = input.closest('.bb-fact')
    const note = box && $('.bb-fact-error', box)
    input.setAttribute('aria-invalid', message ? 'true' : 'false')
    if (note) {
      note.textContent = message || ''
      note.hidden = !message
    }
    if (message && box) {
      box.classList.remove('bb-shake')
      void box.offsetWidth
      box.classList.add('bb-shake')
    }
  }
  side.addEventListener('change', e => {
    const input = e.target
    const r = run()
    if (input.name === 'notes') return
    const parse = fields[input.name]
    if (!parse || !r) return
    const value = parse(input.value)
    if (Number.isNaN(value)) {
      fieldError(input, ERRORS[input.name] || 'That value does not look right.')
      input.focus()
      return
    }
    fieldError(input, '')
    patch.flush(r.id, { [input.name]: value })
    if (value != null && shown[input.name]) input.value = shown[input.name](value)
    showValue(input)
  })
  // The tile's value shows what the field holds once you leave it.
  const showValue = input => {
    const view = input.previousElementSibling
    if (view?.matches('.bb-fact-value')) set(view, unitsHtml(input.value.trim()))
  }
  side.addEventListener('focusout', e => {
    if (e.target.matches?.('input.bb-edit')) showValue(e.target)
  })
  side.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input.bb-edit')) e.target.blur()
  })
  side.addEventListener('input', e => {
    if (e.target.name === 'notes') patch(run().id, { notes: e.target.value })
    else if (e.target.getAttribute('aria-invalid') === 'true') fieldError(e.target, '')
  })
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    const act = b.dataset.act
    const r = run()
    if (act === 'prev') go(-1)
    if (act === 'next') go(1)
    if (act === 'reload') paintFrame(true)
    if (act === 'device') {
      device = deviceOf(b.dataset.value)
      saveData('viewer.device', device[0])
      select(el, 'device', device[0])
      follow(morphFrame(fitBox, device, frame, 0))
    }
    if (act === 'panel') {
      panel = !panel
      saveData('viewer.panel', panel)
      b.setAttribute('aria-pressed', panel)
      $('.bb-viewer-body', el).classList.toggle('no-panel', !panel)
      requestAnimationFrame(fit)
    }
    if (act === 'star') {
      const updated = await saveRun(r.id, { starred: !r.starred })
      b.classList.toggle('starred', updated.starred)
      b.setAttribute('aria-pressed', updated.starred)
      const label = updated.starred ? 'Remove from favourites' : 'Mark as favourite'
      b.setAttribute('aria-label', label)
      b.dataset.tip = label
    }
    if (act === 'model') {
      leaving = true
      closeDialog()
      workspace('models', r.modelId)
    }
    if (act === 'prompt') {
      leaving = true
      closeDialog()
      workspace('prompts', r.promptId)
    }
    if (act === 'effort')
      menu(
        b,
        [['', 'Default'], ...EFFORTS.map(x => [x, EFFORT_LABELS[x]])].map(([v, label]) =>
          rowItem('', label, async () => {
            await saveRun(r.id, { reasoning: v })
            paintHead()
            paintSide()
          }, { active: (r.reasoning || '') === v })
        ),
        { align: 'right' }
      )
    if (act === 'status')
      menu(
        b,
        Object.entries(STATUS).map(([v, label]) =>
          rowItem('', label, async () => {
            await saveRun(r.id, { status: v })
            paintSide()
          }, { active: r.status === v })
        ),
        { align: 'right' }
      )
    if (act === 'add-file') pickFiles(r.id)
    if (act === 'file-menu') {
      const a = r.artifacts.find(x => x.id === b.dataset.value)
      menu(b, [
        rowItem('eye', 'Show this file', async () => {
          await api.post(`/api/artifacts/${a.id}/primary`)
          await refreshRun(r.id)
          paint()
        }, { disabled: a.primary }),
        rowItem('transfers', 'Download', () => {
          const link = document.createElement('a')
          link.href = artifactUrl(a) + '?download'
          link.download = a.filename
          link.click()
        }),
        ...(a.mime === 'text/html' && store.thumbs
          ? [rowItem('photo', 'Redraw thumbnail', async () => {
              await api.post(`/api/artifacts/${a.id}/thumb`)
              toast('Drawing a new thumbnail')
            })]
          : []),
        null,
        rowItem('trash', 'Remove file', async () => {
          await api.del(`/api/artifacts/${a.id}`)
          await refreshRun(r.id)
          paint()
        }, { danger: true }),
      ], { align: 'right' })
    }
    if (act === 'delete') {
      const id = r.id
      const undo = await removeRun(id)
      order = order.filter(x => x !== id)
      toast('Result deleted', 'Undo', async () => {
        await undo()
      }, 6000)
      if (!order.length) return closeDialog()
      index = Math.min(index, order.length - 1)
      paint(true)
    }
  })
  async function pickFiles(id) {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.multiple = true
    picker.onchange = async () => {
      for (const f of picker.files) await uploadArtifact(id, f, f.name)
      paint()
      toast(picker.files.length > 1 ? 'Files added' : 'File added')
    }
    picker.click()
  }
  el.addEventListener('dragover', e => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault()
  })
  el.addEventListener('drop', async e => {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    e.stopPropagation()
    const r = run()
    for (const f of e.dataTransfer.files) await uploadArtifact(r.id, f, f.name)
    paint()
    toast('File added')
  })
  modal.key = (e, key) => {
    if (editing(e)) return
    if (key === 'arrowleft') go(-1)
    else if (key === 'arrowright') go(1)
    else if (key === 'r') paintFrame(true)
    else if (key === 'd') $('[data-act=panel]', el).click()
    else if (key === 's') $('[data-act=star]', el)?.click()
    else if (/^[0-9]$/.test(key)) {
      rating?.set(key === '0' ? 10 : Number(key))
    }
  }
  const off = store.on('runs', d => {
    if (!el.isConnected) return
    if (d?.remote && d.id === run()?.id) paintSide()
  })
  paint()
  if (flight) flyIn(flight)

  /* ---------- Opening from a card, and back ---------- */

  function flyIn(card) {
    const wrap = modal.wrap
    const veil = $('.veil', wrap)
    modal.exit = () => leave(wrap, veil)
    const a = card.getBoundingClientRect()
    const b = frame.getBoundingClientRect()
    const src = $('img', card).currentSrc || $('img', card).src
    const scale = frameScale()
    move(veil, [{ opacity: 0 }, { opacity: 1 }], 300, curves.ease)
    move(el, [{ opacity: 0 }, { opacity: 1 }], 260, curves.ease, 40)
    const reveal = () => {
      if (opened) return
      opened = true
      readout()
      if (!size.hidden) move(size, [{ opacity: 0 }, { opacity: 1 }], 220, curves.ease)
    }
    if (!onScreen(a) || !b.width) return reveal()
    const { ghost, anim } = fly(src, a, b, { from: 10, to: RADII[device[0]] * scale })
    frame.style.visibility = 'hidden'
    const land = () => {
      frame.style.visibility = ''
      reveal()
      const fade = () => {
        const out = ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220 * motion.pace, easing: curves.ease, fill: 'both' })
        out.finished.then(() => ghost.remove(), () => ghost.remove())
      }
      // Hold the picture until the live page has drawn, but not for long.
      const live = $('iframe', frame)
      if (!live || live.classList.contains('ready')) return fade()
      const t = setTimeout(fade, 700)
      live.addEventListener('load', () => (clearTimeout(t), setTimeout(fade, 60)), { once: true })
    }
    anim.finished.then(land, () => (ghost.remove(), (frame.style.visibility = ''), reveal()))
    modal.exit = () => leave(wrap, veil)
  }
  function leave(wrap, veil) {
    if (motion.still || !wrap.isConnected) return wrap.remove()
    wrap.inert = true
    wrap.classList.add('departing')
    wrap.setAttribute('aria-hidden', 'true')
    const r = run()
    // Fly back to the card, unless the viewer closes to go somewhere else.
    const card = !leaving && r && $$(`#stage .bb-card[data-run="${r.id}"] .fl-art`).find(x => onScreen(x.getBoundingClientRect()))
    const src = thumbUrl(primary(r))
    const b = frame.getBoundingClientRect()
    if (card && src && b.width && device[0] !== 'phone' && device[0] !== 'tablet') {
      const { ghost, anim } = fly(src, b, card.getBoundingClientRect(), { from: RADII[device[0]] * frameScale(), to: 10, ms: 360 })
      const done = () => ghost.remove()
      anim.finished.then(() => ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120 * motion.pace, fill: 'both' }).finished.then(done, done), done)
    }
    const options = { duration: 190 * motion.pace, easing: curves.easeBoth, fill: 'both' }
    veil.animate([{ opacity: getComputedStyle(veil).opacity }, { opacity: 0 }], options)
    el.animate([{ opacity: 1 }, { opacity: 0 }], options).finished.then(() => wrap.remove(), () => wrap.remove())
  }
  return el
}
