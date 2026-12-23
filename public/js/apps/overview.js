// Overview: your bench at a glance, built like Ply's Tokens workspace.
import { $, $$, esc, set, loadData, saveData, avg, sum, clamp, saveBlob, modKey } from '../core/util.js'
import { move, curves, reorder, positionMap, motion, timed } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, seg, tools, sep, contextBtn, menu, rowItem, toast, describe, empty, events, select, copyText } from '../core/ui.js'
import { register, workspace } from '../core/shell.js'
import { store, runList, promptList, primary } from '../core/store.js'
import { Plot, Ring, Brush, ridgeView, heatView, barsView, scatterView, sparkline, odometer, paintSwitcher, tipHtml } from '../core/charts.js'
import { fmt, fmtScore, fmtAvg, fmtCost, fmtDuration, fmtDay, fmtMonth, fmtDate, effortLabel, percent, monthTick, clock } from '../core/format.js'
import { addResult } from '../core/addResult.js'
import { openResult } from '../core/viewer.js'
import { startTimer, timerState, elapsed, onTimer } from '../core/timer.js'

const DAY = 86400000
const VIEWS = [
  ['matrix', 'Heatmap'],
  ['ridge', 'Terrain'],
  ['daily', 'Timeline'],
  ['pace', 'Progress'],
  ['outliers', 'Value'],
]
// Before the heatmap came first, the chart was stored as an index in this order.
const OLD_ORDER = ['ridge', 'matrix', 'daily', 'pace', 'outliers']
const RANGES = [
  ['3m', '3M', 91],
  ['6m', '6M', 182],
  ['1y', '1Y', 365],
  ['all', 'All', 0],
]
const METRICS = [
  ['avg', 'Average score'],
  ['best', 'Best score'],
  ['count', 'Results'],
  ['time', 'Time spent'],
  ['cost', 'Money spent'],
]
const GROUPS = [
  ['model', 'Models'],
  ['prompt', 'Prompts'],
  ['reasoning', 'Reasoning'],
  ['interface', 'Where it ran'],
]
const LENSES = ['Reasoning', 'Scores', 'Outcome', 'Where it ran']
const LIGHTS = [242, 164, 111, 77, 53, 40]
const ACCEPT = '.html,.htm,.svg,image/*,video/*,.txt,.md,.json'

const t = r => Date.parse(r.runAt)
const dayStart = ms => {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return +d
}
const modelName = id => store.models.get(id)?.name || 'Unknown model'
const promptName = id => store.prompts.get(id)?.title || 'Prompt'
// Ids come back from data attributes as strings; the store keys them as the API sent them.
const promptKey = v => [...store.prompts.keys()].find(k => String(k) === String(v)) ?? null
const blank = () => ({ cursor: 'default', draw() {}, hit: () => null })

// Show everything while the bench spans a year or less, else the last year.
function fitRange() {
  const all = runList()
  if (!all.length) return 'all'
  return Date.now() - Math.min(...all.map(t)) <= 366 * DAY ? 'all' : '1y'
}
function storedView() {
  // The old default (Terrain at index 0) was never a choice, so it gets the new default.
  const old = loadData('overview.view', 0)
  const kind = loadData('overview.chart', null) ?? (old ? OLD_ORDER[old] : 'matrix')
  return Math.max(0, VIEWS.findIndex(v => v[0] === kind))
}

