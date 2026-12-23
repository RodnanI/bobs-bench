// Choosing prompts and models. Model search covers your models and the
// catalog; picking a catalog model tracks it on the spot.
import { $, $$, esc, set, debounce, clamp } from './util.js'
import { move, curves, motion } from './motion.js'
import { icon, animateGlyph } from './icons.js'
import { pop, closePop, dialog, closeDialog, modalOpen, alignSurface, ib, btn, toast, tip } from './ui.js'
import { commandMotion, sledder, commandRank } from './shell.js'
import { store, modelList, promptList, searchCatalog, saveModel, startSync, runsOf } from './store.js'
import { fmtDay, relTime, fixed, effortLabel, fmt } from './format.js'

/* ---------- Shared bits ---------- */

export function syncLine(sync = store.sync) {
  if (sync?.running) return `<span class="bb-spin" aria-hidden="true"></span><span>Checking ${esc(sync.phase || 'sources')} for new models…</span>`
  const when = sync?.lastSuccessAt ? relTime(sync.lastSuccessAt) : null
  const count = sync?.counts?.releases
  if (!when) return `<span>Catalog not loaded yet</span>`
  return `<span>Checked ${esc(when.toLowerCase())}${count ? ` · ${fmt(count)} models` : ''}</span>`
}

const releaseMeta = r =>
  [r.creator, r.releaseDate ? fmtDay(r.releaseDate) : null].filter(Boolean).join(' · ')

function releaseStats(r) {
  const s = r.summary || {}
  const parts = []
  if (s.intelligence != null) parts.push(`<span class="bb-stat" data-tip="Artificial Analysis Intelligence Index"><small>AA</small>${fixed(s.intelligence, 1)}</span>`)
  if (s.arenaWebdev != null) parts.push(`<span class="bb-stat" data-tip="Arena Code (WebDev) score"><small>Code</small>${fmt(s.arenaWebdev)}</span>`)
  else if (s.arenaText != null) parts.push(`<span class="bb-stat" data-tip="Arena Text score"><small>Text</small>${fmt(s.arenaText)}</span>`)
  return parts.join('')
}

export async function trackRelease(r) {
  if (r.trackedId && store.models.has(r.trackedId)) return store.models.get(r.trackedId)
  const existing = modelList().find(m => m.releaseKey === r.key)
  if (existing) return existing
  const best = r.variants?.find(v => v.id === r.summary?.bestVariant)
  const m = await saveModel(null, {
    name: r.name,
    creator: r.creator || '',
    releaseDate: r.releaseDate || '',
    releaseKey: r.key,
    aaSlug: r.aaSlug || '',
    arenaName: r.arena?.webdev?.[0]?.name || r.arena?.text?.[0]?.name || '',
    defaultReasoning: best?.effort || '',
  })
  return m
}

export function customModel(name = '', onDone) {
  dialog({
    title: 'Add a custom model',
    body: `<div class="fields">
      <label>Name<input class="field" name="name" required maxlength="120" value="${esc(name)}" placeholder="e.g. My fine-tune v2" autocomplete="off"></label>
      <div class="tk-pair">
        <label>Creator<input class="field" name="creator" maxlength="80" placeholder="Optional" autocomplete="off"></label>
        <label>Release date<input class="field" name="releaseDate" type="date"></label>
      </div>
      <p class="hint small">Custom models are not linked to Artificial Analysis or Arena. You can link one later from its page.</p>
      <div role="alert" class="error"></div></div>`,
    accept: 'Add model',
    submit: async f => {
      const m = await saveModel(null, { name: f.name.trim(), creator: f.creator.trim(), releaseDate: f.releaseDate || '' })
      toast('Added ' + m.name)
      onDone?.(m)
    },
  })
}

/* ---------- Compact pickers for forms ---------- */

function pickerShell(placeholder) {
  return `<div class="bb-pick-search" data-skip-nav>${icon('search', 16)}<input type="search" placeholder="${esc(placeholder)}" spellcheck="false" autocomplete="off" aria-label="${esc(placeholder)}"></div><div class="bb-pick-list scroll slim" role="listbox"></div>`
}

