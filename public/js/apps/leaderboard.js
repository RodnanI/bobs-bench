// Leaderboard: every model Artificial Analysis and Arena know about, in the
// Tokens layout. The frontier chart shows how far models moved over time.
import { $, $$, esc, set, loadData, saveData, clamp, sum, debounce } from '../core/util.js'
import { move, curves, reorder, positionMap, motion, enter as enterEl } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, seg, tools, menu, rowItem, dialog, toast, tip, describe, empty, events, select } from '../core/ui.js'
import { register, workspace, settings } from '../core/shell.js'
import { store, loadCatalog, startSync, api } from '../core/store.js'
import { Plot, Ring, Brush, scatterView, rankView, odometer, paintSwitcher, tipHtml } from '../core/charts.js'
import { fmt, fixed, fmtCost, fmtDay, fmtMonth, fmtDate, small, percent, relTime, monthTick } from '../core/format.js'
import { trackRelease, catalogPalette } from '../core/pickers.js'
import { releaseSheet, syncSteps } from '../core/release.js'

const DAY = 86400000
const PAGE = 200
const VIEWS = [
  ['pace', 'Frontier'],
  ['outliers', 'Value'],
  ['stream', 'Speed'],
  ['matrix', 'Arena'],
  ['daily', 'Ranking'],
]
const METRICS = [
  ['intelligence', 'Intelligence Index', v => fixed(v, 1), 'high', 'Intelligence'],
  ['arenaWebdev', 'Arena Code score', v => fmt(v), 'high', 'Arena Code'],
  ['arenaHtml', 'Arena HTML score', v => fmt(v), 'high', 'Arena HTML'],
  ['arenaText', 'Arena Text score', v => fmt(v), 'high', 'Arena Text'],
  ['costPerTask', 'Cost per task', v => fmtCost(v), 'low', 'cost'],
  ['speed', 'Output speed', v => fmt(v) + ' t/s', 'high', 'speed'],
]
const SHORT = Object.fromEntries(METRICS.map(m => [m[0], m[4]]))
const FILTERS = [
  ['all', 'All'],
  ['reasoning', 'Reasoning'],
  ['open', 'Open'],
  ['tracked', 'Tracked'],
  ['new', 'New'],
]
const NONE = {
  all: 'No models were released in these dates',
  reasoning: 'No reasoning models in these dates',
  open: 'No open-weights models in these dates',
  tracked: 'None of your tracked models are here',
  new: 'No new models in the last two weeks',
}
const LENSES = ['Creators', 'Licence', 'Reasoning', 'Sources']
const LIGHTS = [242, 164, 111, 77, 53, 40]
// Skeleton widths, fixed so the loading rows don't jitter between paints.
const SKEL = [
  [128, 70],
  [104, 58],
  [142, 84],
  [96, 62],
  [120, 76],
  [88, 54],
  [134, 66],
  [110, 80],
]