register({
  id: 'overview',
  name: 'Overview',
  icon: 'insights',
  cl: 'tokens overview',
  tags: 'dashboard charts statistics scores trends history heatmap',
  init(host) {
    let view = store.runs.size <= 2 ? 0 : storedView()
    let range = loadData('overview.period', null) ?? fitRange()
    let metric = loadData('overview.metric', 'avg')
    let group = loadData('overview.group', 'model')
    let lens = clamp(loadData('overview.lens', 0), 0, LENSES.length - 1)
    let filters = []
    let needle = ''
    let sort = { key: 'value', desc: true }
    let end = dayStart(Date.now()) + DAY - 1
    let customStart = null
    let facts = null
    let first = null // no results at all: the onboarding hero replaces the dashboard
    let copiedId = null // the starter prompt copied from the hero, even with the timer off
    let armed = null // the untested heatmap cell whose prompt was copied

    host.innerHTML =
      tools(
        seg(RANGES.map(([v, l]) => [v, l]), range, 'range') + sep + ib('transfers', 'Export results as CSV', 'export'),
        btn('upload', 'Add result', 'add', 'solid', 'data-tip="Add a result" data-key="N"'),
        `<div class="tk-period row">${ib('left', 'Previous period', 'prev', 'sm', 16, '', '←')}<button class="hit tk-dates num" data-act="dates"></button>${ib('right', 'Next period', 'next', 'sm', 16, '', '→')}</div>`
      ) +
      `<div class="tk-root grow scroll slim">
       <section class="ov-hero" aria-labelledby="ov-hero-title" hidden>
         <div class="ov-hero-in">
           <div class="ov-hero-head">
             <h1 id="ov-hero-title">Start your bench</h1>
             <p>Score what different models build from the same prompt.</p>
           </div>
           <ol class="ov-steps">
             <li class="ov-step" data-step="copy">
               <i class="ov-mark" aria-hidden="true"></i>
               <div class="ov-step-body">
                 <div class="ov-step-head"><b>Copy a prompt</b><span class="ov-step-note"></span></div>
                 <div class="ov-chips" role="group" aria-label="Starter prompts"></div>
               </div>
             </li>
             <li class="ov-step" data-step="run">
               <i class="ov-mark" aria-hidden="true"></i>
               <div class="ov-step-body">
                 <div class="ov-step-head"><b>Run it in any model</b><span class="ov-step-note">Paste it into any chat app or API and wait for the answer.</span></div>
               </div>
             </li>
             <li class="ov-step" data-step="drop">
               <i class="ov-mark" aria-hidden="true"></i>
               <div class="ov-step-body">
                 <div class="ov-step-head"><b>Drop the output here</b><span class="ov-step-note">Then give it a score.</span></div>
                 <button type="button" class="bb-ghost ov-drop" data-act="choose">${icon('upload', 22)}<b></b><span></span></button>
               </div>
             </li>
           </ol>
         </div>
       </section>
       <section class="tk-upper">
         <div class="tk-stats">
          <div class="tk-head stack">
            <div class="flex tk-tags"><button class="hit tk-metric" data-act="metric"></button><div class="tk-filter flex"></div></div>
            <div class="tk-current flex"><button class="tk-total num" data-act="metric"></button><button class="tk-delta num" data-act="delta"></button></div>
          </div>
          <div class="bb-kpis ov-kpis">${[0, 1, 2, 3].map(() => '<div class="bb-kpi" hidden><span></span><b class="tnum"></b></div>').join('')}</div>
          <div class="tk-views flex" role="group" aria-label="Chart type" data-ui="Chart controls">
            <i aria-hidden="true"></i>${VIEWS.map(([ic, name], i) => `<button type="button" data-act="view" data-value="${i}" aria-label="${name}" data-tip="${name}" data-key="${i + 1}">${icon(ic, 19)}<span>${name}</span></button>`).join('')}
          </div>
         </div>
         <div class="tk-plot grow">
           <canvas aria-label="Results chart" tabindex="0" role="img"></canvas>
           <div class="tk-no-data center stack" hidden></div>
           <div class="ov-nudge" hidden></div>
           <div class="tk-tip" hidden></div>
           <div class="tk-chart-key flex" hidden></div>
         </div>
         <div class="tk-range">
           <canvas aria-hidden="true"></canvas><div class="tk-band" tabindex="0" role="group" aria-label="Selected period"><button type="button" data-side="left" aria-label="Adjust start date"></button><button type="button" data-side="right" aria-label="Adjust end date"></button></div>
           <output class="tk-range-tip" hidden></output>
         </div>
       </section>
       <div class="tk-lower grow">
         <section class="tk-table stack">
           <div class="tk-sub flex">
            <button class="hit tk-by" data-act="group"></button><span class="tk-count num"></span><span class="grow"></span>
            <label class="tk-find flex">${icon('search', 15)}<input placeholder="Filter" aria-label="Filter rows" spellcheck="false"></label>
           </div>
           <div class="tk-listhead"></div>
           <div class="tk-rows stack"></div>
         </section>
         <section class="tk-analysis stack">
           <div class="tk-sub flex"><button class="hit tk-lens" data-act="lens"></button><span class="grow"></span>${ib('left', 'Previous lens', 'lens-prev', 'sm', 16)}${ib('right', 'Next lens', 'lens-next', 'sm', 16)}</div>
           <div class="tk-visual">
             <div class="tk-wheel"><canvas aria-label="Composition" role="img"></canvas><div class="tk-hub"></div></div>
             <div class="tk-legend"></div>
           </div>
         </section>
       </div>
      </div>`

    const hero = $('.ov-hero', host)
    const upper = $('.tk-upper', host)
    const lower = $('.tk-lower', host)
    const plotHost = $('.tk-plot', host)
    const noData = $('.tk-no-data', host)
    const nudge = $('.ov-nudge', host)
    const readout = $('.tk-total', host)
    const kpis = $('.ov-kpis', host)
    const rows = $('.tk-rows', host)
    const find = $('.tk-find input', host)
    const legend = $('.tk-legend', host)
    const hub = $('.tk-hub', host)
    const plot = new Plot(plotHost, {
      onClick: hit => {
        if (hit.copy) return copyCell(hit.copy)
        if (hit.add) return addResult(hit.add)
        if (hit.runId) return openResult(hit.runId, hit.ids)
        if (hit.filter) addFilter(hit.filter)
      },
    })
    const ring = new Ring($('.tk-wheel canvas', host), { onSector: i => hubLabel(i) })
    const brush = new Brush($('.tk-range', host), {
      onChange: ([a, b]) => {
        const { first, step } = brushAxis()
        customStart = first + a * step
        end = Math.min(first + (b + 1) * step - 1, dayStart(Date.now()) + DAY - 1)
        range = 'custom'
        select(host, 'range', '')
        refresh()
      },
      label: (a, b) => {
        const { first, step } = brushAxis()
        return `<b>${fmtDay(first + a * step)} – ${fmtDay(first + (b + 1) * step - DAY)}</b>`
      },
    })

    /* ---------- Data ---------- */

    function period() {
      const spec = RANGES.find(r => r[0] === range)
      const all = runList()
      const firstRun = all.length ? dayStart(Math.min(...all.map(t))) : dayStart(Date.now()) - 29 * DAY
      if (range === 'custom' && customStart != null) return { start: customStart, end }
      if (!spec || !spec[2]) return { start: Math.min(firstRun, dayStart(Date.now()) - 29 * DAY), end: dayStart(Date.now()) + DAY - 1 }
      return { start: end - spec[2] * DAY + 1, end }
    }
    function matches(r, f) {
      if (f.kind === 'model') return r.modelId === f.value
      if (f.kind === 'prompt') return r.promptId === f.value
      if (f.kind === 'reasoning') return (r.reasoning || '') === f.value
      if (f.kind === 'interface') return (r.interface || '') === f.value
      if (f.kind === 'status') return r.status === f.value
      return true
    }
    function compute() {
      const { start, end: stop } = period()
      const len = stop - start + 1
      const base = runList().filter(r => filters.every(f => matches(r, f)))
      const cur = base.filter(r => t(r) >= start && t(r) <= stop)
      const prev = base.filter(r => t(r) >= start - len && t(r) < start)
      facts = { start, stop, len, base, cur, prev }
      return facts
    }
    function metricValue(runs, m = metric) {
      const scored = runs.filter(r => r.score != null).map(r => r.score)
      if (m === 'avg') return scored.length ? Math.round(avg(scored) * 10) / 10 : null
      if (m === 'best') return scored.length ? Math.max(...scored) : null
      if (m === 'count') return runs.length
      if (m === 'time') return sum(runs.map(r => r.durationS || 0))
      if (m === 'cost') return sum(runs.map(r => r.costUsd || 0))
    }
    const formatMetric = (v, m = metric) =>
      v == null ? '—' : m === 'avg' || m === 'best' ? v.toFixed(1) : m === 'count' ? fmt(v) : m === 'time' ? fmtDuration(v) : fmtCost(v)
    function deltaText() {
      const a = metricValue(facts.cur)
      const b = metricValue(facts.prev)
      if (a == null || b == null || !facts.prev.length) return ''
      if (metric === 'avg' || metric === 'best') {
        const d = Math.round((a - b) * 10) / 10
        return (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d).toFixed(1)
      }
      if (!b) return ''
      const p = (a - b) / b
      return (p > 0 ? '+' : p < 0 ? '−' : '±') + Math.abs(p * 100).toFixed(1) + '%'
    }

    // The matrix behind Terrain and Heatmap: models (by release) × prompts.
    function matrix(runs, byScore = false) {
      const modelIds = [...new Set(runs.map(r => r.modelId))]
      const promptIds = [...new Set(runs.map(r => r.promptId))]
      const firstSeen = id => Math.min(...runs.filter(r => r.modelId === id).map(t))
      const released = id => {
        const d = store.models.get(id)?.releaseDate
        return d ? Date.parse(d) : firstSeen(id)
      }
      const cell = new Map()
      for (const r of runs) {
        const k = r.modelId + ':' + r.promptId
        const c = cell.get(k) || { runs: [], best: null }
        c.runs.push(r)
        if (r.score != null && (!c.best || r.score > c.best.score)) c.best = r
        cell.set(k, c)
      }
      const avgOf = id => avg(runs.filter(r => r.modelId === id && r.score != null).map(r => r.score)) ?? -1
      if (byScore) modelIds.sort((a, b) => avgOf(b) - avgOf(a))
      else modelIds.sort((a, b) => released(a) - released(b))
      promptIds.sort((a, b) => (store.prompts.get(a)?.createdAt || '').localeCompare(store.prompts.get(b)?.createdAt || ''))
      const get = (m, p) => cell.get(m + ':' + p)
      // Viewer order for prev/next: row by row, as the heatmap reads.
      const order = []
      for (const m of modelIds) for (const p of promptIds) if (get(m, p)) order.push((get(m, p).best || get(m, p).runs[0]).id)
      return { modelIds, promptIds, cell, get, order }
    }

    /* ---------- Charts ---------- */

    // A timer started from an untested heatmap cell marks that cell as running.
    function running(m, p) {
      const s = timerState()
      if (!s || s.promptId !== p) return false
      const model = s.modelId ?? (armed && armed.startedAt === s.startedAt ? armed.modelId : null)
      return model === m
    }
    function cellTip(c, m, p, order, actionable = false, tested = null) {
      if (!c) {
        const before = tested ? tested.has(m + ':' + p) : facts.base.some(r => r.modelId === m && r.promptId === p)
        if (!actionable) return { tip: tipHtml(promptName(p), before ? 'Not in this period' : 'Not tested', modelName(m)) }
        if (running(m, p)) return { tip: tipHtml(promptName(p), 'Waiting for the output', `${modelName(m)} · click to add the result`), add: { promptId: p, modelId: m }, clickable: true }
        return { tip: tipHtml(promptName(p), before ? 'Not in this period' : 'Not tested', `${modelName(m)} · click to copy the prompt`), copy: { promptId: p, modelId: m }, clickable: true }
      }
      const best = c.best || c.runs[0]
      return {
        tip: tipHtml(promptName(p), c.best ? fmtScore(c.best.score) + '/10' : 'Not rated', `${modelName(m)}${best.reasoning ? ' · ' + effortLabel(best.reasoning) : ''}${c.runs.length > 1 ? ` · best of ${c.runs.length}` : ''}`),
        runId: best.id,
        ids: order,
        clickable: true,
      }
    }
    // Returns the view to draw, or the reason there is nothing to draw.
    function buildView() {
      const runs = facts.cur
      if (!runs.length) return { view: blank(), empty: 'period' }
      const kind = VIEWS[view][0]
      if (kind === 'ridge' || kind === 'matrix') {
        const mx = matrix(runs, kind === 'matrix')
        const columns = mx.promptIds.map(promptName)
        if (kind === 'ridge')
          return {
            view: ridgeView({
              rows: mx.modelIds.map(m => ({ id: m, label: modelName(m), values: mx.promptIds.map(p => (mx.get(m, p)?.best?.score ?? 0) / 10) })),
              columns,
              rowTitle: 'Models',
              columnTitle: 'Prompts',
              peakText: (i, j) => {
                const c = mx.get(mx.modelIds[i], mx.promptIds[j])
                return `${fmtScore(c?.best?.score)}  ·  ${modelName(mx.modelIds[i])}`
              },
              tip: (i, j) => cellTip(mx.get(mx.modelIds[i], mx.promptIds[j]), mx.modelIds[i], mx.promptIds[j], mx.order),
            }),
          }
        const tested = new Set(facts.base.map(r => r.modelId + ':' + r.promptId))
        return {
          view: heatView({
            rows: mx.modelIds.map(m => ({ label: modelName(m) })),
            columns,
            reserve: nudgeInfo() ? 64 : 0,
            onLayout: ({ bottom }) => {
              const top = Math.round(bottom + 10) + 'px'
              if (nudge.style.top !== top) nudge.style.top = top
            },
            // Drawn every frame, so the tooltip and action are only built on hover.
            cell: (i, j) => {
              const m = mx.modelIds[i]
              const p = mx.promptIds[j]
              const c = mx.get(m, p)
              const hit = () => cellTip(c, m, p, mx.order, true, tested)
              if (c)
                return {
                  v: c.best ? c.best.score / 10 : 0.02,
                  text: c.best ? fmtScore(c.best.score) : '·',
                  alt: c.best ? '' : 'Not rated',
                  ring: arrival?.t != null && c.runs.some(r => r.id === arrival.runId) ? arrival.t : null,
                  get hit() {
                    return hit()
                  },
                }
              return {
                v: null,
                running: running(m, p) ? clock(elapsed(p) || 0) : null,
                get hit() {
                  return hit()
                },
              }
            },
          }),
        }
      }
      if (kind === 'daily') {
        const { start, stop } = facts
        const span = (stop - start) / DAY
        const monthly = span > 200
        const buckets = []
        const keyOf = ms => {
          const d = new Date(ms)
          if (monthly) return d.getFullYear() * 12 + d.getMonth()
          const monday = dayStart(ms) - ((d.getDay() + 6) % 7) * DAY
          return monday
        }
        for (let ms = start; ms <= stop; ms += monthly ? 28 * DAY : 7 * DAY) {
          const k = keyOf(ms)
          if (!buckets.length || buckets.at(-1).k !== k) buckets.push({ k, ms })
        }
        const index = new Map(buckets.map((b, i) => [b.k, i]))
        const parts = buckets.map(() => [0, 0, 0, 0])
        const lists = buckets.map(() => [])
        for (const r of runs) {
          const i = index.get(keyOf(t(r)))
          if (i == null) continue
          const band = r.score == null ? 3 : r.score >= 8 ? 0 : r.score >= 5 ? 1 : 2
          parts[i][band]++
          lists[i].push(r)
        }
        return {
          view: barsView({
            bars: buckets.map((b, i) => {
              const label = monthly ? fmtDate(new Date(Math.floor(b.k / 12), b.k % 12, 1), { month: 'short' }) : fmtDay(b.k)
              const scored = lists[i].filter(r => r.score != null)
              return {
                id: String(b.k),
                label,
                parts: parts[i],
                tip: tipHtml(monthly ? fmtMonth(new Date(Math.floor(b.k / 12), b.k % 12, 1)) : 'Week of ' + fmtDay(b.k), `${lists[i].length} result${lists[i].length === 1 ? '' : 's'}`, scored.length ? 'Average ' + fmtAvg(avg(scored.map(r => r.score))) : 'Not rated yet'),
              }
            }),
            bandTones: ['#efefef', '#a5a5a5', '#626262', '#353535'],
            yLabel: v => fmt(v),
            integer: true,
          }),
        }
      }
      if (kind === 'pace') {
        const points = runs
          .filter(r => r.score != null)
          .map(r => {
            const m = store.models.get(r.modelId)
            const x = m?.releaseDate ? Date.parse(m.releaseDate) : t(r)
            return {
              id: r.id,
              x,
              y: r.score,
              label: m?.name,
              strong: r.starred,
              tip: tipHtml(promptName(r.promptId), fmtScore(r.score) + '/10', `${modelName(r.modelId)} · released ${fmtDay(x)}`),
              click: true,
            }
          })
        if (!points.length) return { view: blank(), empty: 'unrated' }
        return {
          view: scatterView({
            points,
            xLabel: monthTick,
            xDates: true,
            yLabel: v => fmtScore(v),
            yDomain: [0, 10.4],
            frontier: true,
            labels: 5,
            xTitle: 'Model release date',
            yTitle: 'Score',
          }),
        }
      }
      const withCost = runs.filter(r => r.score != null && r.costUsd > 0)
      const useCost = withCost.length >= 3
      const pts = (useCost ? withCost : runs.filter(r => r.score != null && r.durationS > 0)).map(r => ({
        id: r.id,
        x: useCost ? r.costUsd : r.durationS,
        y: r.score,
        label: modelName(r.modelId),
        strong: r.starred,
        tip: tipHtml(promptName(r.promptId), fmtScore(r.score) + '/10', `${modelName(r.modelId)} · ${useCost ? fmtCost(r.costUsd) : fmtDuration(r.durationS)}`),
        click: true,
      }))
      if (!pts.length) return { view: blank(), empty: runs.some(r => r.score != null) ? 'value' : 'unrated' }
      return {
        view: scatterView({
          points: pts,
          xLog: true,
          xLabel: v => (useCost ? fmtCost(v) : fmtDuration(v)),
          yLabel: v => fmtScore(v),
          yDomain: [0, 10.4],
          frontier: true,
          frontierFlip: true,
          labels: 4,
          xTitle: useCost ? 'Cost per result' : 'Time per result',
          yTitle: 'Score',
        }),
      }
    }

    function wrapClick(viewObj) {
      const hit = viewObj.hit
      viewObj.hit = p => {
        const h = hit?.(p)
        if (h?.point?.click) {
          h.runId = h.point.id
          h.ids = facts.cur.filter(r => r.score != null).map(r => r.id)
        }
        return h
      }
      return viewObj
    }

    // One empty state at a time, drawn in the DOM above a blank canvas.
    function paintEmpty(kind) {
      noData.hidden = !kind
      if (!kind) return set(noData, '')
      const latest = list => list.sort((a, b) => t(b) - t(a))
      if (kind === 'period')
        return set(
          noData,
          filters.length
            ? empty('No results match these filters', 'Remove a filter or pick a longer period.', btn('close', 'Clear filters', 'clear-filters', 'line sm'), 'filter')
            : empty('No results in this period', 'Pick a longer period, or see everything.', btn('calendar', 'Show all time', 'all-time', 'line sm'), 'calendar')
        )
      if (kind === 'unrated') {
        const next = latest(facts.cur.filter(r => r.score == null))
        noData._ids = next.map(r => r.id)
        return set(noData, empty('Nothing rated yet', 'Score a few results to see how models improve over time.', next.length ? btn('star', 'Score the latest result', 'open-next', 'line sm') : '', 'star'))
      }
      const next = latest(facts.cur.filter(r => r.score != null && !(r.costUsd > 0) && !(r.durationS > 0)))
      noData._ids = next.map(r => r.id)
      set(noData, empty('No time or cost yet', 'Add the time or cost to rated results to compare value.', next.length ? btn('clock', 'Add them to the latest result', 'open-next', 'line sm') : '', 'clock'))
    }

    /* ---------- First results ---------- */

    // With one or two results, point at the comparison the bench is for.
    function nudgeInfo() {
      const all = runList()
      if (!all.length || all.length > 2 || VIEWS[view][0] !== 'matrix' || !facts?.cur.length) return null
      const models = new Map()
      for (const r of all) models.set(r.promptId, new Set([...(models.get(r.promptId) || []), r.modelId]))
      const lone = all.find(r => models.get(r.promptId).size === 1 && store.prompts.has(r.promptId))
      if (lone) return { kind: 'copy', promptId: lone.promptId }
      const p = all[0].promptId
      return store.prompts.has(p) ? { kind: 'compare', promptId: p, models: [...models.get(p)] } : null
    }
    function paintNudge() {
      const n = nudgeInfo()
      nudge.hidden = !n
      if (!n) return set(nudge, '')
      const title = `<b>${esc(promptName(n.promptId))}</b>`
      set(
        nudge,
        n.kind === 'copy'
          ? `<span class="clip">Add another model on ${title} to compare</span>${btn('copy', 'Copy prompt', 'nudge-copy', 'line sm', `data-value="${esc(n.promptId)}"`)}`
          : `<span class="clip">Compare ${n.models.map(m => esc(modelName(m))).join(' and ')} on ${title}</span>${btn('compare', 'Compare', 'nudge-compare', 'line sm', `data-value="${esc(n.promptId)}"`)}`
      )
    }

    // Copy a prompt and start the timer; the origin button swaps its glyph for a check.
    async function copyPrompt(id, { origin = null, modelId = null } = {}) {
      const p = store.prompts.get(promptKey(id))
      if (!p) return false
      if (!p.body?.trim()) {
        toast('This prompt is empty.', 'Open it', () => workspace('prompts', p.id))
        return false
      }
      if (!(await copyText(p.body, '', origin))) return false
      startTimer(p.id, modelId ? { modelId } : {})
      armed = modelId ? { promptId: p.id, modelId, startedAt: timerState()?.startedAt } : null
      return true
    }
    // A button says what it just did, then goes back to its label.
    function confirmOn(button, text) {
      const label = $('span', button)
      if (!label) return
      label.textContent = text
      clearTimeout(button._confirm)
      button._confirm = setTimeout(() => button.isConnected && (label.textContent = button.getAttribute('aria-label')), 1400)
    }
    async function copyCell({ promptId, modelId }) {
      if (!(await copyPrompt(promptId, { modelId }))) return
      plot.rehover()
      beat()
      toast(`Copied “${promptName(promptId)}”. Drop ${modelName(modelId)}’s output when it’s done.`)
    }

    /* ---------- The first run ---------- */

    const heroPrompts = () => promptList().sort((a, b) => b.pinned - a.pinned || (a.createdAt || '').localeCompare(b.createdAt || ''))
    function paintChips() {
      const list = heroPrompts()
      set(
        $('.ov-chips', hero),
        list
          .slice(0, 8)
          .map(p => `<button type="button" class="ov-chip" data-act="chip" data-value="${esc(p.id)}" aria-pressed="false" ${describe('Copy and start the timer')}>${icon('copy', 15)}<span class="clip">${esc(p.title)}</span></button>`)
          .join('') + (list.length > 8 ? `<button type="button" class="ov-chip more" data-act="go-prompts">${esc(`${list.length - 8} more`)}${icon('right', 14)}</button>` : '') ||
          `<button type="button" class="ov-chip more" data-act="go-prompts">${icon('add', 15)}<span>Write a prompt</span></button>`
      )
    }
    function paintHero() {
      const s = timerState()
      const live = s && store.prompts.has(s.promptId) ? s : null
      const copied = live?.promptId ?? (store.prompts.has(copiedId) ? copiedId : null)
      const states = { copy: copied ? 'done' : 'now', run: copied ? 'now' : 'next', drop: 'next' }
      for (const step of $$('.ov-step', hero)) {
        const state = states[step.dataset.step]
        step.dataset.state = state
        $('.ov-mark', step).innerHTML = state === 'done' ? icon('check', 14, 2.2) : String([...step.parentNode.children].indexOf(step) + 1)
      }
      set(
        $('[data-step=copy] .ov-step-note', hero),
        live
          ? `<span class="ov-live"><i class="bb-pulse" aria-hidden="true"></i><span class="ov-clock" data-timer-clock>${clock(elapsed() || 0)}</span><span class="clip">${esc(promptName(live.promptId))}</span></span>`
          : copied
            ? `Copied <b>${esc(promptName(copied))}</b>.`
            : 'Pick one below. Copying it starts a timer.'
      )
      for (const b of $$('.ov-chip[data-value]', hero)) b.setAttribute('aria-pressed', String(copied != null && b.dataset.value === String(copied)))
      // Once a prompt is copied, the drop target says where the output goes.
      $('.ov-drop b', hero).textContent = copied ? `Drop the output for ${promptName(copied)}` : 'Drop the file here, or click to choose one'
      $('.ov-drop span', hero).textContent = `${copied ? 'Or click to choose the file' : 'HTML, SVG, images or video'} · paste HTML with ${modKey} V`
    }

    /* ---------- Header ---------- */

    // Roll a number into place; units and signs read softer than digits (and,
    // in the KPI tiles, smaller: see .bb-kpi in primitives.css).
    function roll(el, text, ms, neighbour) {
      odometer(el, text, ms, String, neighbour)
      for (const s of el.children) {
        s.classList.toggle('u', !/[\d.,—\s\u00a0]/.test(s.textContent))
        s.classList.toggle('pre', s.textContent === '$')
      }
    }
    function kpiList() {
      const runs = facts.cur
      const cost = sum(runs.map(r => r.costUsd || 0))
      const time = sum(runs.map(r => r.durationS || 0))
      const list = [
        metric === 'count' ? ['Average', formatMetric(metricValue(runs, 'avg'), 'avg'), 'Average score in this period'] : ['Results', fmt(runs.length)],
        ['Models', fmt(new Set(runs.map(r => r.modelId)).size)],
        ['Prompts', fmt(new Set(runs.map(r => r.promptId)).size)],
      ]
      if (cost > 0 && metric !== 'cost') list.push(['Spent', fmtCost(cost), 'Sum of the costs you entered'])
      else if (time > 0 && metric !== 'time') list.push(['Time', fmtDuration(time), 'Sum of the times the models took'])
      return list
    }
    function paintKpis(ms) {
      const list = facts.cur.length ? kpiList() : []
      kpis.hidden = !list.length
      $$('.bb-kpi', kpis).forEach((el, i) => {
        const k = list[i]
        el.hidden = !k
        if (!k) return
        $('span', el).textContent = k[0]
        roll($('b', el), k[1], ms)
        if (k[2]) el.dataset.tip = k[2]
        else el.removeAttribute('data-tip')
      })
      fitKpis()
    }
    // Drop KPIs from the end rather than cut one in half when space runs out.
    function fitKpis() {
      const items = $$('.bb-kpi', kpis).filter(el => !el.hidden)
      for (const el of items) el.classList.remove('ov-cut')
      for (let i = items.length - 1; i > 0 && kpis.scrollWidth > kpis.clientWidth + 1; i--) items[i].classList.add('ov-cut')
    }
    function paintHead(duration = 530) {
      set($('.tk-metric', host), esc(METRICS.find(m => m[0] === metric)[1]) + icon('down', 14))
      const v = metricValue(facts.cur)
      roll(readout, formatMetric(v), duration, $('.tk-delta', host))
      const d = deltaText()
      const delta = $('.tk-delta', host)
      delta.textContent = d
      delta.hidden = !d
      delta.setAttribute('aria-label', d ? `${d} compared with the previous period` : '')
      paintKpis(duration)
      set(
        $('.tk-filter', host),
        filters
          .map((f, i) => `<button type="button" class="tk-tag flex" data-act="unfilter" data-value="${i}" ${describe('Remove filter')}><span class="clip">${esc(f.label)}</span>${icon('close', 13, 2)}</button>`)
          .join('')
      )
      const { start, stop } = facts
      set($('.tk-dates', host), esc(`${fmtDay(start)} – ${fmtDay(stop)}`))
      const today = dayStart(Date.now()) + DAY - 1
      $('[data-act=next]', host).disabled = range === 'all' || stop >= today
      $('[data-act=prev]', host).disabled = range === 'all'
      paintSwitcher($('.tk-views', host), view, duration === 0)
    }

    // The brush's axis starts where "All" starts, so "All" fills the track
    // and a longer named period (1Y) widens it. A custom selection keeps the
    // axis it was made on, so the band stays where it was dropped.
    let axisFirst = null
    function brushAxis() {
      const all = runList()
      const today = dayStart(Date.now())
      const firstRun = all.length ? dayStart(Math.min(...all.map(t))) : today - 29 * DAY
      let first = Math.min(firstRun, today - 29 * DAY, facts?.start ?? today)
      if (range === 'custom' && axisFirst != null) first = Math.min(first, axisFirst)
      axisFirst = first
      const days = Math.ceil((today + DAY - first) / DAY)
      const step = days > 400 ? 7 * DAY : DAY
      const count = Math.ceil((today + DAY - first) / step)
      return { first, step, count }
    }
    function paintBrush() {
      const { first, step, count } = brushAxis()
      const values = new Array(count).fill(0)
      for (const r of runList().filter(r => filters.every(f => matches(r, f)))) {
        const i = Math.floor((t(r) - first) / step)
        if (i >= 0 && i < count) values[i]++
      }
      const a = clamp(Math.floor((facts.start - first) / step), 0, count - 1)
      const b = clamp(Math.floor((facts.stop - first) / step), 0, count - 1)
      brush.set(values, [a, b])
    }

    /* ---------- Table ---------- */

    function groupRows() {
      const runs = facts.cur
      const key = r => (group === 'model' ? r.modelId : group === 'prompt' ? r.promptId : group === 'reasoning' ? r.reasoning || '' : r.interface || '')
      const label = k =>
        group === 'model' ? modelName(k) : group === 'prompt' ? promptName(k) : group === 'reasoning' ? (k ? effortLabel(k) : 'Default') : k || 'Not set'
      const map = new Map()
      for (const r of runs) {
        const k = key(r)
        if (!map.has(k)) map.set(k, [])
        map.get(k).push(r)
      }
      const all = [...map.entries()].map(([k, list]) => {
        const scored = list.filter(r => r.score != null)
        return {
          k,
          label: label(k),
          runs: list.sort((a, b) => t(a) - t(b)),
          count: list.length,
          avg: scored.length ? avg(scored.map(r => r.score)) : null,
          best: scored.length ? Math.max(...scored.map(r => r.score)) : null,
          value: metricValue(list),
        }
      })
      // Rank by the metric, whatever the sort; ties share a place.
      const ranked = [...all].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))
      ranked.forEach((g, i) => (g.rank = g.value == null ? null : i && ranked[i - 1].value === g.value ? ranked[i - 1].rank : i + 1))
      const q = needle.trim().toLowerCase()
      return all
        .filter(g => !q || g.label.toLowerCase().includes(q))
        .sort((a, b) => {
          const dir = sort.desc ? -1 : 1
          if (sort.key === 'name') return dir * a.label.localeCompare(b.label) * -1
          return dir * ((a[sort.key] ?? -1) - (b[sort.key] ?? -1))
        })
    }
    function paintTable(animate = false) {
      const groups = groupRows()
      set($('.tk-by', host), esc(GROUPS.find(g => g[0] === group)[1]) + icon('down', 14))
      $('.tk-count', host).textContent = fmt(groups.length)
      const handle = (k, l) =>
        `<button type="button" class="hit" data-act="sort" data-value="${k}" ${sort.key === k ? 'aria-pressed="true"' : ''}>${l}${sort.key === k ? icon(sort.desc ? 'down' : 'up', 12) : ''}</button>`
      set(
        $('.tk-listhead', host),
        handle('name', GROUPS.find(g => g[0] === group)[1].replace(/s$/, '')) +
          `<span>Trend</span>` +
          handle('count', 'Results') +
          handle('value', METRICS.find(m => m[0] === metric)[1].replace('Average score', 'Average').replace('Best score', 'Best')) +
          handle('best', 'Best') +
          '<span></span>'
      )
      const before = animate ? positionMap(rows) : null
      const opens = group === 'model' ? 'Open model' : group === 'prompt' ? 'Open prompt' : 'Show results'
      set(
        rows,
        groups
          .map(
            (g, i) => `<button type="button" class="tk-row" data-act="drill" data-value="${i}" data-keyed="${esc(group + '-' + g.k)}">
          <span class="tk-name flex"><span class="ov-rank" aria-hidden="true">${g.rank ? `<span class="bb-rank${g.rank === 1 ? ' first' : ''}">${g.rank}</span>` : ''}</span><span class="clip">${esc(g.label)}</span></span>
          ${sparkline(g.runs.map(r => r.score ?? 0), 10)}
          <span class="num">${fmt(g.count)}</span>
          <b class="num">${esc(formatMetric(g.value))}</b>
          <span class="num">${g.best == null ? '—' : fmtScore(g.best)}</span>
          <span class="bb-open" data-open="${i}" data-tip="${opens}" aria-hidden="true">${icon('right', 15)}</span>
        </button>`
          )
          .join('') || (needle ? empty('No matching rows', '', btn('', 'Clear filter', 'clear-find', 'line sm')) : '')
      )
      rows._groups = groups
      if (before) reorder(rows, before, 380)
    }

    /* ---------- Composition ---------- */

    function lensParts() {
      const runs = facts.cur
      const count = (fn, labels) => {
        const map = new Map()
        for (const r of runs) {
          const k = fn(r)
          map.set(k, (map.get(k) || 0) + 1)
        }
        return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ key: k, label: labels(k), value: n }))
      }
      let parts
      if (lens === 0) parts = count(r => r.reasoning || '', k => (k ? effortLabel(k) : 'Default'))
      else if (lens === 1) {
        const bands = [
          ['9', '9 – 10', r => r.score >= 9],
          ['7', '7 – 8.5', r => r.score >= 7 && r.score < 9],
          ['5', '5 – 6.5', r => r.score >= 5 && r.score < 7],
          ['0', 'Below 5', r => r.score != null && r.score < 5],
          ['-', 'Not rated', r => r.score == null],
        ]
        parts = bands.map(([key, label, fn]) => ({ key, label, value: runs.filter(fn).length })).filter(p => p.value)
      } else if (lens === 2) parts = count(r => r.status, k => ({ ok: 'Works', partial: 'Partly works', failed: 'Failed' })[k] || k)
      else {
        parts = count(r => r.interface || '', k => k || 'Not set')
        if (parts.length > 5) parts = [...parts.slice(0, 4), { key: '*', label: 'Other', value: sum(parts.slice(4).map(p => p.value)) }]
      }
      return parts.slice(0, 6).map((p, i) => ({ ...p, light: LIGHTS[i] }))
    }
    let parts = []
    function hubLabel(i = -1) {
      const total = sum(parts.map(p => p.value))
      if (!total) return set(hub, `<b>—</b><span>No results</span>`)
      const p = parts[i >= 0 ? i : 0]
      set(hub, `<b>${percent(p.value / total)}</b><span>${esc(p.label)}</span>`)
      for (const el of $$('[data-part-index]', legend)) el.classList.toggle('active', +el.dataset.partIndex === i)
    }
    function paintLens(duration = 620) {
      parts = lensParts()
      set($('.tk-lens', host), esc(LENSES[lens]) + icon('down', 14))
      set(
        legend,
        parts
          .map(
            (p, i) => `<button type="button" class="tk-legend-row flex" data-act="part" data-value="${i}" data-part-index="${i}"><i style="background:rgb(${p.light},${p.light},${p.light})"></i><span class="grow clip">${esc(p.label)}</span><span class="num">${fmt(p.value)}</span></button>`
          )
          .join('') || `<div class="tk-legend-row hint">Nothing to show yet</div>`
      )
      if (duration && !motion.still)
        [...legend.children].forEach((n, i) =>
          move(n, [{ clipPath: 'inset(0 100% 0 0 round 4px)' }, { clipPath: 'inset(0 0% 0 0 round 4px)' }], Math.min(duration * 0.6, 295), curves.ease, i * 22)
        )
      ring.set(parts.map(p => ({ value: p.value, light: p.light })), duration)
      hubLabel()
    }
    legend.addEventListener('pointerover', e => {
      const b = e.target.closest('[data-part-index]')
      if (b) ring.select(+b.dataset.partIndex)
    })
    legend.addEventListener('pointerleave', () => ring.select(-1))

    /* ---------- Refresh ---------- */

    // live: the data changed under an open overview. Numbers roll, rows
    // slide to their new places and a new result's cell rings once.
    function refresh({ duration = 600, entrance = true, live = false } = {}) {
      const none = !store.runs.size
      const arrived = first === true && !none
      first = none
      host.classList.toggle('ov-first', none)
      hero.hidden = !none
      upper.hidden = none
      compute()
      if (none) {
        lower.hidden = true
        paintHero()
        return
      }
      if (arrived) {
        // The first result: open on the heatmap and grow the dashboard in.
        view = 0
        entrance = true
        live = false
        duration = 760
        if (!motion.still) move(upper, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 420, curves.ease)
      }
      lower.hidden = !facts.cur.length
      paintHead(entrance || live ? 530 : 0)
      const built = buildView()
      paintEmpty(built.empty)
      plot.show(wrapClick(built.view), { entrance, duration })
      paintNudge()
      paintBrush()
      paintTable(entrance || live)
      paintLens(entrance ? duration : 0)
      if (arrival && !arrival.started) ringArrival(entrance ? duration * 0.9 : 0)
    }

    // The cell that just got a result rings once (the canvas twin of .bb-arrived).
    let arrival = null
    const seen = new Set(store.runs.keys())
    const ringing = {}
    function noteArrival(d) {
      const fresh = d?.id != null && !d.removed && store.runs.has(d.id) && !seen.has(d.id)
      for (const id of store.runs.keys()) seen.add(id)
      if (fresh && !motion.still) arrival = { runId: d.id, at: Date.now() }
    }
    function ringArrival(delay) {
      const a = arrival
      if (!a || Date.now() - a.at > 60000 || VIEWS[view][0] !== 'matrix' || host.hidden) return
      a.started = true
      setTimeout(() => {
        if (arrival !== a) return
        timed(
          ringing,
          1400,
          k => {
            a.t = k
            plot.draw()
          },
          () => {
            if (arrival === a) arrival = null
            plot.draw()
          },
          k => k
        )
      }, delay * motion.pace)
    }
    function switchView(i) {
      if (i === view || first) return
      view = i
      saveData('overview.chart', VIEWS[view][0])
      paintSwitcher($('.tk-views', host), view)
      const built = buildView()
      paintEmpty(built.empty)
      plot.show(wrapClick(built.view))
      paintNudge()
    }
    function setRange(v) {
      range = v
      customStart = null
      end = dayStart(Date.now()) + DAY - 1
      saveData('overview.period', v)
      select(host, 'range', v)
      refresh()
    }

    function addFilter(f) {
      if (filters.some(x => x.kind === f.kind && x.value === f.value)) return
      filters = [...filters.filter(x => x.kind !== f.kind), f]
      refresh()
    }

    function exportCsv() {
      const head = ['date', 'prompt', 'prompt_revision', 'model', 'creator', 'reasoning', 'where', 'score', 'status', 'seconds', 'cost_usd', 'tokens_in', 'tokens_out', 'attempts', 'notes', 'file']
      const cell = v => {
        const s = v == null ? '' : String(v)
        return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
      }
      const lines = facts.cur.map(r => {
        const m = store.models.get(r.modelId)
        return [r.runAt, promptName(r.promptId), r.promptRevision, m?.name, m?.creator, r.reasoning, r.interface, r.score, r.status, r.durationS, r.costUsd, r.tokensIn, r.tokensOut, r.attempts, r.notes, primary(r)?.filename]
          .map(cell)
          .join(',')
      })
      saveBlob([head.join(','), ...lines].join('\n'), `bench-results-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8')
    }

    events(host, {
      view: (b, v) => switchView(+v),
      range: (b, v) => setRange(v),
      prev: () => {
        const { len } = facts
        if (range === 'custom') customStart -= len
        end -= len
        refresh()
      },
      next: () => {
        const { len } = facts
        if (range === 'custom') customStart += len
        end = Math.min(end + len, dayStart(Date.now()) + DAY - 1)
        refresh()
      },
      dates: b =>
        menu(b, [
          'Period',
          ...RANGES.map(([v, l, days]) =>
            rowItem('calendar', days ? `Last ${l.replace('M', ' months').replace('1Y', '12 months')}` : 'All time', () => setRange(v), { active: range === v })
          ),
        ]),
      metric: b =>
        menu(b, METRICS.map(([v, l]) => rowItem('', l, () => {
          metric = v
          saveData('overview.metric', v)
          paintHead()
          paintTable(true)
        }, { active: metric === v }))),
      delta: () => toast('Compared with the period of the same length just before.'),
      unfilter: (b, v) => {
        filters = filters.filter((_, i) => i !== +v)
        refresh()
      },
      'clear-filters': () => {
        filters = []
        paintContext()
        refresh()
      },
      'all-time': () => setRange('all'),
      'open-next': () => {
        const ids = noData._ids || []
        if (ids.length) openResult(ids[0], ids)
      },
      'nudge-copy': async (b, id) => {
        if (!(await copyPrompt(id, { origin: b }))) return
        confirmOn(b, 'Copied')
        beat()
      },
      'nudge-compare': (b, id) => workspace('compare', id),
      chip: async (b, id) => {
        if (!(await copyPrompt(id, { origin: b }))) return
        copiedId = promptKey(id)
        paintHero()
        beat()
      },
      choose: () => {
        const picker = document.createElement('input')
        picker.type = 'file'
        picker.multiple = true
        picker.accept = ACCEPT
        picker.onchange = () => {
          const files = [...picker.files]
          if (files.length) addResult({ file: files[0], extras: files.slice(1) })
        }
        picker.click()
      },
      group: b =>
        menu(b, GROUPS.map(([v, l]) => rowItem('', l, () => {
          group = v
          saveData('overview.group', v)
          needle = find.value = ''
          paintTable(true)
        }, { active: group === v }))),
      sort: (b, v) => {
        sort = sort.key === v ? { key: v, desc: !sort.desc } : { key: v, desc: v !== 'name' }
        paintTable(true)
      },
      drill: (b, v, e) => {
        const g = rows._groups[+v]
        if (!g) return
        if (e.target.closest('[data-open]')) {
          if (group === 'model') return workspace('models', g.k)
          if (group === 'prompt') return workspace('prompts', g.k)
          return workspace('results')
        }
        addFilter({ kind: group, value: g.k, label: g.label })
      },
      'clear-find': () => {
        needle = find.value = ''
        paintTable(true)
      },
      lens: b => menu(b, LENSES.map((l, i) => rowItem('', l, () => switchLens(i), { active: lens === i }))),
      'lens-prev': () => switchLens(lens - 1),
      'lens-next': () => switchLens(lens + 1),
      part: (b, v) => {
        const p = parts[+v]
        if (!p) return
        if (lens === 0) addFilter({ kind: 'reasoning', value: p.key, label: p.label })
        if (lens === 2) addFilter({ kind: 'status', value: p.key, label: p.label })
        if (lens === 3 && p.key !== '*') addFilter({ kind: 'interface', value: p.key, label: p.label })
      },
      add: () => addResult(),
      export: () => exportCsv(),
      'go-prompts': () => workspace('prompts'),
    })
    function switchLens(i) {
      lens = (i + LENSES.length) % LENSES.length
      saveData('overview.lens', lens)
      paintLens(680)
    }
    find.addEventListener('input', () => {
      needle = find.value
      paintTable(true)
    })

    /* ---------- The running timer: hero clock and the waiting cell ---------- */

    // timer.js ticks [data-timer-clock] itself; this keeps the canvas cell in step.
    let ticker = 0
    let active = false
    function beat() {
      clearTimeout(ticker)
      const s = timerState()
      if (!active || !s) return
      if (first) {
        const el = $('.ov-clock', hero)
        if (el) el.textContent = clock(elapsed() || 0)
      } else if (VIEWS[view][0] === 'matrix' && !upper.hidden) plot.draw()
      // Tick with the bar's pill: on each whole second since the copy.
      ticker = setTimeout(beat, 1000 - ((Date.now() - s.startedAt) % 1000) + 12)
    }
    onTimer(() => {
      if (!active) return
      if (first) paintHero()
      else plot.rehover()
      beat()
    })

    let pending = 0
    const later = () => {
      cancelAnimationFrame(pending)
      pending = requestAnimationFrame(() => host.isConnected && !host.hidden && refresh({ entrance: false, live: true }))
    }
    store.on('runs', d => {
      noteArrival(d)
      later()
    })
    store.on('models', later)
    store.on('prompts', () => {
      paintChips()
      later()
    })
    paintChips()

    let stale = true
    return {
      enter() {
        active = true
        refresh({ entrance: true, duration: stale ? 760 : 600 })
        stale = false
        const ctxEl = $('.bar-context', host)
        if (ctxEl && !ctxEl.firstChild) {
          set(ctxEl, contextBtn('All prompts', 'notes'))
          $('.context-btn', ctxEl).onclick = e => {
            const current = filters.find(f => f.kind === 'prompt')
            menu(e.currentTarget, [
              rowItem('notes', 'All prompts', () => {
                filters = filters.filter(f => f.kind !== 'prompt')
                paintContext()
                refresh()
              }, { active: !current }),
              null,
              ...promptList().map(p =>
                rowItem('', p.title, () => {
                  addFilter({ kind: 'prompt', value: p.id, label: p.title })
                  paintContext()
                }, { active: current?.value === p.id })
              ),
            ])
          }
        }
        paintContext()
        beat()
      },
      leave() {
        active = false
        clearTimeout(ticker)
      },
      resize() {
        plot.draw()
        ring.draw()
        brush.draw()
        paintSwitcher($('.tk-views', host), view, true)
        fitKpis()
      },
      keys: [
        ['Chart type', '1 – 5'],
        ['Previous or next period', '← →'],
      ],
      commands: () => [
        ...VIEWS.map(([ic, name], i) => ({ label: name, icon: ic, key: String(i + 1), run: () => switchView(i) })),
        { label: 'Export results as CSV', icon: 'transfers', run: exportCsv },
      ],
      key(e, key) {
        if (first) return
        if (/^[1-5]$/.test(key)) {
          e.preventDefault()
          switchView(+key - 1)
        } else if (key === 'arrowleft' && range !== 'all') $('[data-act=prev]', host).click()
        else if (key === 'arrowright' && range !== 'all') $('[data-act=next]', host).click()
      },
    }
    function paintContext() {
      const b = $('.bar-context .context-btn span', host)
      const f = filters.find(x => x.kind === 'prompt')
      if (b) b.textContent = f ? f.label : 'All prompts'
    }
  },
})