export function promptMenu(anchor, { selected, onPick }) {
  const node = pop(anchor, pickerShell('Find a prompt'), { cl: 'bb-picker', width: 340, focus: 'input', keepTab: true })
  if (!node) return
  const input = $('input', node)
  const list = $('.bb-pick-list', node)
  const paint = () => {
    const q = input.value.trim().toLowerCase()
    const words = q.split(/\s+/).filter(Boolean)
    const items = promptList()
      .map(p => [p, words.length ? commandRank({ label: p.title, group: p.category, info: p.body.slice(0, 200) }, words) : 0])
      .filter(([, c]) => Number.isFinite(c))
      .sort((a, b) => a[1] - b[1])
      .map(([p]) => p)
    set(
      list,
      items
        .map(
          p => `<button type="button" class="item bb-pick ${p.id === selected ? 'active' : ''}" data-id="${p.id}">${icon(p.pinned ? 'thumbtack' : 'notes', 16)}<span class="grow clip">${esc(p.title)}</span><span class="end">${runsOf({ promptId: p.id }).length || ''}</span>${p.id === selected ? icon('check', 15) : ''}</button>`
        )
        .join('') || `<div class="bb-pick-empty">No prompts match</div>`
    )
  }
  paint()
  input.oninput = paint
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      $('.bb-pick', list)?.click()
    }
  }
  list.onclick = e => {
    const b = e.target.closest('[data-id]')
    if (!b) return
    closePop(true)
    onPick(store.prompts.get(+b.dataset.id))
  }
}

/* Picker search: every word of the query has to appear in the name, or else
   in the maker's name. A name that starts with the word ranks first, then one
   with a word that starts with it, then a match inside a word. Letters
   scattered through a name do not count. */
const startsWord = (text, word) => {
  let at = text.indexOf(word)
  while (at > 0 && /[a-z0-9]/.test(text[at - 1])) at = text.indexOf(word, at + 1)
  return at
}
export function wordRank(name, maker, words) {
  const n = String(name || '').toLowerCase()
  const m = String(maker || '').toLowerCase()
  const flat = s => s.replace(/[^a-z0-9.]+/g, '')
  let cost = 0
  for (const w of words) {
    if (!w) continue
    if (n === w) cost -= 40
    else if (n.startsWith(w)) cost -= 18
    else if (startsWord(n, w) > 0) cost -= 12
    else if (n.includes(w)) cost += 4 + n.indexOf(w) * 0.2
    else if (flat(w).length > 1 && flat(n).includes(flat(w))) cost += 6
    else if (m.includes(w)) cost += 10
    else return Infinity
  }
  return cost
}
/* The name with each searched word marked where it matched: at the start of a
   word if it can, else inside one. */
