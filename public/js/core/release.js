// Catalog details for one release, built from the same blocks on the model
// page and in the release sheet: Artificial Analysis and Arena side by side,
// reasoning levels, Arena history and capabilities. Also the catalog's
// loading line and first-load progress. Shared by Models and Leaderboard.
import { $, $$, esc, set, avg } from './util.js'
import { move } from './motion.js'
import { icon } from './icons.js'
import { dialog, closeDialog, btn, toast, describe, seg, select } from './ui.js'
import { api, store, runsOf } from './store.js'
import { Plot, lineView, tipHtml, odometer } from './charts.js'
import { fmt, fixed, fmtCost, fmtDuration, fmtDay, effortLabel, small, fmtScore, fmtAvg, fmtPrice, monthTick, relTime } from './format.js'
import { trackRelease } from './pickers.js'

const cache = new Map()
const ready = new Map()
export async function fetchRelease(key, force = false) {
  if (!key) return null
  if (cache.has(key) && !force) return cache.get(key)
  const p = api
    .get(`/api/catalog/release/${encodeURIComponent(key)}`)
    .then(d => {
      if (cache.get(key) === p) ready.set(key, d)
      return d
    })
    .catch(err => {
      cache.delete(key)
      if (/not in the catalog/i.test(err.message)) return null
      throw err
    })
  cache.set(key, p)
  return p
}
/* Data that already arrived, so a page can paint it without a skeleton flash. */
export const peekRelease = key => ready.get(key)
export function forgetReleases() {
  cache.clear()
  ready.clear()
}
store.on('sync', s => {
  if (!s.running) forgetReleases()
})
// A first load publishes each source as it lands.
store.on('catalog', forgetReleases)

const BOARD_ORDER = ['webdev', 'html', 'text', 'vision']
const BOARD_NAMES = { text: 'Text', webdev: 'Code', html: 'HTML', vision: 'Vision' }
const BOARD_HINTS = {
  text: 'Arena Text, style controlled: people vote on chat answers',
  webdev: 'Arena Code (WebDev): people vote on generated web apps',
  html: 'Arena Code, HTML category: single-file web pages',
  vision: 'Arena Vision: answers about images',
}
const AA_KEYS = ['intelligence', 'costPerTask', 'timePerTask', 'speed']

/* ---------- Stat cells ---------- */

/* One KPI cell: label, value (rolls when it changes), caption. It is a
   .bb-kpi like every KPI tile: units, letters and currency signs read small
   and soft beside the digits. */
