// Results: every output you collected, laid out like Ply's Files. The
// outputs lead; prompts sit above them as one row of folders whose best
// results peek out of the sleeve.
import { $, $$, esc, set, loadData, saveData, avg } from '../core/util.js'
import { move, curves, reorder, positionMap, motion } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, tools, sep, contextBtn, menu, rowItem, tip, describe, events, empty } from '../core/ui.js'
import { register, workspace } from '../core/shell.js'
import { store, runList, promptList, modelList, runsOf, primary, thumbUrl } from '../core/store.js'
import { fmtScore, fmtDuration, fmtCost, fmtDay, effortLabel, fmt, fmtAvg, LOOP } from '../core/format.js'
import { resultCard, thumbHtml, wireCards, wakeLive, swapThumb } from '../core/cards.js'
import { addResult } from '../core/addResult.js'

// value, menu label, short label for the sort button
const SORTS = [
  ['recent', 'Newest first', 'Newest'],
  ['score', 'Highest score', 'Top score'],
  ['fast', 'Fastest', 'Fastest'],
  ['cheap', 'Cheapest', 'Cheapest'],
  ['model', 'Model name', 'Model A–Z'],
]
const sortLabel = v => (SORTS.find(s => s[0] === v) || SORTS[0])[2]

// List view columns: class, header, the sort a click on the header picks.
const COLUMNS = [
  ['c-model', 'Model', 'model'],
  ['c-prompt', 'Prompt', ''],
  ['c-effort', 'Reasoning', ''],
  ['c-time num', 'Time', 'fast'],
  ['c-cost num', 'Cost', 'cheap'],
  ['c-date num', 'Date', 'recent'],
  ['c-score num', 'Score', 'score'],
]

// A mid-dark sleeve, so the outputs peeking out of it carry the colour.
const SLEEVE = '#5e5e5e'

function sleeve(prints, color = SLEEVE) {
  return `<div class="fl-sleeve" style="--paper-ink:${color}">
  <svg class="fl-back" viewBox="0 0 150 100" aria-hidden="true"><path fill="currentColor" d="M0 10Q0 0 10 0H49Q54 0 58 4L66 12Q68 14 73 14H140Q150 14 150 24V90Q150 100 140 100H10Q0 100 0 90Z"/></svg>
  ${prints.slice(0, 3).map((content, i) => `<div class="print pr-${i}">${content}</div>`).join('')}
  <div class="fl-front"><i></i></div>
 </div>`
}

function printOf(run) {
  const a = primary(run)
  const url = thumbUrl(a) || (a?.mime.startsWith('image/') ? `/a/${a.id}` : null)
  if (url) return `<img src="${url}" alt="" loading="lazy" draggable="false">`
  const m = store.models.get(run.modelId)
  return `<div class="bb-print-paper">${esc((m?.name || '?').slice(0, 14))}</div>`
}

const byScore = (a, b) => (b.score ?? -1) - (a.score ?? -1) || b.runAt.localeCompare(a.runAt)
const plural = (n, word) => `${fmt(n)} ${word}${n === 1 ? '' : 's'}`
const dash = '<span class="bb-none">—</span>'