export function markWords(label, words) {
  const lower = String(label).toLowerCase()
  const spans = []
  for (const w of words.filter(Boolean)) {
    let at = startsWord(lower, w)
    if (at < 0) at = lower.indexOf(w)
    if (at >= 0) spans.push([at, at + w.length])
  }
  spans.sort((a, b) => a[0] - b[0])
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

export function modelMenu(anchor, { selected, onPick, matches = [] }) {
  // As wide as its field, so nothing beside the field shows next to it.
  const width = Math.max(340, Math.round(anchor.getBoundingClientRect().width))
  const node = pop(anchor, pickerShell('Find or track a model'), { cl: 'bb-picker', width, focus: 'input', keepTab: true })
  if (!node) return
  const input = $('input', node)
  const list = $('.bb-pick-list', node)
  let remote = []
  let answered = false
  let syncing = !!store.sync?.running
  let ticket = 0
  const seen = new Set() // catalog rows already on screen, so only new ones slide in
  const never = () => !store.sync?.lastSuccessAt
  let words = []
  const modelRow = m =>
    `<button type="button" class="item bb-pick ${m.id === selected ? 'active' : ''}" data-model="${m.id}">${icon('cube', 16)}<span class="grow clip">${markWords(m.name, words)}</span><span class="end">${esc(m.creator || '')}</span>${m.id === selected ? icon('check', 15) : ''}</button>`
  const releaseRow = r =>
    `<button type="button" class="item bb-pick bb-pick-release" data-release="${esc(r.key)}">${icon('add', 16)}<span class="grow stack"><span class="clip">${markWords(r.name, words)}${r.isNew ? ' <em class="bb-new">New</em>' : ''}</span><small class="clip">${esc(releaseMeta(r))}</small></span><span class="bb-stats">${releaseStats(r)}</span></button>`
  // Rows shaped like the catalog rows to come: name, maker and date, a score.
  const skeleton = () =>
    [
      [46, 28],
      [38, 22],
      [52, 31],
      [34, 25],
    ]
      .map(
        ([name, meta], i) =>
          `<div class="bb-pick-skel" aria-hidden="true" style="--i:${i}"><span class="bb-skel" style="width:16px;height:16px;border-radius:5px"></span><span class="grow stack"><span class="bb-skel line" style="width:${name}%"></span><span class="bb-skel line" style="width:${meta}%;height:8px"></span></span><span class="bb-skel line" style="width:44px"></span></div>`
      )
      .join('')
  function status() {
    const s = store.sync || {}
    if (!s.running && s.last?.status === 'failed')
      return `<div class="bb-pick-status" role="status">${icon('alert', 16)}<span class="grow stack"><b>The model catalog could not load</b><small class="clip">${esc(String(s.last.message || 'Check the connection, then try again.').split('\n')[0])}</small></span><button type="button" class="btn line sm" data-act="retry">Try again</button></div>`
    return `<div class="bb-pick-status" role="status"><span class="bb-spin" aria-hidden="true"></span><span class="grow stack"><b>Loading the model catalog for the first time…</b><small>${esc(s.phase ? 'Reading ' + s.phase : 'This takes up to a minute')}</small></span></div>`
  }
  const paint = () => {
    const q = input.value.trim()
    words = q.toLowerCase().split(/\s+/).filter(Boolean)
    // Models the file name points at come first while nothing is typed.
    const hints = words.length ? [] : matches
    const hinted = new Set(hints.map(x => (x.model ? 'm' + x.model.id : 'r' + x.release.key)))
    const mine = modelList()
      .filter(m => !hinted.has('m' + m.id))
      .map(m => [m, words.length ? wordRank(m.name, m.creator, words) : 0])
      .filter(([, c]) => Number.isFinite(c))
      .sort((a, b) => a[1] - b[1])
      .map(([m]) => m)
    const tracked = new Set(modelList().map(m => m.releaseKey).filter(Boolean))
    const others = remote.filter(r => !tracked.has(r.key) && !hinted.has('r' + r.key)).slice(0, 8)
    const loading = never() && !others.length && (syncing || !answered || store.sync?.last?.status === 'failed')
    set(
      list,
      (hints.length ? `<div class="menu-label">Matches the file name</div>` + hints.map(x => (x.model ? modelRow(x.model) : releaseRow(x.release))).join('') : '') +
        (mine.length ? `<div class="menu-label">Your models</div>` + mine.map(modelRow).join('') : '') +
        (loading
          ? `<div class="menu-label">From the catalog</div>${status()}${store.sync?.last?.status === 'failed' && !store.sync?.running ? '' : skeleton()}`
          : (q || others.length
              ? `<div class="menu-label between">From the catalog<span class="bb-sync-mini">${syncing ? '<span class="bb-spin"></span>Checking for new models' : ''}</span></div>`
              : '') +
            others.map(releaseRow).join('') +
            (q && !others.length && answered && !syncing ? `<div class="bb-pick-empty">No catalog model matches “${esc(q.slice(0, 40))}”</div>` : '')) +
        `<button type="button" class="item bb-pick bb-pick-custom" data-custom="1">${icon('edit', 16)}<span class="grow clip">${q ? `Add “${esc(q)}” as a custom model` : 'Add a custom model…'}</span></button>`
    )
    // Rows that just arrived from the catalog slide in, 24ms apart.
    $$('.bb-pick-release', list)
      .filter(b => !seen.has(b.dataset.release))
      .forEach((b, i) => {
        if (seen.size) move(b, [{ opacity: 0, translate: '0 5px' }, { opacity: 1, translate: '0 0' }], 220, curves.ease, Math.min(i, 8) * 24)
        seen.add(b.dataset.release)
      })
  }
  const lookup = debounce(async () => {
    const id = ++ticket
    try {
      const res = await searchCatalog(input.value.trim(), 10)
      if (id !== ticket || !node.isConnected) return
      // When a fresh catalog fills in while the picker is open, its first
      // rows get the stagger too.
      if (!answered && never()) seen.add('')
      answered = true
      remote = res.results
      syncing = !!(res.syncing || res.sync?.running)
      if (res.sync) store.sync = res.sync
      paint()
    } catch {}
  }, 140)
  const offSync = store.on('sync', s => {
    if (!node.isConnected) return offSync()
    const was = syncing
    syncing = !!s.running
    if (was && !s.running) lookup()
    else paint()
  })
  // The catalog can fill up in stages while it loads; show each stage.
  const offCatalog = store.on('catalog', () => {
    if (!node.isConnected) return offCatalog()
    lookup()
  })
  paint()
  lookup()
  input.oninput = () => {
    paint()
    lookup()
  }
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      $('.bb-pick', list)?.click()
    }
  }
  list.onclick = async e => {
    const retry = e.target.closest('[data-act=retry]')
    if (retry) {
      retry.disabled = true
      try {
        store.sync = { ...(await startSync()), running: true }
        syncing = true
        paint()
      } catch (err) {
        toast(err.message)
        retry.disabled = false
      }
      return
    }
    const b = e.target.closest('.bb-pick')
    if (!b) return
    if (b.dataset.model) {
      closePop(true)
      return onPick(store.models.get(+b.dataset.model))
    }
    if (b.dataset.custom) {
      const name = input.value.trim()
      // No dialog here: the picker usually sits on top of Add result.
      if (!name) {
        input.placeholder = 'Type the name of the custom model'
        input.focus()
        move(input, [{ opacity: 0.3 }, { opacity: 1 }], 260, curves.ease)
        return
      }
      b.disabled = true
      try {
        const m = await saveModel(null, { name, creator: '', releaseDate: '' })
        closePop(true)
        toast(`Added ${m.name} as a custom model`)
        return onPick(m)
      } catch (err) {
        toast(err.message)
        b.disabled = false
        return
      }
    }
    const r = remote.find(x => x.key === b.dataset.release) || matches.find(x => x.release?.key === b.dataset.release)?.release
    if (!r) return
    b.disabled = true
    try {
      const m = await trackRelease(r)
      closePop(true)
      toast('Tracking ' + m.name)
      onPick(m, r)
    } catch (err) {
      toast(err.message)
      b.disabled = false
    }
  }
}