const valueChars = v => [...String(v)].map(ch => `<span${/[a-z%]/i.test(ch) ? ' class="u"' : ''}>${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')
const markUnits = el => {
  for (const s of el.children) s.classList.toggle('u', /^[a-z%]$/i.test(s.textContent))
}
export function statCell({ k, label, value, pre = '', unit = '', sub = '', hint = '', none = '' }) {
  const missing = value == null || value === '—' || value === ''
  return `<div class="mo-stat bb-kpi${missing ? ' is-none' : ''}" ${hint ? describe(hint) : ''}>
    <span>${esc(label)}</span>
    <b class="num">${
      missing
        ? '—'
        : `${pre ? `<small class="pre">${esc(pre)}</small>` : ''}<span class="mo-odo" data-k="${esc(k)}" data-v="${esc(value)}">${valueChars(value)}</span>${unit ? `<small class="${unit.startsWith('/') ? 'of' : ''}">${esc(unit)}</small>` : ''}`
    }</b>
    <small>${missing ? esc(none) || '&nbsp;' : sub || '&nbsp;'}</small>
  </div>`
}

const seen = new Map()
/* Roll every value from what the same cell showed last time (another model,
   or 0 the first time). namespace keeps the sheet apart from the page. */
export function rollStats(scope, namespace = 'page', ms = 560) {
  for (const el of $$('.mo-odo[data-k]', scope)) {
    const k = namespace + ':' + el.dataset.k
    const v = el.dataset.v
    const before = seen.has(k) ? seen.get(k) : null
    seen.set(k, v)
    if (before === v) continue
    el._value = before
    el.textContent = ''
    odometer(el, v, ms)
    markUnits(el)
  }
}

const costParts = usd => {
  const text = fmtCost(usd)
  return text === '—' ? { value: null } : { value: text.replace(/^\$/, ''), pre: '$' }
}

/* ---------- Artificial Analysis and Arena, side by side ---------- */

const hasAA = r => AA_KEYS.some(k => r.summary?.[k] != null)
const hasArena = r => BOARD_ORDER.some(b => r.arena?.[b]?.length)

function card(name, kind, cells, foot = '') {
  return `<section class="mo-card" aria-label="${esc(name)}">
    <header class="mo-card-head"><h3>${esc(name)}</h3><span>${esc(kind)}</span></header>
    <div class="mo-cells">${cells.join('')}</div>
    ${foot ? `<footer class="mo-card-foot">${foot}</footer>` : ''}
  </section>`
}

function aaCard(r) {
  const s = r.summary || {}
  const best = r.variants?.find(v => v.id === s.bestVariant)
  const cached = r.variants?.find(v => v.priceCache != null)?.priceCache
  const prices = [
    s.priceIn != null ? `${fmtPrice(s.priceIn)} in` : null,
    s.priceOut != null ? `${fmtPrice(s.priceOut)} out` : null,
    cached != null ? `${fmtPrice(cached)} cached` : null,
  ].filter(Boolean)
  return card(
    'Artificial Analysis',
    'Benchmarks',
    [
      statCell({
        k: 'aa.intelligence',
        label: 'Intelligence',
        value: s.intelligence != null ? fixed(s.intelligence, 1) : null,
        sub: best?.effort ? esc(effortLabel(best.effort)) + ' reasoning' : 'Intelligence Index',
        hint: 'Artificial Analysis Intelligence Index',
        none: 'Not scored',
      }),
      statCell({ k: 'aa.cost', label: 'Cost per task', ...costParts(s.costPerTask), sub: 'Per index task', hint: 'Average cost of one Intelligence Index task', none: 'Not measured' }),
      statCell({
        k: 'aa.time',
        label: 'Time per task',
        value: s.timePerTask != null ? fmtDuration(s.timePerTask) : null,
        sub: 'Per index task',
        hint: 'Average time for one Intelligence Index task',
        none: 'Not measured',
      }),
      statCell({ k: 'aa.speed', label: 'Output speed', value: s.speed != null ? fmt(s.speed) : null, sub: 'Tokens per second', none: 'Not measured' }),
    ],
    prices.length ? `<span class="num">${esc(prices.join(' · '))}</span> per million tokens` : ''
  )
}

function arenaCard(r) {
  const top = b => r.arena?.[b]?.[0] || null
  const published = BOARD_ORDER.map(b => top(b)?.published).filter(Boolean).sort().at(-1)
  return card(
    'Arena',
    'People’s votes',
    BOARD_ORDER.map(b => {
      const e = top(b)
      return statCell({
        k: 'arena.' + b,
        label: BOARD_NAMES[b],
        value: e?.rating != null ? fmt(e.rating) : null,
        sub: e ? `<span class="num">#${e.rank ?? '—'}${e.votes ? ' · ' + small(e.votes) + ' votes' : ''}</span>` : '',
        hint: BOARD_HINTS[b] + (e ? `. Rated as ${e.name}` : ''),
        none: 'Not ranked',
      })
    }),
    published ? `Leaderboard of ${esc(fmtDay(published))}` : ''
  )
}

export function publicCards(release) {
  const aa = hasAA(release)
  const arena = hasArena(release)
  if (!aa && !arena) return `<p class="mo-note">Artificial Analysis and Arena have no scores for this model yet.</p>`
  const missing = !aa ? 'No Artificial Analysis benchmarks for this model yet.' : !arena ? 'Not on Arena yet. Arena lists a model once enough people have voted on it.' : ''
  return `<div class="mo-public${aa && arena ? '' : ' one'}">${aa ? aaCard(release) : ''}${arena ? arenaCard(release) : ''}</div>${missing ? `<p class="mo-note">${esc(missing)}</p>` : ''}`
}

