// Compare: every model's output for one prompt, live and side by side.
// Grid shows them all, Split overlays two with a divider, Focus rates one at a time.
import { $, $$, esc, set, loadData, saveData, clamp } from '../core/util.js'
import { move, curves, motion } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, seg, select, tools, sep, contextBtn, menu, rowItem, toast, tip, describe, events, empty, drag, copyText } from '../core/ui.js'
import { register, workspace } from '../core/shell.js'
import { store, runsOf, promptList, primary, saveRun, thumbUrl } from '../core/store.js'
import { fmtScore, effortLabel } from '../core/format.js'
import { DEVICES, RADII, deviceOf, fitFrame, morphFrame, frameFor, revealFrames, revealSoon, openResult } from '../core/viewer.js'
import { ratingHtml, wireRating } from '../core/rating.js'
import { odometer } from '../core/charts.js'
import { startTimer } from '../core/timer.js'
import { addResult } from '../core/addResult.js'

const LAYOUTS = [
  ['grid', 'Grid', 'grid'],
  ['split', 'Split', 'compare'],
  ['focus', 'Focus', 'focus'],
]
const SIZES = DEVICES.filter(d => d[0] !== 'fill')
const GAP = 14

/* Columns and tile width so that every tile fits the stage when it can;
   below a sensible size the grid scrolls instead. */
function gridFit(n, ratio, W, H) {
  let best = { cols: 1, w: 0 }
  for (let c = 1; c <= n; c++) {
    const rows = Math.ceil(n / c)
    const byWidth = (W - GAP * (c - 1)) / c
    const byHeight = ((H - GAP * (rows - 1)) / rows) * ratio
    const w = Math.min(byWidth, byHeight)
    if (w > best.w + 0.5) best = { cols: c, w }
  }
  const min = ratio >= 1 ? 250 : 160
  if (best.w < min) {
    const cols = clamp(Math.floor((W + GAP) / (min + GAP)), 1, n)
    best = { cols, w: Math.min((W - GAP * (cols - 1)) / cols, H * ratio) }
  }
  return { cols: best.cols, w: Math.floor(best.w) }
}
/* The largest box of a ratio inside another. */
function fitInside(box, ratio) {
  let w = box.width
  let h = w / ratio
  if (h > box.height) {
    h = box.height
    w = h * ratio
  }
  return { w: Math.floor(w), h: Math.floor(h) }
}
const scaleOf = frame => {
  const t = getComputedStyle(frame).transform
  return t && t !== 'none' ? new DOMMatrixReadOnly(t).a : 1
}

