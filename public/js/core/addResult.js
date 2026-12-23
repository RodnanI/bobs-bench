// "Add result": the output file, which prompt and model produced it, how
// it was run and what it scored. Everything except prompt and model is optional.
// Enter in a single-line field, or Ctrl/⌘ Enter anywhere, saves the result.
// "Save and add another" is not a submit button, so Enter never picks it.
import { $, $$, esc, set, loadData, saveData, modKey, clamp, smooth } from './util.js'
import { move, curves, motion, timed } from './motion.js'
import { icon } from './icons.js'
import { dialog, toast, seg, ib, describe, confirmButton } from './ui.js'
import { store, saveRun, uploadArtifact, promptList, modelList, runList, searchCatalog, loadCatalog } from './store.js'
import { promptMenu, modelMenu, matchModels, trackRelease } from './pickers.js'
import { ratingHtml, wireRating } from './rating.js'
import { odometer } from './charts.js'
import { EFFORTS, EFFORT_LABELS, fmtDuration, parseDuration, parseCost, parseTokens, fmt, fixed } from './format.js'
import { elapsed, timerState, lapTimer, resumeTimer, stopTimer } from './timer.js'

const INTERFACES = ['API', 'ChatGPT', 'Claude.ai', 'Gemini', 'AI Studio', 'Arena', 'OpenRouter', 'Cursor', 'Claude Code', 'Codex', 'Copilot', 'T3 Chat', 'Kiro']
let openViewer = () => {}
export const setViewer = fn => (openViewer = fn)

export function interfaceSuggestions() {
  const used = runList().map(r => r.interface).filter(Boolean)
  return [...new Set([...(store.settings.interfaces || []), ...used, ...INTERFACES])].slice(0, 24)
}

const kb = n => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
// The lap flight: quick out of the pill, a hair past the field, then home.
const lapCurve = t => 1 + 1.6 * (t - 1) ** 3 + 0.6 * (t - 1) ** 2
const isHtml = text => /^\s*(<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]|<svg[\s>])/i.test(text)
const titleOf = text => text?.match(/<title[^>]*>([^<]{1,120})<\/title>/i)?.[1]?.trim() || ''

function describeFile(file, text) {
  const title = titleOf(text)
  const lines = text ? text.split('\n').length : null
  const kind = /svg/i.test(file?.type || '') || /^\s*<svg/i.test(text || '') ? 'SVG' : /html/i.test(file?.type || '') || isHtml(text || '') ? 'HTML' : (file?.type || 'File').split('/').pop().toUpperCase()
  return [kind, file ? kb(file.size) : text ? kb(new Blob([text]).size) : '', lines ? (lines === 1 ? '1 line' : fmt(lines) + ' lines') : '', title ? `“${title}”` : '']
    .filter(Boolean)
    .join(' · ')
}

/* The reasoning levels a catalog model was measured at, in their usual order,
   each with its Artificial Analysis Intelligence Index. */
function levelsOf(release) {
  if (!release?.variants?.length) return null
  const by = new Map()
  for (const v of release.variants) {
    if (!EFFORTS.includes(v.effort)) continue
    const had = by.get(v.effort)
    if (!had || (v.intelligence ?? -1) > (had.intelligence ?? -1)) by.set(v.effort, { effort: v.effort, intelligence: v.intelligence ?? null, old: !!v.deprecated })
  }
  const all = EFFORTS.filter(e => by.has(e)).map(e => by.get(e))
  const current = all.filter(l => !l.old)
  const list = current.length ? current : all
  return list.length ? list : null
}

const releases = new Map()
async function releaseFor(model) {
  const key = model?.releaseKey
  if (!key) return null
  if (releases.has(key)) return releases.get(key)
  const known = store.catalog?.releases?.find(r => r.key === key)
  if (known) return known
  try {
    const res = await searchCatalog(model.name, 8)
    const r = res.results.find(x => x.key === key) || null
    if (r) releases.set(key, r)
    return r
  } catch {
    return null
  }
}
/* Catalog names to match a file against; empty until a catalog exists. */
async function catalogList() {
  if (store.catalog?.releases?.length) return store.catalog.releases
  if (!store.sync?.lastSuccessAt && !(store.sync?.counts?.releases > 0)) return []
  try {
    return (await loadCatalog()).releases || []
  } catch {
    return []
  }
}