/* The same two cards while the release loads. */
export function publicSkeleton() {
  const cell = `<div class="mo-stat"><span class="bb-skel line" style="width:64px"></span><b class="bb-skel mo-skel-value"></b><small class="bb-skel line" style="width:92px"></small></div>`
  const one = name => `<section class="mo-card"><header class="mo-card-head"><h3>${name}</h3></header><div class="mo-cells">${cell.repeat(4)}</div></section>`
  return `<div class="mo-public is-loading" aria-busy="true" aria-label="Loading catalog data">${one('Artificial Analysis')}${one('Arena')}</div>`
}

/* ---------- Reasoning levels ---------- */

export function variantsTable(release, model = null) {
  const vs = (release.variants || []).filter(v => v.intelligence != null || v.costPerTask != null || v.speed != null)
  if (!vs.length) return ''
  const top = Math.max(1, ...vs.map(v => v.intelligence || 0))
  const mine = model ? runsOf({ modelId: model.id }).filter(r => r.score != null) : []
  const yours = effort => {
    const s = mine.filter(r => (r.reasoning || '') === (effort || '')).map(r => r.score)
    return s.length ? fmtAvg(avg(s)) : '—'
  }
  const own = mine.length > 0
  const cell = (v, cl = 'num') => `<span role="cell" class="${cl}">${v}</span>`
  return `<section class="mo-section" aria-label="Reasoning levels">
    <div class="bb-section-head"><h2>Reasoning levels</h2><span class="count">${vs.length}</span></div>
    <div class="mo-table${own ? ' has-yours' : ''}" role="table">
      <div class="mo-tr mo-th" role="row"><span role="columnheader">Level</span><span role="columnheader">Intelligence</span><span role="columnheader">Cost per task</span><span role="columnheader">Time per task</span><span role="columnheader">Speed</span>${own ? '<span role="columnheader">Your average</span>' : ''}</div>
      ${vs
        .map(v => {
          const isDefault = model?.defaultReasoning && model.defaultReasoning === v.effort
          return `<div class="mo-tr" role="row">
          <span role="cell" class="mo-level">${esc(v.effort ? effortLabel(v.effort) : 'Default')}${isDefault ? `<em class="bb-tag" ${describe('Your default reasoning for this model')}>Default</em>` : ''}${v.deprecated ? ' <em class="bb-tag">Retired</em>' : ''}</span>
          <span role="cell" class="mo-bar"><i><u style="transform:scaleX(${(v.intelligence || 0) / top})"></u></i><b class="num">${fixed(v.intelligence, 1)}</b></span>
          ${cell(fmtCost(v.costPerTask))}${cell(v.timePerTask != null ? fmtDuration(v.timePerTask) : '—')}${cell(v.speed != null ? fmt(v.speed) + '<small> t/s</small>' : '—')}${own ? cell(yours(v.effort), 'num bright') : ''}</div>`
        })
        .join('')}
    </div></section>`
}

/* ---------- Capabilities ---------- */

const CAPS = [
  ['engineering', 'Engineering'],
  ['strategy', 'Strategy and operations'],
  ['finance', 'Finance and accounting'],
  ['economics', 'Economics'],
  ['legal', 'Legal'],
  ['healthcare', 'Healthcare and medicine'],
]
export function capabilityBars(release) {
  const best = release.variants?.find(v => v.id === release.summary?.bestVariant) || release.variants?.find(v => v.capabilities)
  const caps = best?.capabilities
  if (!caps || !Object.values(caps).some(v => v != null)) return ''
  return `<section class="mo-section" aria-label="Capabilities">
    <div class="bb-section-head"><h2>Capabilities</h2><span class="count">Artificial Analysis indexes</span></div>
    <div class="mo-caps">${CAPS.filter(([k]) => caps[k] != null)
      .map(([k, l]) => `<div class="mo-cap"><span class="clip">${esc(l)}</span><i><u style="transform:scaleX(${caps[k] / 100})"></u></i><b class="num">${fixed(caps[k], 1)}</b></div>`)
      .join('')}</div></section>`
}