/* ---------- Which model made this file? ---------- */

// "claude-fable-5.2_heptagon" → ['claude', 'fable', '5.2', 'heptagon']; letters
// and digits split apart, so "k3.1" and "gpt6" read like "k 3.1", "gpt 6".
// File names often write a version with a dash, as this app names its own
// files: "fable-5-2" and "k3-1" read as 5.2 and 3.1. Dates and long numbers
// ("2026-12-22", "6-2026") stay as they are.
const tokens = text =>
  String(text || '')
    .toLowerCase()
    .replace(/(?<![\d.])(\d{1,2})[-_](\d)(?!\d)/g, '$1.$2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(/[^a-z0-9.]+|(?<!\d)\.|\.(?!\d)/)
    .filter(Boolean)
const isNumber = t => /^\d+(\.\d+)*$/.test(t)

/* Score each candidate name against the file name and page title: every word
   of the name has to appear, and when the file names a version right after
   one of those words ("fable-5.2"), it has to be this model's version.
   Returns the best matches, best first. */
export function matchModels(source, candidates, nameOf = x => x.name) {
  const seq = tokens(source)
  const have = new Set(seq)
  const scored = []
  for (const c of candidates) {
    const want = tokens(nameOf(c))
    const words = want.filter(t => !isNumber(t))
    const versions = want.filter(isNumber)
    if (!words.length || !words.every(w => have.has(w))) continue
    const letters = words.join('').length
    if (letters < 3) continue
    const named = seq.filter((t, i) => isNumber(t) && i > 0 && words.includes(seq[i - 1]))
    if (named.length && versions.length && !versions.some(v => named.includes(v))) continue
    const score = words.length * 2 + versions.filter(v => named.includes(v)).length * 3 + letters / 100
    scored.push([c, score])
  }
  scored.sort((a, b) => b[1] - a[1])
  const top = scored[0]?.[1]
  return scored.filter(([, s]) => s === top).map(([c]) => c)
}

/* ---------- The catalog palette: search every known model ---------- */

export function catalogPalette({ origin, onPick, onRelease, title = 'Track a model' } = {}) {
  const el = dialog({
    cl: 'palette commands bb-catalog',
    width: 680,
    customMotion: true,
    autoFocus: false,
    raw: `<div aria-hidden="true" class="cmd-skin"></div><div class="cmd-pane"><div class="searchbar">${icon('search', 21, 1.85)}<input class="grow" role="combobox" aria-expanded="true" aria-controls="bb-catalog-choices" aria-autocomplete="list" spellcheck="false" autocomplete="off" aria-label="${esc(title)}" placeholder="Search Artificial Analysis and Arena…" autofocus>
      ${ib('close', 'Clear search', 'clear', 'sm', 15, 'hidden')}
      <button class="cmd-esc hit" data-dismiss aria-label="Close">Esc</button></div>
      <div class="results scroll slim"><div class="cmd-sled" hidden></div><div role="listbox" id="bb-catalog-choices"></div></div>
      <div class="cmd-bottom flex"><span class="bb-sync-status flex">${syncLine()}</span><button class="btn subtle sm" data-act="sync">${icon('reset', 15)}<span>Check now</span></button>
      <span class="grow"></span><button class="btn subtle sm" data-act="custom">${icon('edit', 15)}<span>Custom model</span></button><button class="cmd-go btn subtle sm" data-act="run"><span>Track</span>${icon('enter', 15)}</button></div></div>`,
  })
  const modal = modalOpen()
  const input = $('input', el)
  const results = $('.results', el)
  const list = $('#bb-catalog-choices', el)
  const sled = $('.cmd-sled', el)
  const place = sledder(results, sled)
  const go = $('[data-act=run]', el)
  let matches = []
  let index = 0
  let ticket = 0
  let first = true
  // Rows shaped like the ones to come: while the catalog loads for the first
  // time, or when the first answer is slow to arrive.
  const firstLoad = () => !store.sync?.lastSuccessAt && store.sync?.last?.status !== 'failed' && !input.value.trim()
  const loadingRows = () =>
    `<div class="sr-only" role="status">${firstLoad() ? 'Loading the model catalog for the first time' : 'Loading'}</div>` +
    [
      [34, 22],
      [42, 30],
      [28, 26],
      [38, 20],
    ]
      .map(
        ([name, meta], i) =>
          `<div class="bb-cat-skel" aria-hidden="true" style="--i:${i}"><span class="bb-skel" style="width:18px;height:18px;border-radius:5px"></span><span class="grow stack"><span class="bb-skel line" style="width:${name}%"></span><span class="bb-skel line" style="width:${meta}%;height:8px"></span></span><span class="bb-skel line" style="width:52px"></span></div>`
      )
      .join('')
  setTimeout(() => first && el.isConnected && set(list, loadingRows()), firstLoad() ? 0 : 180)
  function pick(i, scroll = false, animate = true) {
    const rows = $$('[data-i]', list)
    rows.forEach(r => r.classList.remove('current'))
    index = matches.length ? (i + matches.length) % matches.length : -1
    const active = rows[index]
    if (active) {
      active.classList.add('current')
      if (scroll) active.scrollIntoView({ block: 'nearest' })
      if (animate) animateGlyph(active)
    }
    place(active, animate)
    const r = matches[index]
    go.hidden = !r
    if (r) set(go, `<span>${r.trackedId ? 'Open' : 'Track'}</span>${icon('enter', 15)}`)
  }
  function paint(keep = null) {
    const before = results.getBoundingClientRect().height
    // A catalog update (not a new search) keeps the rows already shown still.
    const shown = keep === null ? null : new Set($$('[data-key]', list).map(n => n.dataset.key))
    set(
      list,
      matches
        .map(
          (r, i) => `<button type="button" role="option" class="item bb-cat-row" data-i="${i}" data-key="${esc(r.key)}" tabindex="-1">${icon(r.trackedId ? 'check' : 'cube', 18, 1.8)}<span class="grow stack bb-cat-name"><span class="clip">${esc(r.name)}${r.isNew ? ' <em class="bb-new">New</em>' : ''}${r.trackedId ? ' <em class="bb-tag">Tracked</em>' : ''}</span><small class="clip">${esc(releaseMeta(r) || 'Arena only')}${r.variants?.length > 1 ? ` · ${r.variants.length} reasoning levels` : ''}</small></span><span class="bb-stats">${releaseStats(r)}</span></button>`
        )
        .join('') ||
        (firstLoad() && syncing
          ? loadingRows()
          : `<div class="empty" role="status">${syncing ? 'Checking sources for new models…' : input.value ? `No catalog match for “${esc(input.value.slice(0, 40))}”. Add it as a custom model.` : 'The catalog is empty. Check for new models.'}</div>`)
    )
    const kept = keep ? matches.findIndex(r => r.key === keep) : -1
    pick(kept > 0 ? kept : 0, false, false)
    if (!first && !motion.still) {
      const after = results.getBoundingClientRect().height
      if (Math.abs(after - before) > 1)
        move(results, [{ height: before + 'px', maxHeight: before + 'px' }, { height: after + 'px', maxHeight: after + 'px' }], 240, curves.easeBoth)
      $$('[data-i]', list)
        .filter(n => !shown?.has(n.dataset.key))
        .forEach((n, i) => move(n, [{ translate: '0 -6px', opacity: 0 }, { translate: '0 0', opacity: 1 }], 204, curves.ease, clamp(i, 0, 8) * 9))
    }
    first = false
  }
  let refreshing = false
  let syncing = !!store.sync?.running
  const lookup = debounce(async () => {
    const id = ++ticket
    const keep = refreshing ? (matches[index]?.key ?? '') : null
    refreshing = false
    try {
      const res = await searchCatalog(input.value.trim(), 24)
      if (id !== ticket || !el.isConnected) return
      matches = res.results
      if (res.sync) store.sync = res.sync
      syncing = !!(res.syncing || store.sync?.running)
      set($('.bb-sync-status', el), syncLine(syncing ? { ...store.sync, running: true } : store.sync))
      paint(keep)
    } catch (err) {
      set(list, `<div class="empty">${esc(err.message)}</div>`)
    }
  }, 120)
  const off = store.on('sync', s => {
    if (!el.isConnected) return off()
    syncing = !!s.running
    set($('.bb-sync-status', el), syncLine(s))
    if (!s.running) {
      refreshing = true
      lookup()
    }
  })
  // A first catalog load lands in stages (Artificial Analysis, then Arena):
  // show each one as it arrives instead of waiting for the whole sync.
  const offCatalog = store.on('catalog', () => {
    if (!el.isConnected) return offCatalog()
    refreshing = true
    lookup()
  })
  async function choose(i) {
    const r = matches[i]
    if (!r) return
    if (onRelease) {
      modal.consumed = true
      closeDialog()
      return onRelease(r)
    }
    try {
      const m = await trackRelease(r)
      modal.consumed = true
      closeDialog()
      if (!r.trackedId) toast('Tracking ' + m.name)
      onPick?.(m)
    } catch (err) {
      toast(err.message)
    }
  }
  input.oninput = () => {
    $('[data-act=clear]', el).hidden = !input.value
    refreshing = false
    lookup()
  }
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      e.preventDefault()
      choose(index)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      pick(index + (e.key === 'ArrowDown' ? 1 : -1), true)
    }
  }
  results.onpointermove = e => {
    if (e.pointerType !== 'mouse') return
    const n = e.target.closest('[data-i]')
    if (n && +n.dataset.i !== index) pick(+n.dataset.i)
  }
  el.addEventListener('click', async e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.i != null) return choose(+b.dataset.i)
    if (b.dataset.act === 'run') return choose(index)
    if (b.dataset.act === 'clear') {
      input.value = ''
      b.hidden = true
      lookup()
      input.focus()
    }
    if (b.dataset.act === 'sync') {
      try {
        const s = await startSync()
        store.sync = s
        set($('.bb-sync-status', el), syncLine({ ...s, running: true }))
      } catch (err) {
        toast(err.message)
      }
    }
    if (b.dataset.act === 'custom') {
      const name = input.value.trim()
      customModel(name, onPick)
    }
  })
  modal.close = () => {
    off()
    offCatalog()
  }
  alignSurface(el)
  commandMotion(modal, origin)
  input.focus({ preventScroll: true })
  lookup()
}