register({
  id: 'compare',
  name: 'Compare',
  icon: 'compare',
  cl: 'compare',
  tags: 'side by side split versus diff rate',
  init(host) {
    let promptId = loadData('compare.prompt', null)
    let layout = loadData('compare.layout', 'grid')
    let device = deviceOf(loadData('compare.device', 'desktop'))
    if (device[0] === 'fill') device = SIZES[0]
    let hidden = new Set()
    let pair = [null, null]
    let focusIndex = 0
    let split = 0.5
    let rating = null
    let advance = 0
    let undo = null
    let undoLife = 0
    host.innerHTML =
      tools(
        seg(LAYOUTS, layout, 'layout') +
          sep +
          `<div class="cp-devices">${seg(SIZES.map(([k, l]) => [k, l]), device[0], 'device')}</div>` +
          `<button type="button" class="hit cp-device-btn" data-act="device-menu" aria-haspopup="true" ${describe('Device size')}>${icon('fit', 16)}<span>${esc(device[1])}</span>${icon('down', 13, 2)}</button>` +
          sep +
          ib('filter', 'Choose results', 'pick', '', 18) +
          ib('reset', 'Reload all', 'reload', '', 18, '', 'R'),
        btn('upload', 'Add result', 'add', 'solid')
      ) + `<div class="cp-stage grow"></div>`
    const stage = $('.cp-stage', host)
    revealFrames(stage)
    const sizers = new ResizeObserver(entries => {
      for (const e of entries) {
        const screen = e.target
        const frame = $('.bb-frame', screen)
        if (frame) fitFrame(screen, device, frame, 0)
      }
      splitReadout()
    })
    const stageSize = new ResizeObserver(() => fitLayout())
    stageSize.observe(stage)

    const runs = () =>
      runsOf({ promptId })
        .filter(r => !hidden.has(r.id))
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.runAt.localeCompare(b.runAt))
    // Focus keeps the order it started with, so rating never reshuffles the strip.
    let focusOrder = null
    const focusList = () => {
      const live = runs()
      if (!focusOrder || focusOrder.length !== live.length || live.some(r => !focusOrder.includes(r.id))) focusOrder = live.map(r => r.id)
      return focusOrder.map(id => live.find(r => r.id === id))
    }
    const shown = () => (layout === 'focus' ? focusList() : runs())
    const label = r => {
      const m = store.models.get(r.modelId)
      return (m?.name || 'Unknown') + (r.reasoning ? ' · ' + effortLabel(r.reasoning) : '')
    }
    const scorePill = r => `<span class="cp-score tnum ${r.score == null ? 'unrated' : ''}">${r.score == null ? 'Not rated' : fmtScore(r.score)}</span>`
    const screenFor = r => {
      const a = primary(r)
      return a
        ? `<div class="bb-frame ${a.mime === 'text/html' ? 'loading' : ''}" data-device="${device[0]}">${frameFor(a, { title: label(r) })}</div>`
        : `<div class="bb-noframe center stack">${icon('alert', 20)}<span>No output file</span></div>`
    }
    // The best score, when there is a real winner among two or more ratings.
    const bestScore = list => {
      const scored = list.filter(r => r.score != null).map(r => r.score)
      if (scored.length < 2) return null
      const top = Math.max(...scored)
      return scored.every(s => s === top) ? null : top
    }

    function pickPrompt() {
      if (store.prompts.has(promptId) && runsOf({ promptId }).length) return
      const best = promptList()
        .map(p => [p, runsOf({ promptId: p.id }).length])
        .sort((a, b) => b[1] - a[1])[0]
      promptId = best && best[1] ? best[0].id : null
    }

    function paintContext() {
      const slot = $('.bar-context', host)
      if (!slot) return
      const p = store.prompts.get(promptId)
      if (!p) return set(slot, '')
      set(slot, contextBtn(p.title, 'notes'))
      $('.context-btn', slot).onclick = e =>
        menu(e.currentTarget, [
          'Prompts with results',
          ...promptList()
            .filter(x => runsOf({ promptId: x.id }).length)
            .map(x => rowItem('notes', x.title, () => setPrompt(x.id), { active: x.id === promptId, key: String(runsOf({ promptId: x.id }).length) })),
        ])
    }
    function setPrompt(id) {
      promptId = id
      saveData('compare.prompt', id)
      hidden = new Set()
      pair = [null, null]
      focusIndex = 0
      focusOrder = null
      paint(true)
    }

    /* ---------- Grid ---------- */

    function tile(r, i, best) {
      const a = primary(r)
      return `<div class="cp-tile" data-run="${r.id}" style="--i:${i}">
        <div class="cp-screen">${screenFor(r)}</div>
        ${best != null && r.score === best ? '<span class="bb-pill glass cp-best">Best</span>' : ''}
        <span class="cp-tag"><span class="clip">${esc(label(r))}</span></span>
        ${scorePill(r)}
        <span class="cp-tools">
          <button type="button" class="cp-btn" data-act="focus-on" data-value="${r.id}" ${tip('Focus')}>${icon('focus', 17)}</button>
          <button type="button" class="cp-btn" data-act="details" data-value="${r.id}" ${tip('Details')}>${icon('panel', 17)}</button>
          ${a ? `<a class="cp-btn" href="/a/${a.id}" target="_blank" rel="noopener" ${tip('Open in a new tab')}>${icon('expand', 17)}</a>` : ''}
        </span>
      </div>`
    }
    // With one output there is room to say what comes next.
    function ghostTile() {
      return `<div class="cp-tile cp-ghost bb-ghost live">
        ${icon('add', 22)}
        <b>Add another model's output</b>
        <span class="cp-ghost-sub">Copy the prompt, run it in another model, then drop the output here.</span>
        ${btn('copy', 'Copy prompt', 'copy-prompt', 'line sm')}
      </div>`
    }
    function paintGrid(list) {
      const best = bestScore(list)
      set(stage, `<div class="cp-grid" data-device="${device[0]}">${list.map((r, i) => tile(r, i, best)).join('')}${list.length === 1 ? ghostTile() : ''}</div>`)
      fitLayout()
      for (const s of $$('.cp-screen', stage)) sizers.observe(s)
    }
    // Size the grid, the split screen or the focused tile to the device.
    function fitLayout() {
      const box = stage.getBoundingClientRect()
      const cs = getComputedStyle(stage)
      const W = box.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
      const H = box.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0)
      if (W <= 0 || H <= 0) return
      const ratio = device[2] / device[3]
      // Corners follow the device: a phone's screen is rounder than a desktop's.
      const corner = w => Math.round(Math.max(14, (RADII[device[0]] * w) / device[2])) + 'px'
      const grid = $('.cp-grid', stage)
      if (grid) {
        const { cols, w } = gridFit(grid.children.length, ratio, W, H)
        grid.style.setProperty('--cols', cols)
        grid.style.setProperty('--tile', w + 'px')
        grid.style.setProperty('--ratio', `${device[2]}/${device[3]}`)
        grid.style.setProperty('--tile-r', corner(w))
        grid.dataset.device = device[0]
      }
      const area = $('.cp-split-area', stage)
      if (area) {
        const { w, h } = fitInside(area.getBoundingClientRect(), ratio)
        Object.assign($('.cp-split-screen', stage).style, { width: w + 'px', height: h + 'px', borderRadius: corner(w) })
      }
      const main = $('.cp-focus-main', stage)
      if (main) {
        const { w, h } = fitInside(main.getBoundingClientRect(), ratio)
        Object.assign($('.cp-big', stage).style, { width: w + 'px', height: h + 'px', borderRadius: corner(w) })
      }
    }
    // Tiles glide and resize to their new places; frames morph inside them.
    function morphTiles(before) {
      if (motion.still) return
      before.forEach(([t, a], i) => {
        const b = t.getBoundingClientRect()
        if (!a.width || !b.width) return
        move(
          t,
          [
            { translate: `${a.left - b.left}px ${a.top - b.top}px`, width: a.width + 'px', height: a.height + 'px' },
            { translate: '0 0', width: b.width + 'px', height: b.height + 'px' },
          ],
          520,
          curves.easeBoth,
          Math.min(i, 8) * 24,
          'layout'
        )
      })
    }

    /* ---------- Split ---------- */

    function paintSplit(list) {
      if (list.length < 2) return paintGrid(list)
      const [a, b] = pair.map(id => list.find(r => r.id === id))
      const A = a || list[0]
      const B = b && b !== A ? b : list.find(r => r !== A)
      pair = [A.id, B.id]
      const chooser = (r, side) =>
        `<button type="button" class="cp-side hit" data-act="side" data-value="${side}">${side === 0 ? 'A' : 'B'}<span class="clip">${esc(label(r))}</span>${scorePill(r)}${icon('down', 13, 2)}</button>`
      set(
        stage,
        `<div class="cp-split">
          <div class="cp-split-bar flex">${chooser(A, 0)}${ib('split', 'Swap sides', 'swap', 'sm', 16)}${chooser(B, 1)}</div>
          <div class="cp-split-area">
            <div class="cp-split-screen" style="--split:${split}">
              <div class="cp-layer cp-a"><div class="cp-screen">${primary(A) ? screenFor(A) : ''}</div></div>
              <div class="cp-layer cp-b"><div class="cp-screen">${primary(B) ? screenFor(B) : ''}</div></div>
              <div class="ph-slider cp-divider" role="slider" tabindex="0" aria-label="Divider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(split * 100)}"><span>${icon('left', 14, 2.2)}${icon('right', 14, 2.2)}</span></div>
              <span class="cp-tag cp-tag-a"><span class="clip">${esc(label(A))}</span></span>
              <span class="cp-tag cp-tag-b"><span class="clip">${esc(label(B))}</span></span>
            </div>
          </div>
          <div class="bb-readout cp-split-readout" aria-hidden="true"></div>
        </div>`
      )
      fitLayout()
      for (const s of $$('.cp-screen', stage)) sizers.observe(s)
      const screen = $('.cp-split-screen', stage)
      const divider = $('.cp-divider', stage)
      const setSplit = v => {
        split = clamp(v, 0.02, 0.98)
        screen.style.setProperty('--split', split)
        divider.setAttribute('aria-valuenow', Math.round(split * 100))
        splitReadout()
      }
      divider.addEventListener('pointerdown', e => {
        const r = screen.getBoundingClientRect()
        screen.classList.add('dragging')
        drag(e, {
          slop: 0,
          cursor: 'ew-resize',
          move: p => setSplit((p.x - r.left) / r.width),
          end: () => screen.classList.remove('dragging'),
          cancel: () => screen.classList.remove('dragging'),
          tap: () => screen.classList.remove('dragging'),
        })
      })
      divider.addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft') setSplit(split - 0.03)
        else if (e.key === 'ArrowRight') setSplit(split + 0.03)
        else return
        e.preventDefault()
      })
      splitReadout()
    }
    // "1440 × 900 · 64 % · 50 / 50" under the split.
    function splitReadout() {
      const out = $('.cp-split-readout', stage)
      const frame = $('.cp-split-screen .bb-frame', stage)
      if (!out || !frame) return
      const a = Math.round(split * 100)
      out.innerHTML = `<b>${device[2]}</b> × <b>${device[3]}</b><i>·</i><b>${Math.round(scaleOf(frame) * 100)}</b> %<i>·</i>A <b>${a}</b> / <b>${100 - a}</b> B`
    }

    /* ---------- Focus ---------- */

    const ratedCount = list => list.filter(r => r.score != null).length
    function paintFocus(list) {
      focusIndex = clamp(focusIndex, 0, list.length - 1)
      const r = list[focusIndex]
      set(
        stage,
        `<div class="cp-focus">
          <div class="cp-focus-main"><div class="cp-tile cp-big" data-run="${r.id}"><div class="cp-screen">${screenFor(r)}</div><span class="cp-tag"><span class="clip">${esc(label(r))}</span></span></div></div>
          <div class="cp-strip scroll slim">${list
            .map(
              (x, i) => `<button type="button" class="cp-thumb ${i === focusIndex ? 'on' : ''}" data-act="pick-focus" data-value="${i}" ${tip(label(x))}>${thumbUrl(primary(x)) ? `<img src="${thumbUrl(primary(x))}" alt="" loading="lazy">` : `<span class="cp-thumb-name">${esc(store.models.get(x.modelId)?.name || '')}</span>`}<em class="tnum ${x.score == null ? 'unrated' : ''}">${x.score == null ? '—' : fmtScore(x.score)}</em></button>`
            )
            .join('')}</div>
          <div class="cp-dock flex">
            ${ib('left', 'Previous', 'focus-prev', '', 18, '', '←')}
            <span class="sep"></span>
            <span class="cp-tally"><span class="cp-rated" aria-live="polite"><span class="cp-rated-n tnum">${ratedCount(list)}</span> <span>of ${list.length} rated</span></span><button type="button" class="btn subtle sm cp-undo" data-act="focus-undo" ${undo ? '' : 'hidden'}>${icon('undo', 15)}<span>Undo</span></button></span>
            <span class="sep"></span>
            ${ratingHtml(r.score, { label: 'Score for ' + label(r), compact: true })}
            <span class="sep"></span>
            ${ib('star', r.starred ? 'Remove from favourites' : 'Favourite', 'focus-star', r.starred ? 'starred' : '', 18, `aria-pressed="${r.starred}"`)}
            ${ib('panel', 'Details', 'details', '', 18, `data-value="${r.id}"`, 'D')}
            <span class="sep"></span>
            ${ib('right', 'Next', 'focus-next', '', 18, '', '→')}
          </div>
        </div>`
      )
      fitLayout()
      for (const s of $$('.cp-screen', stage)) sizers.observe(s)
      const counter = $('.cp-rated-n', stage)
      counter._value = ratedCount(list)
      rating = wireRating($('.cp-dock', stage), v => scored(r, v))
      // The undo for the score just given arrives with a small grow.
      const undoButton = $('.cp-undo', stage)
      if (undo?.fresh && undoButton && !undoButton.hidden) {
        undo.fresh = false
        move(undoButton, [{ opacity: 0, transform: 'scale(0.92)' }, { opacity: 1, transform: 'none' }], 220, curves.easeSnap)
      }
      $('.cp-thumb.on', stage)?.scrollIntoView({ block: 'nearest', inline: 'center' })
    }
    // Score, then move on to the next one that still needs a score.
    async function scored(r, v) {
      clearTimeout(advance)
      const before = undo?.id === r.id ? undo.before : r.score
      const list = focusList()
      const em = $(`.cp-thumb[data-value="${list.findIndex(x => x.id === r.id)}"] em`, stage)
      try {
        await saveRun(r.id, { score: v })
      } catch (err) {
        return toast(err.message)
      }
      if (em) {
        em.textContent = v == null ? '—' : fmtScore(v)
        em.classList.toggle('unrated', v == null)
      }
      const fresh = focusList()
      const counter = $('.cp-rated-n', stage)
      if (counter) odometer(counter, ratedCount(fresh), 420)
      if (v == null || layout !== 'focus') return
      clearTimeout(undoLife)
      undo = { id: r.id, before, fresh: true }
      undoLife = setTimeout(() => {
        undo = null
        const b = $('.cp-undo', stage)
        if (b) b.hidden = true
      }, 8000)
      advance = setTimeout(() => {
        const now = focusList()
        if (layout !== 'focus' || now[focusIndex]?.id !== r.id) return
        const n = now.length
        if (n < 2) return
        const from = focusIndex
        let next = -1
        for (let k = 1; k < n && next < 0; k++) if (now[(from + k) % n].score == null) next = (from + k) % n
        if (next < 0) next = (from + 1) % n
        goTo(next, 1)
      }, 500)
    }
    function goTo(i, d) {
      focusIndex = i
      paint()
      move($('.cp-focus-main', stage), [{ opacity: 0.3, transform: `translateX(${d * 14}px)` }, { opacity: 1, transform: 'none' }], 260, curves.ease)
    }

    /* ---------- Paint ---------- */

    function paint(animate = false) {
      pickPrompt()
      paintContext()
      for (const s of $$('.cp-screen', stage)) sizers.unobserve(s)
      const all = runsOf({ promptId })
      const list = runs()
      select(host, 'layout', layout)
      if (!all.length) {
        set(
          stage,
          `<div class="cp-empty">${empty('Nothing to compare yet', 'Run one prompt in two or more models, then compare the outputs here side by side.', btn('notes', 'Open prompts', 'go-prompts', 'line sm'), 'compare')}</div>`
        )
        return
      }
      if (!list.length) {
        set(stage, `<div class="cp-empty">${empty('All results are hidden', 'Choose which results to show.', btn('eye', 'Show all', 'show-all', 'line sm'), 'filter')}</div>`)
        return
      }
      if (layout === 'split') paintSplit(list)
      else if (layout === 'focus') paintFocus(focusList())
      else paintGrid(list)
      revealSoon(stage)
      if (animate && !motion.still)
        $$('.cp-tile, .cp-split, .cp-focus-main', stage).forEach((t, i) =>
          move(t, [{ opacity: 0, transform: 'translateY(10px) scale(.985)' }, { opacity: 1, transform: 'none' }], 320, curves.ease, Math.min(i, 8) * 30, 'enter')
        )
    }
    // A new score changes the pills, not the live pages.
    function paintScores() {
      const list = runs()
      const best = bestScore(list)
      for (const t of $$('.cp-grid .cp-tile[data-run]', stage)) {
        const r = store.runs.get(+t.dataset.run)
        if (!r) continue
        $('.cp-score', t).outerHTML = scorePill(r)
        const pill = $('.cp-best', t)
        const isBest = best != null && r.score === best
        if (isBest && !pill) $('.cp-screen', t).insertAdjacentHTML('afterend', '<span class="bb-pill glass cp-best">Best</span>')
        if (!isBest) pill?.remove()
      }
    }

    function setDevice(v) {
      device = deviceOf(v)
      saveData('compare.device', device[0])
      select(host, 'device', device[0])
      const name = $('.cp-device-btn span', host)
      if (name) name.textContent = device[1]
      // Measure the new layout first, then morph frames and boxes into it.
      const before = $$('.cp-tile, .cp-split-screen', stage).map(t => [t, t.getBoundingClientRect()])
      fitLayout()
      $$('.cp-screen', stage).forEach(s => {
        const f = $('.bb-frame', s)
        if (!f) return
        f.dataset.device = device[0]
        const tile = s.closest('.cp-tile')
        const i = tile ? before.findIndex(([t]) => t === tile) : 0
        morphFrame(s, device, f, 0, Math.min(Math.max(i, 0), 8) * 24)
      })
      morphTiles(before)
      splitReadout()
    }

    function choose(anchor, side) {
      const list = runs()
      menu(anchor, list.map(r => rowItem('cube', label(r), () => {
        if (pair[1 - side] === r.id) pair[1 - side] = pair[side]
        pair[side] = r.id
        paint()
      }, { active: pair[side] === r.id, key: r.score == null ? '' : fmtScore(r.score) })))
    }

    events(host, {
      layout: (b, v) => {
        if (v === 'focus' && layout !== 'focus') focusOrder = null
        layout = v
        saveData('compare.layout', v)
        paint(true)
      },
      device: (b, v) => setDevice(v),
      'device-menu': b => menu(b, SIZES.map(([k, l, w, h]) => rowItem('', l, () => setDevice(k), { active: k === device[0], key: `${w} × ${h}` })), { align: 'right' }),
      pick: b => {
        const all = runsOf({ promptId })
        menu(b, [
          'Results shown',
          ...all.map(r => rowItem(hidden.has(r.id) ? 'circle' : 'check', label(r), () => {
            if (hidden.has(r.id)) hidden.delete(r.id)
            else hidden.add(r.id)
            paint()
          }, { key: r.score == null ? '' : fmtScore(r.score) })),
          null,
          rowItem('eye', 'Show all', () => {
            hidden = new Set()
            paint()
          }),
        ], { align: 'right' })
      },
      'show-all': () => {
        hidden = new Set()
        paint()
      },
      reload: () => {
        for (const f of $$('iframe', stage)) f.src = f.src
      },
      add: () => addResult({ promptId: promptId ?? undefined }),
      'go-prompts': () => workspace('prompts'),
      'copy-prompt': async b => {
        const p = store.prompts.get(promptId)
        if (!p) return
        const ok = await copyText(p.body, '', b)
        if (!ok) return
        startTimer(p.id)
        const text = $('span', b)
        if (text) {
          text.textContent = 'Copied'
          setTimeout(() => text.isConnected && (text.textContent = 'Copy prompt'), 1400)
        }
        const sub = $('.cp-ghost-sub', stage)
        if (sub) sub.textContent = 'Copied. Run it in another model, then drop the output here.'
      },
      'focus-on': (b, v) => {
        layout = 'focus'
        saveData('compare.layout', layout)
        focusOrder = null
        focusIndex = Math.max(0, focusList().findIndex(r => r.id === +v))
        paint(true)
      },
      details: (b, v) => openResult(+v, shown().map(r => r.id)),
      'pick-focus': (b, v) => {
        clearTimeout(advance)
        focusIndex = +v
        paint()
      },
      'focus-prev': () => step(-1),
      'focus-next': () => step(1),
      'focus-undo': async () => {
        if (!undo) return
        clearTimeout(advance)
        clearTimeout(undoLife)
        const { id, before } = undo
        undo = null
        try {
          await saveRun(id, { score: before })
        } catch (err) {
          return toast(err.message)
        }
        const i = focusList().findIndex(r => r.id === id)
        if (i >= 0) goTo(i, -1)
      },
      'focus-star': async b => {
        const r = focusList()[focusIndex]
        const u = await saveRun(r.id, { starred: !r.starred })
        b.classList.toggle('starred', u.starred)
        b.setAttribute('aria-pressed', u.starred)
      },
      side: (b, v) => choose(b, +v),
      swap: () => {
        pair = [pair[1], pair[0]]
        paint()
      },
    })
    function step(d) {
      const n = focusList().length
      if (n < 2) return
      clearTimeout(advance)
      goTo((focusIndex + d + n) % n, d)
    }
    stage.addEventListener('dblclick', e => {
      const t = e.target.closest('.cp-tile[data-run]')
      if (t && layout === 'grid') {
        layout = 'focus'
        saveData('compare.layout', layout)
        focusOrder = null
        focusIndex = Math.max(0, focusList().findIndex(r => r.id === +t.dataset.run))
        paint(true)
      }
    })

    store.on('runs', d => {
      if (!host.isConnected || host.hidden) return
      const change = d && !d.created && !d.removed
      // A score change in focus mode only needs the strip, not new frames.
      if (change && layout === 'focus') return
      if (change && layout === 'grid' && $('.cp-grid', stage) && runsOf({ promptId }).length === $$('.cp-grid .cp-tile[data-run]', stage).length + hidden.size) return paintScores()
      paint()
    })
    store.on('prompts', () => paintContext())

    return {
      enter() {
        paint(true)
      },
      leave() {
        clearTimeout(advance)
        clearTimeout(undoLife)
        undo = null
        // Stop sounds and animations from outputs that are no longer on screen.
        set(stage, '')
      },
      open(arg) {
        const id = Number(arg)
        if (store.prompts.has(id)) setPrompt(id)
      },
      route: () => promptId,
      resize() {
        fitLayout()
        for (const s of $$('.cp-screen', stage)) {
          const f = $('.bb-frame', s)
          if (f) fitFrame(s, device, f, 0)
        }
      },
      keys: [
        ['Grid, split or focus', 'G  S  F'],
        ['Previous or next in focus', '← →'],
        ['Score in focus', '1 – 9, 0 for 10'],
      ],
      commands: () => [
        ...LAYOUTS.map(([v, l, ic]) => ({ label: l + ' layout', icon: ic, run: () => $(`[data-act=layout][data-value=${v}]`, host).click() })),
        ...SIZES.map(([k, l]) => ({ label: `Compare at ${l} size`, icon: 'fit', run: () => setDevice(k) })),
        { label: 'Reload all outputs', icon: 'reset', key: 'R', run: () => $('[data-act=reload]', host).click() },
      ],
      key(e, key) {
        if (key === 'g' || key === 's' || key === 'f') {
          e.preventDefault()
          $(`[data-act=layout][data-value=${{ g: 'grid', s: 'split', f: 'focus' }[key]}]`, host)?.click()
        } else if (key === 'r') $('[data-act=reload]', host).click()
        else if (layout === 'focus' && key === 'arrowleft') step(-1)
        else if (layout === 'focus' && key === 'arrowright') step(1)
        else if (layout === 'focus' && /^[0-9]$/.test(key)) rating?.set(key === '0' ? 10 : Number(key))
        else if (layout === 'focus' && key === 'd') $('.cp-dock [data-act=details]', stage)?.click()
      },
    }
  },
})