/* ---------- Links, facts ---------- */

export function sourceLinks(release) {
  const link = (href, label) =>
    `<a class="btn subtle sm mo-src" href="${esc(href)}" target="_blank" rel="noopener" ${describe(`Open ${label} in a new tab`)}><span>${esc(label)}</span>${icon('arrow', 14, 1.9)}</a>`
  const links = []
  if (release.aaUrl) links.push(link(release.aaUrl, 'Artificial Analysis'))
  const boards = Object.keys(release.arena || {})
  if (boards.length) links.push(link(`https://arena.ai/leaderboard/${release.arena.webdev || release.arena.html ? 'webdev' : boards[0]}`, 'Arena'))
  return links.join('')
}

export function releaseFacts(release) {
  return [
    release.creator,
    release.releaseDate ? 'Released ' + fmtDay(release.releaseDate) : null,
    release.reasoning ? 'Reasoning model' : null,
    release.openWeights === true ? 'Open weights' : release.openWeights === false ? 'Proprietary' : null,
    release.summary?.contextWindow ? small(release.summary.contextWindow, 0) + ' context' : null,
  ].filter(Boolean)
}

/* ---------- Arena history, fetched on demand ---------- */

export function arenaHistory(host, release, { background = '#151515' } = {}) {
  const boards = ['webdev', 'text'].filter(b => release.arena?.[b]?.length)
  if (!boards.length) return set(host, '')
  let board = boards[0]
  set(
    host,
    `<section class="mo-section" aria-label="Arena score over time">
      <div class="bb-section-head"><h2>Arena score over time</h2><span class="grow"></span>${boards.length > 1 ? seg(boards.map(b => [b, BOARD_NAMES[b]]), board, 'mo-board') : ''}</div>
      <div class="mo-history tk-plot"><canvas role="img" aria-label="Arena score over time"></canvas><div class="tk-tip" hidden></div></div>
      <p class="mo-history-note"></p>
    </section>`
  )
  const plot = new Plot($('.mo-history', host), { background })
  const note = $('.mo-history-note', host)
  async function load() {
    const entry = release.arena[board][0]
    const name = entry.name
    // Said the app's way: "Claude Fable 5.2 at XHigh", not Arena's "(xHigh)".
    const shown = release.name + (entry.effort ? ' at ' + effortLabel(entry.effort) : '')
    note.textContent = 'Loading published scores…'
    try {
      const { points } = await api.get(`/api/arena/history?board=${board}&name=${encodeURIComponent(name)}`)
      note.textContent = points.length < 2 ? 'Arena has published this score once so far.' : `${points.length} published scores for ${shown}`
      plot.show(
        lineView({
          series: [
            {
              id: board,
              points: points.map(p => ({ x: Date.parse(p.day), y: p.rating, tip: tipHtml(fmtDay(p.day), fmt(p.rating), `Rank ${p.rank ?? '—'}${p.votes ? ' · ' + small(p.votes) + ' votes' : ''}`) })),
            },
          ],
          xLabel: monthTick,
          yLabel: v => fmt(v),
          emptyText: 'No history yet',
        })
      )
    } catch (err) {
      note.textContent = err.message
    }
  }
  host.addEventListener('click', e => {
    const b = e.target.closest('[data-act=mo-board]')
    if (!b || b.dataset.value === board) return
    board = b.dataset.value
    select(host, 'mo-board', board)
    load()
  })
  load()
}

/* ---------- Catalog status ---------- */