register({
  id: 'results',
  name: 'Results',
  icon: 'photo',
  cl: 'files results',
  tags: 'outputs gallery files html uploads',
  init(host) {
    let promptFilter = null
    let modelFilter = null
    let order = loadData('results.sort', 'recent')
    let layout = loadData('results.layout', 'grid')
    let q = ''
    host.innerHTML =
      tools(
        `<div class="row fl-search">${ib('filter', 'Filter results', 'find', '', 18, '', '/')}<input type="search" placeholder="Model, prompt or note" aria-label="Find results" spellcheck="false"></div>` +
          `<button type="button" class="hit bb-sort" data-act="sort" aria-haspopup="true" ${describe('Sort results')}>${icon('sort', 17)}<span>${esc(sortLabel(order))}</span></button>` +
          `<div class="fl-view flex">${ib('appgrid', 'Grid view', 'grid', 'sm', 15) + ib('list', 'List view', 'list', 'sm', 17)}</div>` +
          sep +
          ib('compare', 'Compare a prompt', 'compare'),
        btn('upload', 'Add result', 'add', 'solid')
      ) + `<div class="fl-scroll scroll grow"><div class="fl-contents"></div></div>`
    const box = $('.fl-contents', host)
    const scroller = $('.fl-scroll', host)
    const search = $('.fl-search input', host)

    function filtered() {
      const needle = q.trim().toLowerCase()
      return runList().filter(r => {
        if (promptFilter && r.promptId !== promptFilter) return false
        if (modelFilter && r.modelId !== modelFilter) return false
        if (!needle) return true
        const m = store.models.get(r.modelId)
        const p = store.prompts.get(r.promptId)
        return [m?.name, m?.creator, p?.title, r.notes, r.interface, r.reasoning, primary(r)?.filename].join(' ').toLowerCase().includes(needle)
      })
    }
    function sorted(list) {
      const by = {
        recent: (a, b) => b.runAt.localeCompare(a.runAt),
        score: byScore,
        fast: (a, b) => (a.durationS ?? Infinity) - (b.durationS ?? Infinity),
        cheap: (a, b) => (a.costUsd ?? Infinity) - (b.costUsd ?? Infinity),
        model: (a, b) => (store.models.get(a.modelId)?.name || '').localeCompare(store.models.get(b.modelId)?.name || ''),
      }[order]
      return [...list].sort(by || ((a, b) => b.runAt.localeCompare(a.runAt)))
    }
    let currentIds = []

    /* ---------- Prompt folders: one row that scrolls sideways ---------- */

    function folderItem(id, title, runs, selected) {
      const scored = runs.filter(r => r.score != null)
      const best = scored.length ? Math.max(...scored.map(r => r.score)) : null
      const top = [...runs].sort(byScore).slice(0, 3)
      const meta = plural(runs.length, 'result') + (best != null ? ` · best ${fmtScore(best)}` : '')
      return `<div class="fl-item fl-folder bb-folder" data-folder="${id}" data-keyed="f${id}" tabindex="0" role="button" aria-pressed="${selected}" aria-label="${esc(title)}, ${esc(meta)}">
        <div class="fl-art">${sleeve(top.map(printOf))}</div>
        <span class="bb-folder-text"><span class="fl-name clip">${esc(title)}</span><span class="bb-folder-meta clip tnum">${esc(meta)}</span></span>
      </div>`
    }
    function folders() {
      if (q) return ''
      const mine = r => !modelFilter || r.modelId === modelFilter
      const all = runList().filter(mine)
      const prompts = promptList()
        .map(p => [p, runsOf({ promptId: p.id }).filter(mine)])
        .filter(([, runs]) => runs.length)
      // One prompt is nothing to choose between.
      if (prompts.length < 2) return ''
      return `<section class="bb-folders" aria-label="Prompts">
        <div class="bb-strip">
          <div class="bb-strip-track scroll slim">
            ${folderItem('all', 'All prompts', all, !promptFilter)}
            ${prompts.map(([p, runs]) => folderItem(p.id, p.title, runs, p.id === promptFilter)).join('')}
          </div>
          <button type="button" class="bb-strip-nav prev" data-act="strip" data-value="-1" tabindex="-1" aria-hidden="true">${icon('left', 16, 2)}</button>
          <button type="button" class="bb-strip-nav next" data-act="strip" data-value="1" tabindex="-1" aria-hidden="true">${icon('right', 16, 2)}</button>
        </div>
      </section>`
    }
    // Edge fades and arrows only where there is more to see.
    function fadeStrip(track = $('.bb-strip-track', box)) {
      const strip = track?.parentElement
      if (!strip) return
      const max = track.scrollWidth - track.clientWidth
      strip.classList.toggle('more-start', track.scrollLeft > 2)
      strip.classList.toggle('more-end', track.scrollLeft < max - 2)
    }
    const stripSizes = new ResizeObserver(entries => entries.forEach(e => fadeStrip(e.target)))
    function centreFolder(track, animate) {
      const item = $('.bb-folder[aria-pressed="true"]', track)
      if (!item || item.dataset.folder === 'all') return
      const left = item.offsetLeft - track.offsetLeft
      if (left >= track.scrollLeft && left + item.offsetWidth <= track.scrollLeft + track.clientWidth) return
      track.scrollTo({ left: left - (track.clientWidth - item.offsetWidth) / 2, behavior: animate && !motion.still ? 'smooth' : 'auto' })
    }

    /* ---------- List view ---------- */

    function rowArt(r) {
      const url = thumbUrl(primary(r))
      return url ? `<img src="${url}" alt="" loading="lazy">` : `<div class="fl-paper">${icon('codefile', 14)}</div>`
    }
    function listRow(r) {
      const m = store.models.get(r.modelId)
      const p = store.prompts.get(r.promptId)
      return `<div class="fl-item bb-card bb-row-item" data-run="${r.id}" data-keyed="run-${r.id}" tabindex="0" role="button" aria-label="${esc(m?.name || 'Result')}, ${esc(p?.title || '')}, ${r.score == null ? 'not rated' : 'score ' + fmtScore(r.score)}">
        <div class="fl-art">${rowArt(r)}</div>
        <span class="c-model bb-card-title"><span class="fl-name clip">${esc(m?.name || 'Unknown model')}</span>${r.starred ? `<span class="bb-star" aria-hidden="true">${icon('star', 12, 1.6)}</span>` : ''}</span>
        <span class="c-prompt clip">${esc(p?.title || '')}</span>
        <span class="c-effort">${r.reasoning ? esc(effortLabel(r.reasoning)) : dash}</span>
        <span class="c-time num">${r.durationS != null ? fmtDuration(r.durationS) : dash}</span>
        <span class="c-cost num">${r.costUsd != null ? fmtCost(r.costUsd) : dash}</span>
        <span class="c-date num">${esc(fmtDay(r.runAt))}</span>
        <span class="c-score num bb-score ${r.score == null ? 'unrated' : ''}">${r.score == null ? '—' : fmtScore(r.score)}</span>
        <button type="button" class="fl-more" data-card="more" ${tip('More')}>${icon('more', 15)}</button>
      </div>`
    }
    function table(list) {
      const head = COLUMNS.map(([cl, label, by]) =>
        by
          ? `<button type="button" class="hit ${cl}" data-act="sort-by" data-value="${by}" aria-pressed="${order === by}">${esc(label)}${order === by ? icon('down', 12, 2) : ''}</button>`
          : `<span class="${cl}">${esc(label)}</span>`
      ).join('')
      return `<div class="fl-table bb-table ${promptFilter ? 'no-prompt' : ''}"><div class="fl-table-top bb-table-top"><span class="c-art"></span>${head}<span></span></div>${list.map(listRow).join('')}</div>`
    }

    /* ---------- Paint ---------- */

    function paint(animate = true) {
      const before = animate ? positionMap(box) : null
      const stripLeft = $('.bb-strip-track', box)?.scrollLeft || 0
      const list = sorted(filtered())
      currentIds = list.map(r => r.id)
      const p = store.prompts.get(promptFilter)
      const m = store.models.get(modelFilter)
      const heading = p ? esc(p.title) : m ? esc(m.name) : q ? 'Matches' : 'Results'
      const scored = list.filter(r => r.score != null)
      const mean = scored.length ? `average ${fmtAvg(avg(scored.map(r => r.score)))}` : ''
      const body = list.length
        ? layout === 'grid'
          ? `<div class="fl-grid bb-grid">${list.map(r => resultCard(r, { showPrompt: !promptFilter })).join('')}</div>`
          : table(list)
        : !store.runs.size
          ? `<div class="bb-gallery-empty">${empty('No results yet', LOOP, btn('notes', 'Open prompts', 'go-prompts', 'line sm'), 'photo')}</div>`
          : `<div class="bb-gallery-empty">${empty('Nothing matches', q ? 'Try another word, or clear the filters.' : 'No results with these filters.', btn('close', 'Clear filters', 'clear', 'line sm'), 'search')}</div>`
      set(
        box,
        folders() +
          `<section class="fl-section bb-results">${
            list.length || store.runs.size
              ? `<div class="bb-section-head bb-gallery-head"><h2 class="clip">${heading}</h2><span class="count">${list.length ? plural(list.length, 'result') : ''}${mean ? ` · ${mean}` : ''}</span><span class="grow"></span>${p && list.length > 1 ? btn('compare', 'Compare', 'compare-this', 'subtle sm') : ''}</div>`
              : ''
          }${body}</section>`
      )
      const track = $('.bb-strip-track', box)
      stripSizes.disconnect()
      if (track) {
        track.scrollLeft = stripLeft
        stripSizes.observe(track)
        track.onscroll = () => fadeStrip(track)
        fadeStrip(track)
      }
      wakeLive(box)
      for (const b of $$('.fl-view .ib', host)) b.setAttribute('aria-pressed', (b.dataset.act === 'grid') === (layout === 'grid'))
      const sortBtn = $('.bb-sort span', host)
      if (sortBtn) sortBtn.textContent = sortLabel(order)
      if (before) reorder(box, before, 330)
      paintContext()
    }
    function paintContext() {
      const slot = $('.bar-context', host)
      if (!slot) return
      const p = store.prompts.get(promptFilter)
      const m = store.models.get(modelFilter)
      set(slot, `${contextBtn(p ? p.title : 'All prompts', p ? 'notes' : 'files', 'data-crumb="prompt"')}${contextBtn(m ? m.name : 'All models', 'cube', 'data-crumb="model"')}`)
      slot.onclick = e => {
        const b = e.target.closest('[data-crumb]')
        if (!b) return
        if (b.dataset.crumb === 'prompt')
          return menu(b, [
            rowItem('files', 'All prompts', () => openFolder(null), { active: !promptFilter }),
            null,
            ...promptList()
              .filter(x => runsOf({ promptId: x.id }).length)
              .map(x => rowItem('notes', x.title, () => openFolder(x.id), { active: x.id === promptFilter, key: String(runsOf({ promptId: x.id }).length) })),
          ])
        menu(b, [
          rowItem('cube', 'All models', () => setModel(null), { active: !modelFilter }),
          null,
          ...modelList()
            .filter(x => runsOf({ modelId: x.id }).length)
            .map(x => rowItem('', x.name, () => setModel(x.id), { active: x.id === modelFilter, key: String(runsOf({ modelId: x.id }).length) })),
        ])
      }
    }
    function setModel(id) {
      modelFilter = id
      if (promptFilter && !runsOf({ promptId: promptFilter, modelId: id ?? undefined }).length) promptFilter = null
      paint()
    }
    function openFolder(id) {
      const changed = promptFilter !== id
      promptFilter = id
      if (q) {
        q = search.value = ''
        host.classList.remove('fl-searching')
      }
      paint(false)
      const track = $('.bb-strip-track', box)
      if (track) centreFolder(track, true)
      if (!changed) return
      const section = $('.bb-results', box)
      // Keep the folder row in view; bring the outputs to the top of the window.
      if (section && scroller.scrollTop > section.offsetTop) scroller.scrollTop = Math.max(0, section.offsetTop - 12)
      move(section, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], 280, curves.ease)
      $$('.bb-results .bb-card', box)
        .slice(0, 12)
        .forEach((c, i) => move(c, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 300, curves.ease, 40 + i * 24, 'enter'))
    }

    box.addEventListener('click', e => {
      const folder = e.target.closest('[data-folder]')
      if (folder) return openFolder(folder.dataset.folder === 'all' ? null : +folder.dataset.folder)
    })
    box.addEventListener('keydown', e => {
      const folder = e.target.closest('[data-folder]')
      if (folder && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        openFolder(folder.dataset.folder === 'all' ? null : +folder.dataset.folder)
      }
    })
    wireCards(box, () => currentIds)
    search.addEventListener('input', () => {
      q = search.value
      paint()
    })
    search.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        q = search.value = ''
        host.classList.remove('fl-searching')
        paint()
      }
    })
    const setOrder = v => {
      order = v
      saveData('results.sort', v)
      paint()
    }
    events(host, {
      find: () => {
        host.classList.toggle('fl-searching')
        if (host.classList.contains('fl-searching')) search.focus()
        else {
          q = search.value = ''
          paint()
        }
      },
      sort: b => menu(b, SORTS.map(([v, l]) => rowItem('', l, () => setOrder(v), { active: order === v })), { align: 'right' }),
      'sort-by': (b, v) => setOrder(v),
      grid: () => {
        layout = 'grid'
        saveData('results.layout', layout)
        paint(false)
      },
      list: () => {
        layout = 'list'
        saveData('results.layout', layout)
        paint(false)
      },
      strip: (b, v) => {
        const track = $('.bb-strip-track', box)
        if (track) track.scrollBy({ left: Number(v) * track.clientWidth * 0.8, behavior: motion.still ? 'auto' : 'smooth' })
      },
      compare: b =>
        menu(b, [
          'Compare a prompt',
          ...promptList()
            .filter(p => runsOf({ promptId: p.id }).length > 1)
            .map(p => rowItem('notes', p.title, () => workspace('compare', p.id), { key: String(runsOf({ promptId: p.id }).length) })),
        ], { align: 'right' }),
      'compare-this': () => workspace('compare', promptFilter),
      add: () => addResult({ promptId: promptFilter ?? undefined, modelId: modelFilter ?? undefined }),
      clear: () => {
        q = search.value = ''
        host.classList.remove('fl-searching')
        promptFilter = modelFilter = null
        paint()
      },
      'go-prompts': () => workspace('prompts'),
    })

    // Hidden workspaces skip repaints; entering repaints anyway.
    const visibleNow = () => host.isConnected && !host.hidden
    const later = () => visibleNow() && paint()
    store.on('runs', later)
    store.on('prompts', later)
    store.on('models', later)
    // A new thumbnail swaps in place instead of redrawing the gallery.
    store.on('thumb', ({ runId } = {}) => {
      if (!visibleNow()) return
      const run = store.runs.get(runId)
      const art = $(`.bb-card[data-run="${runId}"] .fl-art`, box)
      if (!run || !art?.firstElementChild) return
      swapThumb(art, art.closest('.bb-row-item') ? rowArt(run) : thumbHtml(run))
    })
    paint(false)

    return {
      enter: () => paint(false),
      open(arg) {
        const id = Number(arg)
        if (store.prompts.has(id)) openFolder(id)
      },
      route: () => promptFilter,
      keys: [
        ['Filter results', '/'],
        ['Back to all prompts', 'Backspace'],
      ],
      commands: () => [
        { label: 'Grid view', icon: 'appgrid', run: () => $('[data-act=grid]', host).click() },
        { label: 'List view', icon: 'list', run: () => $('[data-act=list]', host).click() },
      ],
      key(e, key) {
        if (key === '/') {
          e.preventDefault()
          host.classList.add('fl-searching')
          search.focus()
        } else if (key === 'backspace' && promptFilter) openFolder(null)
      },
    }
  },
})