export function addResult(options = {}) {
  const last = loadData('last.result', {})
  const prompts = promptList()
  const timer = timerState()
  const state = {
    promptId: options.promptId ?? (store.prompts.has(timer?.promptId) ? timer.promptId : null) ?? last.promptId ?? prompts[0]?.id ?? null,
    modelId: null,
    release: null, // a catalog model the file points at; tracked when the result is saved
    how: '', // why a model is preselected: 'file' (its name) or 'timer' (copied for it)
    matches: [],
    levels: null,
    reasoning: options.reasoning ?? null,
    touched: options.reasoning != null,
    file: options.file || null,
    text: null,
    pasted: options.html || null,
    extras: options.extras || [],
    score: null,
    status: 'ok',
    captured: null, // seconds on the stopwatch when the output came back
    lapped: false,
    another: false,
    done: null,
  }
  if (!store.prompts.has(state.promptId)) state.promptId = prompts[0]?.id ?? null
  if (store.models.has(options.modelId)) state.modelId = options.modelId
  else if (timer?.promptId === state.promptId && store.models.has(timer?.modelId)) {
    state.modelId = timer.modelId
    state.how = 'timer'
  }
  // The output is back: freeze the stopwatch while the form is filled in.
  // Whole seconds, as the pill shows them (clock floors), so the field never
  // says 3s where the pill said 00:02.
  if (options.durationS == null && timer && timer.promptId === state.promptId) {
    lapTimer()
    state.lapped = true
    state.captured = Math.floor(elapsed(state.promptId))
  }
  const initialTime = options.durationS ?? state.captured
  const interfaces = interfaceSuggestions()
  const offs = []

  const el = dialog({
    title: 'Add result',
    cl: 'bb-add',
    width: 600,
    body: `<div class="fields">
      <div class="bb-file-slot"></div>
      <div class="bb-row"><span class="bb-label" id="bb-add-prompt">Prompt</span><div class="bb-control"><button type="button" class="bb-select hit" data-pick="prompt" aria-labelledby="bb-add-prompt"></button></div></div>
      <div class="bb-row"><span class="bb-label" id="bb-add-model">Model</span><div class="bb-control"><button type="button" class="bb-select hit" data-pick="model" aria-labelledby="bb-add-model"></button></div></div>
      <div class="bb-row"><span class="bb-label">Reasoning</span><div class="bb-control bb-effort-row"><div class="bb-effort"></div><span class="bb-effort-note" data-tip="Artificial Analysis Intelligence Index at this reasoning level" hidden></span></div></div>
      <div class="tk-pair">
        <div class="label bb-time"><label for="bb-add-duration">Time taken</label><input id="bb-add-duration" class="field num tnum" name="duration" placeholder="e.g. 4m 12s" autocomplete="off" value="${initialTime != null ? esc(fmtDuration(initialTime)) : ''}" ${state.captured != null ? 'data-auto="1"' : ''}><span class="bb-time-note"></span></div>
        <label>Cost<input class="field num tnum" name="cost" placeholder="Optional, e.g. 0.42" inputmode="decimal" autocomplete="off"></label>
      </div>
      <div class="bb-row bb-score-row"><span class="bb-label">Score</span><div class="bb-control">${ratingHtml(null)}</div></div>
      <label>Notes<textarea class="field" name="notes" rows="2" placeholder="What stood out? Bugs, polish, missing features…"></textarea></label>
      <details class="bb-more">
        <summary>${icon('right', 13, 2)}More details</summary>
        <div class="fields">
          <div class="tk-pair">
            <label>Where it ran<input class="field" name="interface" list="bb-interfaces" placeholder="API, ChatGPT, Cursor…" value="${esc(last.interface || '')}" autocomplete="off"></label>
            <label>When<input class="field" name="runAt" type="datetime-local"></label>
          </div>
          <div class="tk-pair tk-trio">
            <label>Input tokens<input class="field num tnum" name="tokensIn" placeholder="e.g. 1.2k" autocomplete="off"></label>
            <label>Output tokens<input class="field num tnum" name="tokensOut" placeholder="e.g. 48k" autocomplete="off"></label>
            <label>Attempts<input class="field num tnum" name="attempts" type="number" min="1" max="1000" value="1"></label>
          </div>
          <div class="bb-row"><span class="bb-label">Outcome</span>${seg([['ok', 'Works'], ['partial', 'Partly works'], ['failed', 'Failed']], 'ok', 'status')}</div>
        </div>
      </details>
      <datalist id="bb-interfaces">${interfaces.map(v => `<option value="${esc(v)}">`).join('')}</datalist>
      <div role="alert" class="error"></div>
    </div>`,
    actions: `<button type="button" class="btn subtle" data-act="another">${icon('add', 16)}<span>Save and add another</span></button><span class="grow"></span><button type="button" class="btn subtle" data-dismiss>Cancel</button><button class="btn solid" type="submit" ${describe('Save result', modKey + ' Enter')}>Save result</button>`,
    submit: async () => {
      const another = state.another
      state.another = false
      const button = $('[data-act=another]', el)
      button.disabled = true
      try {
        return await save(another)
      } finally {
        if (button.isConnected) button.disabled = false
      }
    },
    close: () => {
      offs.forEach(off => off())
      // Cancel lets the stopwatch run on; Save has already stopped it.
      if (!state.done && state.lapped) resumeTimer()
      if (state.done) setTimeout(() => store.emit('arrived', { runId: state.done.id, promptId: state.done.promptId }), 0)
    },
  })
  const rating = wireRating(el, v => (state.score = v))
  const duration = $('[name=duration]', el)

  /* ---------- File ---------- */

  function paintFile() {
    const slot = $('.bb-file-slot', el)
    if (state.file || state.pasted) {
      const name = state.file?.name || 'Pasted output.html'
      set(
        slot,
        `<div class="bb-file">${icon(/svg/i.test(name) ? 'vector' : 'codefile', 22, 1.6)}<div class="grow stack"><b class="clip">${esc(name)}</b><span class="clip">${esc(describeFile(state.file, state.text ?? state.pasted))}</span></div>${state.extras.length ? `<span class="bb-tag">+${state.extras.length} more</span>` : ''}<button type="button" class="btn subtle sm" data-act="replace">Replace</button>${ib('close', 'Remove file', 'clear-file', 'sm', 15)}</div>`
      )
    } else {
      set(
        slot,
        `<div class="bb-zone tk-choose stack center">
          <button type="button" class="bb-zone-hit" data-act="choose" aria-label="Choose the output file"></button>
          ${icon('upload', 21)}
          <b>Choose a file, drop it here, or paste HTML with ${modKey} V</b>
          <span class="bb-zone-sub">HTML, SVG, images or video · <button type="button" class="bb-textlink" data-act="paste">Paste code</button></span>
        </div>`
      )
    }
    move(slot.firstElementChild, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], 200)
  }
  async function readText(file) {
    if (!file || file.size > 8 * 1048576) return null
    if (!/^text\/|svg|html|json|xml/.test(file.type) && !/\.(html?|svg|txt|md|json)$/i.test(file.name)) return null
    try {
      return await file.text()
    } catch {
      return null
    }
  }
  async function takeFiles(files) {
    const list = [...files].filter(f => f.size > 0)
    if (!list.length) return
    const main = list.find(f => /\.html?$/i.test(f.name) || f.type === 'text/html') || list[0]
    state.file = main
    state.pasted = null
    state.extras = list.filter(f => f !== main)
    state.text = null
    // The file shows at once, so the dialog keeps its size; its line count
    // and page title (which can name the model too) follow once it is read.
    arrived()
    const text = await readText(main)
    if (state.file !== main || text == null || !el.isConnected) return
    state.text = text
    const line = $('.bb-file .stack span', el)
    if (line) line.textContent = describeFile(main, text)
    inferNow()
  }
  function takeText(text) {
    state.file = null
    state.extras = []
    state.pasted = text
    state.text = text
    arrived()
  }
  /* A new output: show it, read the model from its name, take the time. */
  function arrived() {
    paintFile()
    clearError('file')
    inferNow()
    if (!state.lapped) capture()
  }
  function pasteBox() {
    const slot = $('.bb-file-slot', el)
    set(
      slot,
      `<div class="bb-paste"><textarea class="field mono" rows="7" placeholder="Paste the HTML the model returned…" spellcheck="false"></textarea><div class="between"><span class="hint small">The code is saved as an .html file.</span><span class="row"><button type="button" class="btn subtle sm" data-act="paste-cancel">Cancel</button><button type="button" class="btn line sm" data-act="paste-use">Use this code</button></span></div></div>`
    )
    const area = $('textarea', slot)
    area.focus()
    navigator.clipboard
      ?.readText?.()
      .then(t => {
        if (t && isHtml(t) && !area.value) {
          area.value = t
          area.select()
        }
      })
      .catch(() => {})
  }

  /* ---------- Prompt and model ---------- */

  function paintPickers() {
    const p = store.prompts.get(state.promptId)
    const m = store.models.get(state.modelId)
    const name = m?.name || state.release?.name
    const hint = state.how === 'file' ? 'From the file name' : state.how === 'timer' ? 'From the stopwatch' : m?.creator || state.release?.creator || ''
    set($('[data-pick=prompt]', el), `${icon('notes', 16)}<span class="clip grow">${esc(p?.title || 'Choose a prompt')}</span>${p ? `<span class="hint small tnum">rev ${p.revision}</span>` : ''}${icon('down', 14, 2)}`)
    set($('[data-pick=model]', el), `${icon('cube', 16)}<span class="clip grow">${esc(name || 'Choose or track a model')}</span>${hint ? `<span class="hint small ${state.how ? 'bb-guess' : ''}">${esc(hint)}</span>` : ''}${icon('down', 14, 2)}`)
    $('[data-pick=model]', el).classList.toggle('missing', !name)
    $('[data-pick=prompt]', el).classList.toggle('missing', !p)
  }

  /* `model` is a tracked model, `release` its catalog entry (or, alone, a
     catalog model that gets tracked on save). */
  function chooseModel(model, release = null, how = '') {
    const before = state.modelId ?? state.release?.key
    state.modelId = model?.id ?? null
    state.release = model ? null : release
    state.how = model || release ? how : ''
    if (model || release) clearError('model')
    if (!state.touched) state.reasoning = (model && last.modelId === model.id && last.reasoning) || model?.defaultReasoning || release?.summary?.effort || ''
    state.levels = levelsOf(release)
    paintPickers()
    paintEffort((model?.id ?? release?.key) !== before)
    if (!state.levels && model?.releaseKey) {
      const id = model.id
      releaseFor(model).then(r => {
        if (state.modelId !== id || !el.isConnected) return
        state.levels = levelsOf(r)
        if (state.levels) paintEffort(true)
      })
    }
  }

  // The file name and page title often say which model wrote them.
  const sourceText = () => [state.file?.name, ...state.extras.map(f => f.name), titleOf(state.text ?? state.pasted)].filter(Boolean).join(' ')
  const guessable = () => !(state.modelId || state.release) || state.how === 'file'
  function inferNow() {
    if (!guessable()) return
    const source = sourceText()
    const mine = source ? matchModels(source, modelList()) : []
    state.matches = mine.map(model => ({ model }))
    if (mine.length === 1) return pickGuess(state.matches[0])
    if (state.how === 'file') chooseModel(null)
    if (!mine.length && source) inferCatalog()
  }
  async function inferCatalog() {
    const source = sourceText()
    const tracked = new Set(modelList().map(m => m.releaseKey).filter(Boolean))
    const list = (await catalogList()).filter(r => !tracked.has(r.key))
    if (!el.isConnected || source !== sourceText() || !guessable() || state.matches.some(x => x.model)) return
    state.matches = matchModels(source, list)
      .slice(0, 6)
      .map(release => ({ release }))
    if (state.matches.length === 1) pickGuess(state.matches[0])
  }
  function pickGuess(x) {
    // Reading the page title can confirm the guess the file name made.
    const same = x.model ? state.modelId === x.model.id : !state.modelId && state.release?.key === x.release.key
    if (same && state.how === 'file') return
    const picker = $('[data-pick=model]', el)
    const waiting = document.activeElement === picker
    if (x.model) chooseModel(x.model, null, 'file')
    else chooseModel(null, x.release, 'file')
    move(picker, [{ boxShadow: '0 0 0 3px #ffffff26' }, { boxShadow: '0 0 0 3px #ffffff00' }], 900, curves.ease)
    // Focus was waiting on the model; the next thing to do is the score.
    if (waiting) $('.bb-rating', el).focus({ preventScroll: true })
  }
  // A catalog that fills in while the dialog is open can still name the model.
  offs.push(
    store.on('catalog', () => {
      if (el.isConnected && guessable() && sourceText()) inferCatalog()
    })
  )
  // The first time anyone adds a result, start loading the catalog now
  // rather than when the model picker opens.
  if (!store.sync?.lastSuccessAt && !store.sync?.running)
    searchCatalog('', 1)
      .then(res => res?.sync && (store.sync = res.sync))
      .catch(() => {})

  /* ---------- Reasoning ---------- */

  function paintEffort(fade = false) {
    const levels = state.levels
    // A level this model doesn't have falls back to its default one.
    if (levels && !levels.some(l => l.effort === state.reasoning)) {
      const fallback = store.models.get(state.modelId)?.defaultReasoning || state.release?.summary?.effort
      state.reasoning = levels.some(l => l.effort === fallback) ? fallback : ''
    }
    const options = levels ? levels.map(l => [l.effort, EFFORT_LABELS[l.effort]]) : [['', 'Default'], ...EFFORTS.map(e => [e, EFFORT_LABELS[e]])]
    const box = $('.bb-effort', el)
    set(box, seg(options, state.reasoning ?? '', 'effort'))
    if (fade) move(box, [{ opacity: 0.25 }, { opacity: 1 }], 220, curves.ease)
    paintLevelNote(false)
  }
  function paintLevelNote(roll = true) {
    const note = $('.bb-effort-note', el)
    const level = state.levels?.find(l => l.effort === state.reasoning)
    note.hidden = !level || level.intelligence == null
    if (note.hidden) return
    if (!$('.bb-odo', note)) set(note, `<span class="lvl"></span> · <b class="bb-odo tnum"></b>`)
    $('.lvl', note).textContent = EFFORT_LABELS[level.effort]
    const value = Math.round(level.intelligence * 10) / 10
    const odo = $('.bb-odo', note)
    if (!roll) odo._value = undefined
    odometer(odo, value, roll ? 420 : 0, v => fixed(v, 1))
  }
  function selectSeg(act, value) {
    for (const s of $$(`[data-act="${act}"]`, el)) {
      const on = s.dataset.value === String(value)
      s.classList.toggle('selected', on)
      s.setAttribute('aria-pressed', on)
    }
  }

  /* ---------- Time ---------- */

  /* Take the stopwatch time for this prompt, if it is running for it. */
  function capture() {
    const t = timerState()
    if (options.durationS != null || !t || t.promptId !== state.promptId) return false
    lapTimer()
    state.lapped = true
    state.captured = Math.floor(elapsed(state.promptId))
    if (!duration.value.trim() || duration.dataset.auto) {
      duration.value = fmtDuration(state.captured)
      duration.dataset.auto = '1'
      clearError('duration')
    }
    paintTime()
    return true
  }
  function unlap() {
    if (state.lapped) resumeTimer()
    state.lapped = false
    state.captured = null
    if (duration.dataset.auto) {
      duration.value = ''
      delete duration.dataset.auto
    }
    paintTime()
  }
  function paintTime() {
    const note = $('.bb-time-note', el)
    const v = duration.value.trim()
    // An error under the field already says how to write the time.
    if ($('.bb-field-error[data-for=duration]', el)) return set(note, '')
    if (v && Number.isNaN(parseDuration(v))) return set(note, `<span class="hint">Try 4m 12s, 4:12 or 252</span>`)
    if (state.captured == null) return set(note, '')
    set(
      note,
      duration.dataset.auto
        ? `<span class="bb-from-timer">${icon('clock', 13)}From the stopwatch</span>`
        : `<button type="button" class="bb-textlink" data-act="use-timer">Use the stopwatch · ${esc(fmtDuration(state.captured))}</button>`
    )
  }
  /* The digits fly from the stopwatch in the bar into the field. They head
     left above the sheet and come down beside it, in the gutter left of the
     form, so they never cross a field's text; on the way they turn into the
     field's own wording ("04:12" becomes "4m 12s"). They aim at the field on
     every frame, so they land on it while the sheet settles. */
  function flyTime() {
    if (motion.still || state.captured == null || !duration.dataset.auto) return
    const source = $$('.bb-timer .num').find(n => n.getClientRects().length && !n.closest('[hidden]'))
    if (!source) return
    const from = source.getBoundingClientRect()
    if (from.bottom < 0 || from.top > innerHeight || !from.width) return
    const fly = document.createElement('span')
    fly.className = 'bb-lap-fly tnum'
    set(fly, `<span class="a">${esc(source.textContent)}</span><span class="b">${esc(duration.value)}</span>`)
    fly.style.left = from.left + 'px'
    fly.style.top = from.top + 'px'
    fly.style.height = from.height + 'px'
    fly.style.lineHeight = from.height + 'px'
    document.body.append(fly)
    duration.classList.add('bb-landing')
    const style = getComputedStyle(duration)
    const inset = parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
    const scale = parseFloat(style.fontSize) / parseFloat(getComputedStyle(fly).fontSize) || 1
    const clockText = $('.a', fly)
    const fieldText = $('.b', fly)
    const width = Math.max(fly.offsetWidth, fieldText.offsetWidth * scale)
    // The route: out of the pill to the left (above the sheet), down the
    // gutter beside the sheet, then into the field from the left, with round
    // corners. It is measured again on every frame, since the field moves
    // while the sheet settles.
    const sheet = el.getBoundingClientRect()
    const x0 = from.left
    const y0 = from.top + from.height / 2
    const gx = Math.max(8, sheet.left - width - 14)
    function route(tx, ty, s) {
      const r = Math.max(0, Math.min(48, (x0 - gx) / 2, (ty - y0) / 2, (tx - gx) / 2))
      const legs = [x0 - gx - r, (Math.PI * r) / 2, ty - y0 - 2 * r, (Math.PI * r) / 2, tx - gx - r]
      const total = legs.reduce((a, b) => a + Math.max(0, b), 0)
      let d = clamp(s, 0, 1) * total
      const at = (i, u) => {
        if (i === 0) return [x0 - u * legs[0], y0]
        if (i === 1) {
          const a = -Math.PI / 2 - (u * Math.PI) / 2
          return [gx + r + r * Math.cos(a), y0 + r + r * Math.sin(a)]
        }
        if (i === 2) return [gx, y0 + r + u * legs[2]]
        if (i === 3) {
          const a = Math.PI - (u * Math.PI) / 2
          return [gx + r + r * Math.cos(a), ty - r + r * Math.sin(a)]
        }
        return [gx + r + u * legs[4], ty]
      }
      for (let i = 0; i < legs.length; i++) {
        const len = Math.max(0, legs[i])
        if (d <= len || i === legs.length - 1) return at(i, len ? Math.min(1, d / len) : 1)
        d -= len
      }
    }
    const land = () => {
      duration.classList.remove('bb-landing')
      // The field's own text takes over from the flying digits.
      move(duration, [{ color: 'transparent' }, { color: getComputedStyle(duration).color }], 170, curves.ease, 0, 'land')
      const out = fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150 * motion.pace, fill: 'forwards' })
      out.finished.then(() => fly.remove(), () => fly.remove())
      move($('.bb-from-timer', el), [{ opacity: 0, transform: 'translateY(-3px)' }, { opacity: 1, transform: 'none' }], 260, curves.ease)
    }
    timed(
      {},
      620,
      k => {
        const box = duration.getBoundingClientRect()
        const t = clamp(k, 0, 1)
        const [px, py] = route(box.left + inset, box.top + box.height / 2, t)
        // Past the end (the curve overshoots a hair), carry on to the right.
        const x = px + (k > 1 ? (k - 1) * 120 : 0)
        const grow = 1 + (scale - 1) * smooth(clamp((t - 0.6) / 0.38))
        const swap = smooth(clamp((t - 0.72) / 0.23))
        clockText.style.opacity = 1 - swap
        fieldText.style.opacity = swap
        fly.style.transform = `translate(${x - x0}px, ${py - y0}px) scale(${grow})`
      },
      land,
      lapCurve
    )
  }

  /* ---------- Errors sit under their field ---------- */

  const controlOf = name => (name === 'prompt' || name === 'model' ? $(`[data-pick=${name}]`, el) : name === 'file' ? $('.bb-file-slot', el) : $(`[name=${name}]`, el))
  function invalid(name, msg) {
    const control = controlOf(name)
    if (!control) {
      $('.error', el).textContent = msg
      return false
    }
    const more = control.closest('details')
    if (more && !more.open) more.open = true
    clearError(name)
    const id = 'bb-err-' + name
    control.setAttribute('aria-invalid', 'true')
    control.setAttribute('aria-describedby', id)
    const holder = control.closest('.bb-control, .label, label') || control
    holder.insertAdjacentHTML('beforeend', `<span class="bb-field-error" id="${id}" data-for="${name}">${icon('alert', 14)}<span>${esc(msg)}</span></span>`)
    if (name === 'duration') paintTime()
    control.focus({ preventScroll: true })
    control.scrollIntoView({ block: 'nearest' })
    control.classList.remove('bb-shake')
    void control.offsetWidth
    control.classList.add('bb-shake')
    control.addEventListener('animationend', () => control.classList.remove('bb-shake'), { once: true })
    return false
  }
  function clearError(name) {
    $(`.bb-field-error[data-for="${name}"]`, el)?.remove()
    const control = controlOf(name)
    control?.removeAttribute('aria-invalid')
    control?.removeAttribute('aria-describedby')
  }

  /* ---------- Save ---------- */

  async function save(another) {
    for (const e of $$('.bb-field-error', el)) clearError(e.dataset.for)
    const form = Object.fromEntries(new FormData($('form', el)))
    if (!state.promptId) return invalid('prompt', 'Choose the prompt you used.')
    if (!state.modelId && !state.release) return invalid('model', 'Choose or track the model you tested.')
    const durationS = duration.dataset.auto && state.captured != null ? Math.round(state.captured) : parseDuration(form.duration)
    if (Number.isNaN(durationS)) return invalid('duration', 'Write the time like 4m 12s, 4:12 or 252.')
    const costUsd = parseCost(form.cost)
    if (Number.isNaN(costUsd)) return invalid('cost', 'Write the cost as a number, like 0.42.')
    const tokensIn = parseTokens(form.tokensIn)
    if (Number.isNaN(tokensIn)) return invalid('tokensIn', 'Write tokens as a number, like 1200 or 1.2k.')
    const tokensOut = parseTokens(form.tokensOut)
    if (Number.isNaN(tokensOut)) return invalid('tokensOut', 'Write tokens as a number, like 1200 or 1.2k.')
    // A catalog model guessed from the file name is tracked now.
    if (!state.modelId && state.release) {
      const m = await trackRelease(state.release)
      state.modelId = m.id
      state.release = null
    }
    const body = {
      promptId: state.promptId,
      modelId: state.modelId,
      reasoning: state.reasoning || '',
      interface: (form.interface || '').trim(),
      durationS,
      costUsd,
      tokensIn,
      tokensOut,
      attempts: Number(form.attempts) || 1,
      score: state.score,
      status: state.status,
      notes: form.notes || '',
      runAt: form.runAt ? new Date(form.runAt).toISOString() : undefined,
    }
    if (state.pasted) {
      body.html = state.pasted
      body.filename = 'output.html'
    }
    const run = await saveRun(null, body)
    try {
      if (state.file) await uploadArtifact(run.id, state.file)
      for (const extra of state.extras) await uploadArtifact(run.id, extra, extra.name)
    } catch (err) {
      toast('Saved, but the file failed to upload: ' + err.message)
    }
    saveData('last.result', { promptId: state.promptId, modelId: state.modelId, reasoning: state.reasoning, interface: body.interface })
    const model = store.models.get(state.modelId)
    if (another) {
      // Keep the prompt, clear what belongs to one model. The stopwatch runs
      // on until the next output comes back.
      state.file = null
      state.pasted = null
      state.text = null
      state.extras = []
      state.matches = []
      state.touched = false
      chooseModel(null)
      rating.set(null)
      $('[name=notes]', el).value = ''
      $('[name=cost]', el).value = ''
      duration.value = ''
      delete duration.dataset.auto
      unlap()
      paintFile()
      confirmButton($('[data-act=another]', el), 'Saved')
      move($('.modal-body', el), [{ opacity: 0.4 }, { opacity: 1 }], 220)
      $('[data-pick=model]', el).focus()
      return false
    }
    if (timerState()?.promptId === state.promptId) stopTimer()
    state.done = run
    toast(`Saved ${model?.name || 'the result'}`, 'View', () => openViewer(run.id))
    return true
  }

  /* ---------- Events ---------- */

  el.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    const act = b.dataset.act
    if (act === 'another') {
      state.another = true
      return $('form', el).requestSubmit()
    }
    if (b.dataset.pick === 'prompt')
      return promptMenu(b, {
        selected: state.promptId,
        onPick: p => {
          state.promptId = p.id
          clearError('prompt')
          paintPickers()
          // The stopwatch belongs to one prompt.
          if (!capture() && state.captured != null) unlap()
        },
      })
    if (b.dataset.pick === 'model')
      return modelMenu(b, {
        selected: state.modelId,
        matches: guessable() ? state.matches : [],
        onPick: (m, r) => chooseModel(m, r || null, ''),
      })
    if (act === 'choose' || act === 'replace') {
      const picker = document.createElement('input')
      picker.type = 'file'
      picker.multiple = true
      picker.accept = '.html,.htm,.svg,image/*,video/*,.txt,.md,.json'
      picker.onchange = () => takeFiles(picker.files)
      picker.click()
    }
    if (act === 'clear-file') {
      state.file = null
      state.pasted = null
      state.text = null
      state.extras = []
      if (state.how === 'file') chooseModel(null)
      state.matches = []
      paintFile()
    }
    if (act === 'paste') pasteBox()
    if (act === 'paste-cancel') paintFile()
    if (act === 'paste-use') {
      const value = $('.bb-paste textarea', el).value
      if (!value.trim()) return paintFile()
      takeText(value)
    }
    if (act === 'effort') {
      state.reasoning = b.dataset.value
      state.touched = true
      selectSeg('effort', state.reasoning)
      paintLevelNote()
    }
    if (act === 'status') {
      state.status = b.dataset.value
      selectSeg('status', state.status)
    }
    if (act === 'use-timer' && state.captured != null) {
      duration.value = fmtDuration(state.captured)
      duration.dataset.auto = '1'
      clearError('duration')
      paintTime()
    }
  })
  duration.addEventListener('input', () => {
    delete duration.dataset.auto
    clearError('duration')
    paintTime()
  })
  for (const name of ['cost', 'tokensIn', 'tokensOut']) $(`[name=${name}]`, el).addEventListener('input', () => clearError(name))
  const zone = () => $('.bb-zone', el)
  el.addEventListener('dragover', e => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) {
      e.preventDefault()
      zone()?.classList.add('drag-over')
    }
  })
  el.addEventListener('dragleave', e => {
    if (!el.contains(e.relatedTarget)) zone()?.classList.remove('drag-over')
  })
  el.addEventListener('drop', e => {
    if (!e.dataTransfer?.files?.length) return
    e.preventDefault()
    e.stopPropagation()
    takeFiles(e.dataTransfer.files)
  })
  el.addEventListener('paste', e => {
    if (e.target.closest('textarea,input')) return
    const files = e.clipboardData?.files
    if (files?.length) {
      e.preventDefault()
      return takeFiles(files)
    }
    const text = e.clipboardData?.getData('text/plain')
    if (text && isHtml(text)) {
      e.preventDefault()
      takeText(text)
    }
  })
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      $('form', el).requestSubmit()
    }
  })

  paintPickers()
  if (state.modelId) chooseModel(store.models.get(state.modelId), null, state.how)
  else paintEffort()
  paintTime()
  // A file shows at once and its name can name the model; the page title
  // follows once the file is read.
  if (state.pasted) takeText(state.pasted)
  else if (state.file) takeFiles([state.file, ...state.extras])
  else paintFile()
  if (!state.promptId) $('[data-pick=prompt]', el).focus()
  else if (!state.modelId && !state.release) $('[data-pick=model]', el).focus()
  else $('.bb-rating', el).focus()
  flyTime()
  return el
}