const ago = t => {
  const s = relTime(t)
  return /ago$/.test(s) || s === 'Just now' ? s.toLowerCase() : 'on ' + s
}

/* Progress of a running check: Artificial Analysis as one step, Arena board
   by board. Empty when the server reports no steps. */
export function syncSteps(sync = store.sync, { inline = false } = {}) {
  const st = sync?.running && sync.steps
  if (!st) return ''
  const mark = state =>
    state === 'done' || state === 'partial' ? icon('check', 14, 2.1) : state === 'failed' ? icon('alert', 14) : '<span class="bb-spin" aria-hidden="true"></span>'
  const aa = st.aa || {}
  const ar = st.arena || {}
  const steps = [
    [aa.state, 'Artificial Analysis', aa.state === 'done' ? `${fmt(aa.count)} models` : aa.state === 'failed' ? 'Not reachable' : 'Loading…'],
    [ar.state, 'Arena', ar.state === 'failed' ? 'Not reachable' : `${ar.boards ?? 0} of ${ar.total ?? 4} boards`],
  ]
  const tag = inline ? 'span' : 'li'
  return `<${inline ? 'span' : 'ul'} class="mo-steps${inline ? ' inline' : ''}" role="status">${steps
    .map(([state, name, detail]) => `<${tag} class="mo-step" data-state="${esc(state || 'running')}">${mark(state)}<b>${name}</b><span class="num">${esc(detail)}</span></${tag}>`)
    .join(inline ? '<span class="mo-dot" aria-hidden="true">·</span>' : '')}</${inline ? 'span' : 'ul'}>`
}

/* One line about the catalog for empty states: progress, "not loaded yet"
   with a Load now action, or what it holds. */
export function catalogLine(sync = store.sync) {
  if (sync?.running) return syncSteps(sync, { inline: true }) || `<span class="bb-spin" aria-hidden="true"></span><span>Checking for new models…</span>`
  if (!sync?.lastSuccessAt) return `<span>Catalog not loaded yet</span><button type="button" class="mo-textlink" data-act="load-catalog">Load now</button>`
  const n = sync.counts?.releases
  return `<span>${n ? `${fmt(n)} models in the catalog · ` : ''}checked ${esc(ago(sync.lastSuccessAt))}</span>`
}

/* ---------- A catalog release you have not tracked yet, in a sheet ---------- */

export async function releaseSheet(key, { onTrack } = {}) {
  let data
  try {
    data = await fetchRelease(key)
  } catch (err) {
    return toast(err.message)
  }
  if (!data) return toast('This model is not in the catalog any more.')
  const r = data.release
  const el = dialog({
    title: r.name,
    width: 760,
    cl: 'mo-sheet bb-wide-foot',
    body: `<p class="mo-facts">${releaseFacts(r).map(esc).join(' · ')}</p>${publicCards(r)}${variantsTable(r)}<div class="mo-history-slot"></div>${capabilityBars(r)}`,
    actions: `${sourceLinks(r)}<span class="grow"></span><button type="button" class="btn subtle" data-dismiss>Close</button>${r.trackedId ? btn('cube', 'Open model', 'open-model', 'solid') : btn('add', 'Track this model', 'track', 'solid')}`,
  })
  rollStats(el, 'sheet')
  arenaHistory($('.mo-history-slot', el), r, { background: getComputedStyle(el).backgroundColor || '#1e1e1e' })
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-act]')
    if (!b) return
    if (b.dataset.act === 'track') {
      b.disabled = true
      try {
        const m = await trackRelease(r)
        set(b, `${icon('check', 17)}<span>Tracking</span>`)
        move(b, [{ transform: 'scale(0.97)' }, { transform: 'none' }], 220)
        setTimeout(() => {
          closeDialog()
          onTrack?.(m)
        }, 520)
      } catch (err) {
        toast(err.message)
        b.disabled = false
      }
    }
    if (b.dataset.act === 'open-model') {
      closeDialog()
      onTrack?.(store.models.get(r.trackedId))
    }
  })
}