register({
  id: 'leaderboard',
  name: 'Leaderboard',
  icon: 'daily',
  cl: 'tokens leaderboard',
  tags: 'catalog artificial analysis arena lmarena intelligence index frontier pricing new models',
  init(host) {
    let view = clamp(loadData('board.view', 0), 0, VIEWS.length - 1)
    let metric = loadData('board.metric', 'intelligence')
    let filter = loadData('board.filter', 'all')
    let lens = clamp(loadData('board.lens', 0), 0, LENSES.length - 1)
    let sort = { key: 'metric', desc: true }
    let needle = ''
    let releases = []
    let dates = null // [startMs, endMs] of release dates shown
    let shown = []
    let limit = PAGE
    let restOpen = false
    let stale = false

    host.innerHTML =
      tools(seg(FILTERS, filter, 'filter'), btn('add', 'Track model', 'track', 'solid')) +
      `<div class="tk-root grow scroll slim">
       <section class="tk-upper">
         <div class="tk-stats between">
          <div class="tk-head stack">
            <div class="flex tk-tags"><button class="hit tk-metric" data-act="metric"></button><div class="tk-filter flex"></div></div>
            <div class="tk-current flex"><button class="tk-total num" data-act="leader"></button><button class="tk-delta lb-leader" data-act="leader"></button></div>
          </div>
          <div class="tk-views flex" role="group" aria-label="Chart type">
            <i aria-hidden="true"></i>${VIEWS.map(([ic, name], i) => `<button type="button" data-act="view" data-value="${i}" ${tip(name, String(i + 1))}>${icon(ic, 19)}<span>${name}</span></button>`).join('')}
          </div>
         </div>
         <div class="tk-plot grow">
           <canvas aria-label="Model catalog chart" tabindex="0" role="img"></canvas>
           <div class="tk-no-data center stack" hidden></div>
           <div class="tk-tip" hidden></div>
         </div>
         <div class="tk-range">
           <canvas aria-hidden="true"></canvas><div class="tk-band" tabindex="0" role="group" aria-label="Release dates shown"><button type="button" data-side="left" aria-label="Earliest release date"></button><button type="button" data-side="right" aria-label="Latest release date"></button></div>
           <output class="tk-range-tip" hidden></output>
         </div>
       </section>
       <div class="tk-lower grow">
         <section class="tk-table stack">
           <div class="tk-sub flex">
            <span class="hit tk-by lb-title">Models</span><span class="tk-count num"></span><span class="grow"></span>
            <label class="tk-find flex">${icon('search', 15)}<input placeholder="Filter" aria-label="Filter models" spellcheck="false"></label>
           </div>
           <div class="tk-listhead lb-head"></div>
           <div class="tk-rows stack lb-rows"></div>
         </section>
         <section class="tk-analysis stack">
           <div class="tk-sub flex"><button class="hit tk-lens" data-act="lens"></button><span class="grow"></span>${ib('left', 'Previous lens', 'lens-prev', 'sm', 16)}${ib('right', 'Next lens', 'lens-next', 'sm', 16)}</div>
           <div class="tk-visual">
             <div class="tk-wheel"><canvas aria-label="Composition" role="img"></canvas><div class="tk-hub"></div></div>
             <div class="tk-legend"></div>
           </div>
           <p class="lb-credit hint">Data from <a href="https://artificialanalysis.ai" target="_blank" rel="noopener">Artificial Analysis</a> and <a href="https://arena.ai/leaderboard" target="_blank" rel="noopener">Arena</a></p>
         </section>
       </div>
      </div>`
    const readout = $('.tk-total', host)
    const noData = $('.tk-no-data', host)
    const rows = $('.lb-rows', host)
    const find = $('.tk-find input', host)
    const legend = $('.tk-legend', host)
    const hub = $('.tk-hub', host)
    const plot = new Plot($('.tk-plot', host), {
      onClick: hit => {
        const key = hit.point?.key || hit.item?.key
        if (key) openRelease(key)
      },
    })
    const ring = new Ring($('.tk-wheel canvas', host), { onSector: i => hubLabel(i) })
    const brush = new Brush($('.tk-range', host), {
      onChange: ([a, b]) => {
        const axis = brushAxis()
        dates = [axis.first + a * axis.step, Math.min(Date.now(), axis.first + (b + 1) * axis.step - 1)]
        refresh()
      },
      label: (a, b) => {
        const axis = brushAxis()
        return `<b>${fmtMonth(axis.first + a * axis.step)} – ${fmtMonth(axis.first + b * axis.step)}</b>`
      },
    })

    const spec = () => METRICS.find(m => m[0] === metric) || METRICS[0]
    const val = (r, k = metric) => r.summary?.[k] ?? null
    const released = r => (r.releaseDate ? Date.parse(r.releaseDate) : null)
    const running = () => !!store.sync?.running
    const firstLoad = () => !releases.length && running()
    // The score columns the table shows; a row with none of them has nothing to say here.
    const columns = () => [...new Set([metric, 'costPerTask', 'arenaWebdev'])]
    const hasScore = r => columns().some(k => val(r, k) != null)
    const restHint = () => {
      const names = [...new Set(columns().map(k => SHORT[k]))]
      return 'No ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names.at(-1) : names[0]) + ' score'
    }
    const arenaPending = () => running() && store.sync?.steps?.arena?.state === 'running'

    function base() {
      return releases.filter(r => {
        if (filter === 'reasoning' && !r.reasoning) return false
        if (filter === 'open' && r.openWeights !== true) return false
        if (filter === 'tracked' && !r.trackedId) return false
        if (filter === 'new' && !r.isNew) return false
        return true
      })
    }
    function inWindow(r) {
      if (!dates) return true
      const t = released(r)
      return t == null || (t >= dates[0] && t <= dates[1])
    }

    /* ---------- Charts ---------- */

    function point(r, x, y, extra = '') {
      return {
        id: r.key,
        key: r.key,
        x,
        y,
        label: r.name,
        strong: !!r.trackedId,
        click: true,
        tip: tipHtml(`${r.creator || 'Unknown'}${r.releaseDate ? ' · ' + fmtDay(r.releaseDate) : ''}`, r.name, extra),
      }
    }
    function buildView() {
      const list = shown
      const [m, name, format, better] = spec()
      const kind = VIEWS[view][0]
      // With nothing to show, the overlay above the chart says why (one message, not two).
      const quiet = !list.length
      if (kind === 'pace') {
        const pts = list.filter(r => val(r) != null && released(r)).map(r => point(r, released(r), val(r), `${name}: ${format(val(r))}`))
        return scatterView({
          points: pts,
          xLabel: monthTick,
          xDates: true,
          yLabel: v => (m === 'costPerTask' ? fmtCost(v) : small(v)),
          yLog: m === 'costPerTask',
          frontier: better === 'high',
          labels: 7,
          xTitle: 'Release date',
          yTitle: name,
          emptyText: quiet ? '' : 'No models with this score in the selected dates',
        })
      }
      if (kind === 'outliers') {
        const pts = list
          .filter(r => val(r, 'costPerTask') > 0 && val(r, 'intelligence') != null)
          .map(r => point(r, val(r, 'costPerTask'), val(r, 'intelligence'), `Intelligence ${fixed(val(r, 'intelligence'), 1)} · ${fmtCost(val(r, 'costPerTask'))} per task`))
        return scatterView({ points: pts, xLog: true, xLabel: v => fmtCost(v), yLabel: v => fmt(v), frontier: true, frontierFlip: true, labels: 7, xTitle: 'Cost per task', yTitle: 'Intelligence', emptyText: quiet ? '' : 'No cost data in the selected dates' })
      }
      if (kind === 'stream') {
        const pts = list
          .filter(r => val(r, 'speed') > 0 && val(r, 'intelligence') != null)
          .map(r => point(r, val(r, 'speed'), val(r, 'intelligence'), `Intelligence ${fixed(val(r, 'intelligence'), 1)} · ${fmt(val(r, 'speed'))} tokens/s`))
        return scatterView({ points: pts, xLog: true, xLabel: v => fmt(v), yLabel: v => fmt(v), frontier: true, frontierFlip: true, labels: 7, xTitle: 'Output tokens per second', yTitle: 'Intelligence', emptyText: quiet ? '' : 'No speed data in the selected dates' })
      }
      if (kind === 'matrix') {
        const pts = list
          .filter(r => val(r, 'arenaText') != null && val(r, 'arenaWebdev') != null)
          .map(r => point(r, val(r, 'arenaText'), val(r, 'arenaWebdev'), `Text ${fmt(val(r, 'arenaText'))} · Code ${fmt(val(r, 'arenaWebdev'))}`))
        return scatterView({ points: pts, xLabel: v => fmt(v), yLabel: v => fmt(v), labels: 8, xTitle: 'Arena Text', yTitle: 'Arena Code', emptyText: quiet ? '' : 'No models with both Arena scores in the selected dates' })
      }
      const ranked = list
        .filter(r => val(r) != null)
        .sort((a, b) => (better === 'low' ? val(a) - val(b) : val(b) - val(a)))
        .slice(0, 40)
      return rankView({
        items: ranked.map(r => ({ id: r.key, key: r.key, label: r.name, value: better === 'low' ? 1 / val(r) : val(r), raw: val(r), strong: !!r.trackedId, click: true, tip: tipHtml(r.creator || '', r.name, `${name}: ${format(val(r))}`) })),
        valueLabel: v => format(better === 'low' ? 1 / v : v),
        emptyText: quiet ? '' : 'No models with this score',
      })
    }

    /* ---------- Header, brush, table, ring ---------- */

    function paintHead(duration = 530) {
      const [, name, format, better] = spec()
      set($('.tk-metric', host), esc(name) + icon('down', 14))
      const lead = $('.lb-leader', host)
      if (firstLoad()) {
        // Matches the final layout: a big number and the leader's name.
        readout._value = undefined
        set(readout, '<span class="bb-skel lb-skel-total" aria-hidden="true"></span>')
        set(lead, '<span class="bb-skel text lb-skel-leader" aria-hidden="true"></span>')
        lead.hidden = false
        lead.dataset.key = ''
      } else {
        const leader = shown.filter(r => val(r) != null).sort((a, b) => (better === 'low' ? val(a) - val(b) : val(b) - val(a)))[0]
        odometer(readout, leader ? format(val(leader)) : '—', duration, String, lead)
        lead.textContent = leader ? leader.name : ''
        lead.dataset.key = leader?.key || ''
        lead.hidden = !leader
      }
      set(
        $('.tk-filter', host),
        dates ? `<button type="button" class="tk-tag flex" data-act="unwindow" ${describe('Show every release date')}><span class="clip">${esc(fmtMonth(dates[0]))} – ${esc(fmtMonth(dates[1]))}</span>${icon('close', 13, 2)}</button>` : ''
      )
      paintSwitcher($('.tk-views', host), view, duration === 0)
    }
    function brushAxis() {
      const times = releases.map(released).filter(Boolean)
      const today = Date.now()
      const first = times.length ? Math.min(...times) : today - 365 * DAY
      const start = new Date(first)
      const firstMonth = +new Date(start.getFullYear(), start.getMonth(), 1)
      const step = 30.44 * DAY
      const count = Math.max(1, Math.ceil((today - firstMonth) / step))
      return { first: firstMonth, step, count }
    }
    function paintBrush() {
      const { first, step, count } = brushAxis()
      const values = new Array(count).fill(0)
      for (const r of base()) {
        const t = released(r)
        if (!t) continue
        const i = Math.floor((t - first) / step)
        if (i >= 0 && i < count) values[i]++
      }
      const span = dates ? [clamp(Math.floor((dates[0] - first) / step), 0, count - 1), clamp(Math.floor((dates[1] - first) / step), 0, count - 1)] : [0, count - 1]
      brush.set(values, span)
    }

    function row(r, m, format, top) {
      const code = val(r, 'arenaWebdev')
      return `<button type="button" class="tk-row lb-row" data-act="open-row" data-value="${esc(r.key)}" data-keyed="${esc(r.key)}">
          <span class="tk-name flex"><i style="background:${r.trackedId ? '#efefef' : '#4a4a4a'}"></i><span class="stack lb-name"><span class="clip">${esc(r.name)}${r.isNew ? '<em class="bb-new">New</em>' : ''}</span><small class="clip">${esc(r.creator || '')}${r.variants.length > 1 ? ` · ${r.variants.length} levels` : ''}</small></span></span>
          <span class="num lb-date">${r.releaseDate ? esc(fmtDay(r.releaseDate)) : '<span class="lb-none">—</span>'}</span>
          <span class="lb-metric">${val(r) != null ? `<i><u style="transform:scaleX(${m === 'costPerTask' ? 1 : clamp(val(r) / top)})"></u></i><b class="num">${esc(format(val(r)))}</b>` : '<b class="num lb-none">—</b>'}</span>
          <span class="num">${val(r, 'costPerTask') != null ? esc(fmtCost(val(r, 'costPerTask'))) : '<span class="lb-none">—</span>'}</span>
          <span class="num">${code != null ? fmt(code) : arenaPending() ? '<span class="bb-skel line lb-skel-cell" aria-hidden="true"></span>' : '<span class="lb-none">—</span>'}</span>
          <span class="lb-act" data-track="${esc(r.key)}" ${tip(r.trackedId ? 'Tracked. Open model' : 'Track this model')}>${icon(r.trackedId ? 'check' : 'add', 15)}</span>
        </button>`
    }
    const skeletonRows = () =>
      SKEL.map(
        ([a, b], i) => `<div class="tk-row lb-row lb-skel-row" aria-hidden="true" style="--i:${i}">
          <span class="tk-name flex"><i></i><span class="stack lb-name"><span class="bb-skel text" style="width:${a}px"></span><small class="bb-skel line" style="width:${b}px"></small></span></span>
          <span class="bb-skel line" style="width:38px"></span>
          <span class="lb-metric"><i></i><b class="bb-skel line" style="width:30px"></b></span>
          <span class="bb-skel line" style="width:${40 + (i % 3) * 4}px"></span>
          <span class="bb-skel line" style="width:36px"></span>
          <span></span>
        </div>`
      ).join('')

    function paintTable(animate = false) {
      const [m, name, format] = spec()
      const handle = (k, l) =>
        `<button type="button" class="hit" data-act="sort" data-value="${k}" ${sort.key === k ? 'aria-pressed="true"' : ''}>${l}${sort.key === k ? icon(sort.desc ? 'down' : 'up', 12) : ''}</button>`
      set($('.lb-head', host), handle('name', 'Model') + handle('date', 'Released') + handle('metric', esc(SHORT[m] === 'cost' ? 'Cost' : SHORT[m] === 'speed' ? 'Speed' : SHORT[m])) + handle('costPerTask', 'Cost per task') + handle('arenaWebdev', 'Arena Code') + '<span></span>')
      if (!releases.length) {
        $('.tk-count', host).textContent = ''
        set(rows, firstLoad() ? skeletonRows() : '')
        return
      }
      const q = needle.trim().toLowerCase()
      const list = shown
        .filter(r => !q || (r.name + ' ' + r.creator + ' ' + r.variants.map(v => v.name).join(' ')).toLowerCase().includes(q))
        .sort((a, b) => {
          const dir = sort.desc ? -1 : 1
          if (sort.key === 'name') return -dir * a.name.localeCompare(b.name)
          if (sort.key === 'date') return dir * ((released(a) || 0) - (released(b) || 0))
          const k = sort.key === 'metric' ? m : sort.key
          const av = val(a, k)
          const bv = val(b, k)
          // Rows without this score keep a useful order: by Arena Code, then cost.
          if (av == null && bv == null) return (val(b, 'arenaWebdev') ?? -1) - (val(a, 'arenaWebdev') ?? -1) || (val(a, 'costPerTask') ?? Infinity) - (val(b, 'costPerTask') ?? Infinity)
          if (av == null) return 1
          if (bv == null) return -1
          const low = k === 'costPerTask'
          return (low ? -dir : dir) * (av - bv)
        })
      // Rows without any score in these columns collapse into one row at the
      // end, unless you are searching or sorting by name or date.
      const collapse = !q && sort.key !== 'name' && sort.key !== 'date'
      const main = collapse ? list.filter(hasScore) : list
      const rest = collapse ? list.filter(r => !hasScore(r)) : []
      $('.tk-count', host).textContent = fmt(list.length)
      const before = animate ? positionMap(rows) : null
      const top = Math.max(1, ...main.map(r => val(r) || 0))
      const out = main.slice(0, limit).map(r => row(r, m, format, top))
      if (main.length > limit) out.push(`<div class="tk-pager center">${btn('down', `Show ${fmt(Math.min(PAGE, main.length - limit))} more`, 'more-rows', 'subtle sm')}</div>`)
      else if (rest.length) {
        out.push(`<button type="button" class="tk-row lb-rest" data-act="rest" aria-expanded="${restOpen}">
          <span class="tk-name flex"><i></i><span class="stack lb-name"><span class="clip">${fmt(rest.length)} model${rest.length === 1 ? '' : 's'} without benchmark data</span><small class="clip">${esc(restHint())}</small></span></span>
          <span class="lb-rest-toggle">${restOpen ? 'Hide' : 'Show'}${icon(restOpen ? 'up' : 'down', 14)}</span>
        </button>`)
        if (restOpen) {
          const room = Math.max(PAGE, limit - main.length)
          out.push(...rest.slice(0, room).map(r => row(r, m, format, top)))
          if (rest.length > room) out.push(`<div class="tk-pager center">${btn('down', `Show ${fmt(Math.min(PAGE, rest.length - room))} more`, 'more-rows', 'subtle sm')}</div>`)
        }
      }
      set(rows, out.join('') || (shown.length ? `<div class="lb-table-empty">${empty(`No models match “${needle.trim().slice(0, 40)}”`, '', btn('close', 'Clear filter', 'clear-find', 'line sm'))}</div>` : ''))
      if (before) reorder(rows, before, 360)
    }

    let parts = []
    function lensParts() {
      const list = shown
      const tally = (fn, labelOf = k => k) => {
        const map = new Map()
        for (const r of list) {
          const k = fn(r)
          if (k == null) continue
          map.set(k, (map.get(k) || 0) + 1)
        }
        return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: labelOf(k), value: n }))
      }
      let p
      if (lens === 0) {
        const topList = [...list].filter(r => val(r, 'intelligence') != null).sort((a, b) => val(b, 'intelligence') - val(a, 'intelligence')).slice(0, 40)
        const map = new Map()
        for (const r of topList) map.set(r.creator || 'Unknown', (map.get(r.creator || 'Unknown') || 0) + 1)
        p = [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: k, value: n }))
        if (p.length > 5) p = [...p.slice(0, 4), { key: '*', label: 'Others', value: sum(p.slice(4).map(x => x.value)) }]
      } else if (lens === 1) p = tally(r => (r.openWeights === true ? 'open' : r.openWeights === false ? 'closed' : null), k => (k === 'open' ? 'Open weights' : 'Proprietary'))
      else if (lens === 2) p = tally(r => (r.reasoning ? 'yes' : 'no'), k => (k === 'yes' ? 'Reasoning' : 'Standard'))
      else p = tally(r => r.sources.join('+'), k => ({ aa: 'Artificial Analysis only', arena: 'Arena only', 'aa+arena': 'Both sources' })[k] || k)
      return p.slice(0, 6).map((x, i) => ({ ...x, light: LIGHTS[i] }))
    }
    function hubLabel(i = -1) {
      const total = sum(parts.map(p => p.value))
      if (!total) return set(hub, firstLoad() ? `<span>Loading</span>` : `<b>—</b><span>No models</span>`)
      const p = parts[i >= 0 ? i : 0]
      set(hub, `<b>${percent(p.value / total, 0)}</b><span>${esc(lens === 0 ? p.label + ', top 40' : p.label)}</span>`)
      for (const el of $$('[data-part-index]', legend)) el.classList.toggle('active', +el.dataset.partIndex === i)
    }
    function paintLens(duration = 620) {
      parts = lensParts()
      set($('.tk-lens', host), esc(LENSES[lens]) + icon('down', 14))
      set(
        legend,
        parts.map((p, i) => `<div class="tk-legend-row flex" data-part-index="${i}"><i style="background:rgb(${p.light},${p.light},${p.light})"></i><span class="grow clip">${esc(p.label)}</span><span class="num">${fmt(p.value)}</span></div>`).join('') ||
          (firstLoad()
            ? [74, 58, 66, 50, 44].map(w => `<div class="tk-legend-row flex" aria-hidden="true"><i></i><span class="grow"><span class="bb-skel line" style="width:${w}px"></span></span><span class="bb-skel line" style="width:14px"></span></div>`).join('')
            : '')
      )
      if (duration && !motion.still)
        [...legend.children].forEach((n, i) => move(n, [{ clipPath: 'inset(0 100% 0 0 round 4px)' }, { clipPath: 'inset(0 0% 0 0 round 4px)' }], Math.min(duration * 0.6, 295), curves.ease, i * 22))
      ring.set(parts.map(p => ({ value: p.value, light: p.light })), duration)
      hubLabel()
    }
    legend.addEventListener('pointerover', e => {
      const b = e.target.closest('[data-part-index]')
      if (b) ring.select(+b.dataset.partIndex)
    })
    legend.addEventListener('pointerleave', () => ring.select(-1))

    /* ---------- Sync status ---------- */

    const problems = (s = store.sync || {}) =>
      !s.running && (s.last?.status === 'partial' || s.last?.status === 'failed') ? (s.last.message || '').split('\n').map(l => l.trim()).filter(Boolean) : []

    function paintContext() {
      const slot = $('.bar-context', host)
      if (!slot) return
      const s = store.sync || {}
      const st = s.steps
      const text = s.running
        ? st?.aa?.state === 'running' || !st
          ? `Checking ${s.phase || 'sources'}…`
          : `Checking Arena · ${st.arena?.boards ?? 0} of ${st.arena?.total ?? 4}`
        : s.lastSuccessAt
          ? 'Checked ' + relTime(s.lastSuccessAt).toLowerCase()
          : 'Catalog not loaded yet'
      const issues = problems(s)
      set(
        slot,
        `<button type="button" class="hit context-btn lb-sync${issues.length ? ' has-issues' : ''}" aria-haspopup="true" ${issues.length ? describe('The last check had problems') : ''}>${s.running ? '<span class="bb-spin"></span>' : icon(issues.length ? 'alert' : 'reset', 16)}<span class="clip num">${esc(text)}</span>${icon('down', 14, 2)}</button>`
      )
      $('.lb-sync-btn', host)?.classList.toggle('is-busy', !!s.running)
      $('.context-btn', slot).onclick = e => {
        const now = store.sync || {}
        const found = problems(now)
        const items = []
        if (found.length) {
          items.push(now.last.status === 'failed' ? 'The last check failed' : 'The last check was incomplete')
          for (const line of found.slice(0, 3)) items.push(rowItem('alert', line, sources))
          items.push(null)
        }
        items.push(
          rowItem('reset', 'Check for new models', sync, { disabled: now.running }),
          rowItem('trace', 'Sources and sync history', sources),
          rowItem('settings', 'Artificial Analysis API key…', settings)
        )
        menu(e.currentTarget, items, found.length ? { width: 360 } : {})
      }
    }

    /* One message for an empty chart area: first load, not loaded, or filtered out. */
    function paintEmpty() {
      const s = store.sync || {}
      const none = !releases.length
      const filteredOut = !none && !shown.length
      host.classList.toggle('lb-loading', none && !!s.running)
      host.classList.toggle('lb-void', none && !s.running)
      host.classList.toggle('lb-filtered', filteredOut)
      noData.hidden = !none && !filteredOut
      if (noData.hidden) return set(noData, '')
      if (filteredOut) {
        const action = dates ? btn('calendar', 'Show every release date', 'unwindow', 'line sm') : btn('reset', 'Show all models', 'filter-all', 'line sm')
        return set(noData, `<div class="lb-first"><b>${esc(NONE[filter] || NONE.all)}</b>${action}</div>`)
      }
      if (s.running)
        return set(
          noData,
          `<div class="lb-first" aria-live="polite"><b>Loading the model catalog</b><span>This happens once. After that, it updates when you search for a model or check for new ones.</span>${syncSteps(s)}</div>`
        )
      const failed = s.last?.status === 'failed'
      set(
        noData,
        `<div class="lb-first">${icon('daily', 26)}<b>Catalog not loaded yet</b><span>${
          failed ? 'Couldn’t reach Artificial Analysis or Arena. Check the connection, then try again.' : 'Load the models Artificial Analysis and Arena know about, with their scores and prices.'
        }</span>${btn('reset', 'Load now', 'sync', 'line sm')}</div>`
      )
    }

    function refresh({ entrance = true } = {}) {
      shown = base().filter(inWindow)
      paintHead(entrance ? 530 : 0)
      paintEmpty()
      plot.show(buildView(), { entrance, duration: 680 })
      paintBrush()
      paintTable(entrance)
      paintLens(entrance ? 620 : 0)
      paintContext()
    }

    async function load(force = false) {
      const had = releases.length > 0
      try {
        const data = await loadCatalog(force)
        releases = data.releases
        if (data.syncing) store.sync = { ...data.sync, running: true }
      } catch (err) {
        toast(err.message)
      }
      stale = false
      // Later passes of a first load fill in quietly; only the first rows animate in.
      refresh({ entrance: !had || !force })
    }
    // A first load publishes Artificial Analysis, then each Arena board.
    const reloadSoon = debounce(() => {
      if (!host.isConnected) return
      if (host.hidden) stale = true
      else load(true)
    }, 450)

    async function sync() {
      if (running()) return
      try {
        store.sync = { ...(await startSync()), running: true }
        paintContext()
        if (!releases.length) refresh({ entrance: false })
      } catch (err) {
        toast(err.message)
      }
    }

    async function sources() {
      let data
      try {
        data = await api.get('/api/sync')
      } catch (err) {
        return toast(err.message)
      }
      dialog({
        title: 'Sources',
        width: 620,
        body: `<div class="lb-sources">
          <div class="lb-source"><b>Artificial Analysis</b><span>${data.hasKey ? 'Official Data API with your key' : 'Public leaderboard pages (add a free API key in Settings for the official API)'} · ${fmt(data.counts.aa)} model variants</span></div>
          <div class="lb-source"><b>Arena</b><span>Leaderboard dataset lmarena-ai/leaderboard-dataset on Hugging Face (CC BY 4.0): Text, Code, HTML and Vision · ${fmt(data.counts.arena)} entries</span></div>
          <p class="hint small">Bob's Bench checks for new models when you search and the catalog is older than your interval in Settings, or when you ask. It never checks on page load.</p>
          <h3>Recent checks</h3>
          <div class="lb-log">${data.log
            .map(
              l => `<div class="lb-log-row"><span class="num">${esc(fmtDay(l.started_at))}, ${esc(fmtDate(l.started_at, { hour: 'numeric', minute: '2-digit' }))}</span><span class="${l.status === 'ok' ? '' : 'bright'}">${esc({ ok: 'Up to date', partial: 'Partly updated', failed: 'Failed', running: 'Running' }[l.status] || l.status)}</span><span class="hint">${l.added ? `${l.added} new` : ''}${l.aa_mode ? ' · ' + esc(l.aa_mode) : ''}</span>${l.message ? `<small>${esc(l.message)}</small>` : ''}${l.new_keys?.length ? `<small>New: ${esc(l.new_keys.slice(0, 12).join(', '))}</small>` : ''}</div>`
            )
            .join('') || '<p class="hint">No checks yet.</p>'}</div>
        </div>`,
      })
    }

    function openRelease(key) {
      const r = releases.find(x => x.key === key)
      if (r?.trackedId && store.models.has(r.trackedId)) return workspace('models', r.trackedId)
      releaseSheet(key, { onTrack: m => workspace('models', m.id) })
    }

    function setFilter(v) {
      if (v === filter) return
      filter = v
      select(host, 'filter', v)
      saveData('board.filter', v)
      limit = PAGE
      refresh()
    }

    events(host, {
      view: (b, v) => {
        if (+v === view) return
        view = +v
        saveData('board.view', view)
        paintSwitcher($('.tk-views', host), view)
        plot.show(buildView())
      },
      filter: (b, v) => setFilter(v),
      'filter-all': () => setFilter('all'),
      metric: b =>
        menu(
          b,
          METRICS.map(([v, l]) =>
            rowItem(
              '',
              l,
              () => {
                metric = v
                saveData('board.metric', v)
                sort = { key: 'metric', desc: true }
                refresh()
              },
              { active: metric === v }
            )
          )
        ),
      leader: () => {
        const key = $('.lb-leader', host).dataset.key
        if (key) openRelease(key)
      },
      unwindow: () => {
        dates = null
        refresh()
      },
      sort: (b, v) => {
        sort = sort.key === v ? { key: v, desc: !sort.desc } : { key: v, desc: v !== 'name' }
        paintTable(true)
      },
      'open-row': async (b, v, e) => {
        const r = releases.find(x => x.key === v)
        if (!r) return
        if (e.target.closest('[data-track]') && !r.trackedId) {
          try {
            const m = await trackRelease(r)
            r.trackedId = m.id
            toast('Tracking ' + m.name, 'Open', () => workspace('models', m.id))
            paintTable()
          } catch (err) {
            toast(err.message)
          }
          return
        }
        openRelease(v)
      },
      rest: b => {
        restOpen = !restOpen
        paintTable()
        const toggle = $('.lb-rest', rows)
        if (!restOpen || !toggle) return
        let el = toggle.nextElementSibling
        for (let i = 0; el && i < 14; i++, el = el.nextElementSibling) enterEl(el, 220, 6, i * 24)
      },
      'more-rows': () => {
        limit += PAGE
        paintTable()
      },
      'clear-find': () => {
        needle = find.value = ''
        paintTable(true)
      },
      lens: b => menu(b, LENSES.map((l, i) => rowItem('', l, () => switchLens(i), { active: lens === i }))),
      'lens-prev': () => switchLens(lens - 1),
      'lens-next': () => switchLens(lens + 1),
      sync: () => sync(),
      track: b => catalogPalette({ origin: b, onPick: m => workspace('models', m.id) }),
    })
    function switchLens(i) {
      lens = (i + LENSES.length) % LENSES.length
      saveData('board.lens', lens)
      paintLens(680)
    }
    find.addEventListener('input', () => {
      needle = find.value
      limit = PAGE
      paintTable(true)
    })

    store.on('sync', s => {
      if (!host.isConnected) return
      paintContext()
      if (!releases.length) {
        paintEmpty()
        if (s.running) paintTable()
      } else if (arenaPending() !== !!$('.lb-skel-cell', rows)) paintTable()
      if (!s.running) load(true)
    })
    store.on('catalog', () => {
      if (running()) reloadSoon()
    })
    store.on('models', () => {
      if (!host.isConnected || !releases.length) return
      const tracked = new Map([...store.models.values()].map(m => [m.releaseKey, m.id]))
      for (const r of releases) r.trackedId = tracked.get(r.key) || null
      if (!host.hidden) paintTable()
    })

    let loaded = false
    return {
      enter() {
        if (!loaded || stale) {
          loaded = true
          load(stale)
        } else refresh()
      },
      resize() {
        plot.draw()
        ring.draw()
        brush.draw()
        paintSwitcher($('.tk-views', host), view, true)
      },
      keys: [['Chart type', '1 – 5']],
      commands: () => [
        { label: 'Check for new models', icon: 'reset', run: sync },
        { label: 'Sources and sync history', icon: 'trace', run: sources },
        ...VIEWS.map(([ic, name], i) => ({ label: name + ' chart', icon: ic, key: String(i + 1), run: () => $(`[data-act=view][data-value="${i}"]`, host).click() })),
      ],
      key(e, key) {
        if (/^[1-5]$/.test(key)) {
          e.preventDefault()
          $(`[data-act=view][data-value="${+key - 1}"]`, host)?.click()
        }
      },
    }
  },
})
