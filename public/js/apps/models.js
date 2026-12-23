// Models: the models you test, with what Artificial Analysis and Arena
// measured next to what you measured yourself.
import { $, $$, esc, set, debounce, loadData, saveData, narrow, avg, sum } from '../core/util.js'
import { move, curves, reorder, positionMap } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, tools, sep, contextBtn, menu, rowItem, dialog, toast, events, empty, confirmAction } from '../core/ui.js'
import { register, workspace } from '../core/shell.js'
import { store, modelList, runsOf, saveModel, removeModel, startSync } from '../core/store.js'
import { fmtDay, fmtScore, fmtAvg, fmtDuration, fmtCost, fmt, EFFORTS, EFFORT_LABELS, relTime } from '../core/format.js'
import { resultCard, wireCards, wakeLive } from '../core/cards.js'
import { addResult } from '../core/addResult.js'
import { catalogPalette } from '../core/pickers.js'
import {
  fetchRelease,
  peekRelease,
  publicCards,
  publicSkeleton,
  variantsTable,
  capabilityBars,
  arenaHistory,
  releaseFacts,
  sourceLinks,
  statCell,
  rollStats,
  catalogLine,
} from '../core/release.js'

const CREDIT = `<p class="mo-credit">Benchmarks, prices and speed from <a href="https://artificialanalysis.ai" target="_blank" rel="noopener">Artificial Analysis</a>. Ratings from <a href="https://arena.ai/leaderboard" target="_blank" rel="noopener">Arena</a> (CC BY 4.0).</p>`
const latest = t => {
  const s = relTime(t)
  return 'Latest ' + (/ago$/.test(s) ? s : s === 'Just now' ? 'just now' : 'on ' + s)
}

register({
  id: 'models',
  name: 'Models',
  icon: 'cube',
  cl: 'notes models',
  tags: 'models tracked artificial analysis arena intelligence pricing',
  init(host) {
    let currentId = loadData('models.current', null)
    let needle = ''
    let ticket = 0
    let checking = false
    host.innerHTML =
      tools(ib('sidebar', 'Show model list', 'sidebar', 'desktop-only', 18) + sep + ib('upload', 'Add a result for this model', 'add-result', '', 18, '', 'N') + ib('reset', 'Check for new models', 'sync', 'mo-sync-btn', 18), btn('add', 'Track model', 'track', 'solid')) +
      `<div class="nt-sidebar stack">
        <div class="nt-search flex"><label class="row grow">${icon('search', 17)}<input class="grow" type="search" placeholder="Find models" aria-label="Find models" spellcheck="false"></label></div>
        <div class="nt-list scroll grow"></div>
      </div>
      <div class="nt-main stack grow"><div class="nt-scroll scroll grow"><article class="mo-page"></article></div></div>`
    const list = $('.nt-list', host)
    const search = $('.nt-search input', host)
    const page = $('.mo-page', host)
    const scroller = $('.nt-scroll', host)
    if (loadData('models.focus', false)) host.classList.add('nt-focus')

    const current = () => store.models.get(currentId)

    function stats(id) {
      const runs = runsOf({ modelId: id })
      const scored = runs.filter(r => r.score != null).map(r => r.score)
      return { runs, n: runs.length, rated: scored.length, avg: scored.length ? Math.round(avg(scored) * 10) / 10 : null, best: scored.length ? Math.max(...scored) : null }
    }

    /* ---------- List ---------- */

    function paintList(animate = false) {
      const before = animate ? positionMap(list) : null
      const q = needle.trim().toLowerCase()
      const all = modelList().filter(m => !q || (m.name + ' ' + m.creator).toLowerCase().includes(q))
      const groups = new Map()
      for (const m of all) {
        const k = m.creator || 'Other'
        if (!groups.has(k)) groups.set(k, [])
        groups.get(k).push(m)
      }
      const item = m => {
        const s = stats(m.id)
        return `<button type="button" class="nt-item" data-id="${m.id}" data-keyed="m${m.id}" aria-current="${m.id === currentId}">
          <b class="clip">${esc(m.name)}</b>
          <span class="flex"><time class="num">${s.n ? `${s.n} result${s.n === 1 ? '' : 's'}${s.avg != null ? ' · average ' + fmtAvg(s.avg) : ''}` : 'No results'}</time></span>
        </button>`
      }
      const keys = [...groups.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b))
      set(
        list,
        keys.map(k => `<div class="nt-index-title">${esc(k)}</div>` + groups.get(k).map(item).join('')).join('') ||
          (q
            ? `<p class="mo-list-hint">No tracked model matches “${esc(needle.trim().slice(0, 40))}”.</p>`
            : `<p class="mo-list-hint">Models you track appear here, grouped by creator.</p>`)
      )
      if (before) reorder(list, before, 300)
    }

    function paintContext() {
      const slot = $('.bar-context', host)
      if (!slot) return
      const m = current()
      set(slot, m ? contextBtn(m.name, 'cube') : '')
      const b = $('.context-btn', slot)
      if (b) b.onclick = () => modelMenu(b)
    }

    /* ---------- Page ---------- */

    const head = (m, release = null) => {
      const facts = release ? releaseFacts(release) : [m.creator, m.releaseDate ? 'Released ' + fmtDay(m.releaseDate) : null].filter(Boolean)
      const links = release ? sourceLinks(release) : ''
      return `<header class="mo-head">
        <p class="mo-facts">${facts.map(esc).join(' · ') || 'Custom model'}</p>
        <h1 class="mo-name">${esc(m.name)}</h1>
        ${m.releaseKey ? `<div class="mo-links row">${links}</div>` : ''}
      </header>`
    }

    const yours = (m, s) => {
      if (!s.n) return ''
      const time = sum(s.runs.map(r => r.durationS || 0))
      const cost = sum(s.runs.map(r => r.costUsd || 0))
      const bestRun = s.best != null ? s.runs.find(r => r.score === s.best) : null
      const bestPrompt = bestRun ? store.prompts.get(bestRun.promptId)?.title || '' : ''
      return `<section class="mo-yours" aria-label="Your bench">${[
        statCell({ k: 'you.n', label: 'Your results', value: fmt(s.n), sub: esc(latest(s.runs[0].runAt)) }),
        statCell({ k: 'you.avg', label: 'Average score', value: s.avg != null ? fmtAvg(s.avg) : null, unit: '/10', sub: `${s.rated} rated`, none: 'Nothing rated yet' }),
        statCell({ k: 'you.best', label: 'Best score', value: s.best != null ? fmtScore(s.best) : null, unit: '/10', sub: esc(bestPrompt), none: 'Nothing rated yet' }),
        statCell({ k: 'you.time', label: 'Time spent', value: time ? fmtDuration(time) : null, sub: cost ? `<span class="num">${esc(fmtCost(cost))}</span> spent` : '', none: 'No times yet' }),
      ].join('')}</section>`
    }

    const results = (m, s) => {
      if (!s.n)
        return `<section class="mo-section mo-results" aria-label="Your results">
          <div class="bb-section-head"><h2>Your results</h2></div>
          <button type="button" class="bb-ghost mo-ghost" data-act="add-result">${icon('upload', 20)}<b>Add a result for ${esc(m.name)}</b><span>Copy a prompt, run it in ${esc(m.name)}, then drop the output here.</span></button>
        </section>`
      const runs = [...s.runs].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.runAt.localeCompare(a.runAt))
      return `<section class="mo-section mo-results" aria-label="Your results">
        <div class="bb-section-head"><h2>Your results</h2><span class="count">${runs.length}</span></div>
        <div class="fl-grid bb-grid">${runs.map(r => resultCard(r, { showModel: false })).join('')}</div>
      </section>`
    }

    const notes = m => `<section class="mo-section" aria-label="Notes">
      <div class="bb-section-head"><h2>Notes</h2><span class="grow"></span><span class="mo-saved" aria-live="polite"></span></div>
      <textarea class="field mo-notes" rows="3" placeholder="Anything worth remembering about this model" aria-label="Notes">${esc(m.notes)}</textarea>
    </section>`

    const releaseBlocks = (m, r) => publicCards(r) + variantsTable(r, m) + `<div class="mo-history-slot"></div>` + capabilityBars(r)
    const message = (glyph, text, action = '') => `<div class="mo-unlinked">${icon(glyph, 18)}<span>${text}</span>${action}</div>`

    function paintEmpty() {
      set(
        page,
        `<div class="mo-empty">${empty(
          'Track your first model',
          'Search Artificial Analysis and Arena. Each model’s intelligence, prices, speed and Arena scores fill in on their own.',
          btn('add', 'Track model', 'track', 'line sm'),
          'cube'
        )}<p class="mo-sync" aria-live="polite">${catalogLine()}</p></div>`
      )
    }

    async function show(id, { animate = true } = {}) {
      const m = store.models.get(id) || modelList()[0]
      currentId = m?.id ?? null
      saveData('models.current', currentId)
      for (const b of $$('.nt-item', list)) b.setAttribute('aria-current', +b.dataset.id === currentId)
      host.classList.remove('nt-open-list')
      paintContext()
      if (!m) return paintEmpty()
      const id0 = ++ticket
      const s = stats(m.id)
      const ready = m.releaseKey ? peekRelease(m.releaseKey) : null
      const catalogNow = !m.releaseKey
        ? message('link', 'No public scores. This model isn’t linked to Artificial Analysis or Arena.', btn('link', 'Link to the catalog', 'link', 'line sm'))
        : ready?.release
          ? releaseBlocks(m, ready.release)
          : publicSkeleton()
      set(page, head(m, ready?.release) + yours(m, s) + results(m, s) + `<div class="mo-catalog">${catalogNow}</div>` + notes(m) + (ready?.release ? CREDIT : ''))
      wakeLive(page)
      rollStats(page)
      if (ready?.release) arenaHistory($('.mo-history-slot', page), ready.release)
      if (animate) {
        scroller.scrollTop = 0
        move(page, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 300, curves.ease)
      }
      if (!m.releaseKey || ready) return
      const slot = $('.mo-catalog', page)
      try {
        const data = await fetchRelease(m.releaseKey)
        if (id0 !== ticket || !page.isConnected) return
        if (!data) {
          slot.dataset.state = 'missing'
          set(
            slot,
            store.sync?.lastSuccessAt
              ? message('alert', 'Not in the catalog right now. It may have been renamed.', btn('link', 'Link again', 'link', 'line sm'))
              : message('cube', 'Catalog not loaded yet. Load it to see this model’s public scores.', btn('reset', 'Load now', 'load-catalog', 'line sm'))
          )
          return
        }
        const r = data.release
        const headNow = $('.mo-head', page)
        if (headNow) headNow.outerHTML = head(m, r)
        set(slot, releaseBlocks(m, r))
        page.insertAdjacentHTML('beforeend', CREDIT)
        rollStats(slot)
        arenaHistory($('.mo-history-slot', slot), r)
        move(slot, [{ opacity: 0 }, { opacity: 1 }], 260)
      } catch (err) {
        if (id0 !== ticket) return
        set(slot, message('alert', esc(err.message)))
      }
    }

    function paintSyncLine() {
      const line = $('.mo-sync', page)
      if (line) set(line, catalogLine())
      $('.mo-sync-btn', host)?.classList.toggle('is-busy', !!store.sync?.running)
    }

    /* ---------- Actions ---------- */

    function editModel() {
      const m = current()
      if (!m) return
      dialog({
        title: 'Edit model',
        body: `<div class="fields">
          <label>Name<input class="field" name="name" required maxlength="120" value="${esc(m.name)}"></label>
          <div class="tk-pair"><label>Creator<input class="field" name="creator" maxlength="80" value="${esc(m.creator)}"></label><label>Release date<input class="field" name="releaseDate" type="date" value="${esc(m.releaseDate || '')}"></label></div>
          <label>Default reasoning<select class="field" name="defaultReasoning"><option value="">Not set</option>${EFFORTS.map(e => `<option value="${e}" ${m.defaultReasoning === e ? 'selected' : ''}>${EFFORT_LABELS[e]}</option>`).join('')}</select></label>
          <div role="alert" class="error"></div></div>`,
        accept: 'Save',
        submit: async f => {
          await saveModel(m.id, { name: f.name.trim(), creator: f.creator.trim(), releaseDate: f.releaseDate || '', defaultReasoning: f.defaultReasoning })
          paintList()
          show(m.id, { animate: false })
        },
      })
    }
    function link() {
      const m = current()
      if (!m) return
      catalogPalette({
        title: 'Link to the catalog',
        onRelease: async r => {
          await saveModel(m.id, {
            releaseKey: r.key,
            aaSlug: r.aaSlug || '',
            creator: m.creator || r.creator || '',
            releaseDate: m.releaseDate || r.releaseDate || '',
            arenaName: r.arena?.webdev?.[0]?.name || r.arena?.text?.[0]?.name || '',
          })
          toast(`Linked ${m.name} to ${r.name}`)
          show(m.id)
        },
      })
    }
    function modelMenu(anchor) {
      const m = current()
      if (!m) return
      menu(anchor, [
        rowItem('upload', 'Add a result', () => addResult({ modelId: m.id }), { key: 'N' }),
        rowItem('files', 'See all results', () => workspace('results')),
        null,
        rowItem('edit', 'Edit details', editModel),
        rowItem('link', m.releaseKey ? 'Link to another catalog entry' : 'Link to the catalog', link),
        null,
        rowItem('trash', 'Remove model', () => remove(), { danger: true }),
      ])
    }
    async function remove() {
      const m = current()
      const n = runsOf({ modelId: m.id }).length
      const run = async () => {
        const undo = await removeModel(m.id)
        paintList(true)
        show(modelList()[0]?.id)
        toast(
          `Removed ${m.name}`,
          'Undo',
          async () => {
            await undo()
            paintList(true)
            show(m.id)
          },
          6000
        )
      }
      if (n) confirmAction(`Remove ${m.name}?`, `Its ${n} result${n === 1 ? '' : 's'} will be hidden too. You can undo this for a week.`, 'Remove', run, true)
      else run()
    }
    function track(origin) {
      catalogPalette({
        origin,
        onPick: m => {
          paintList(true)
          show(m.id)
        },
      })
    }
    // quiet: the empty state's status line already shows progress and the result.
    async function check({ quiet = false } = {}) {
      if (store.sync?.running) return
      try {
        checking = quiet ? 'quiet' : store.sync?.lastSuccessAt ? 'toast' : 'first'
        store.sync = await startSync()
        paintSyncLine()
      } catch (err) {
        checking = false
        toast(err.message)
      }
    }

    list.addEventListener('click', e => {
      const b = e.target.closest('.nt-item')
      if (b) show(+b.dataset.id)
    })
    search.addEventListener('input', () => {
      needle = search.value
      paintList(true)
    })
    const saved = debounce(() => {
      const el = $('.mo-saved', page)
      if (el) el.textContent = ''
    }, 1600)
    page.addEventListener(
      'input',
      debounce(e => {
        if (!e.target.matches('.mo-notes')) return
        saveModel(currentId, { notes: e.target.value })
          .then(() => {
            const el = $('.mo-saved', page)
            if (!el) return
            el.textContent = 'Saved'
            move(el, [{ opacity: 0 }, { opacity: 1 }], 180)
            saved()
          })
          .catch(err => toast(err.message))
      }, 600)
    )
    wireCards(page, () => runsOf({ modelId: currentId }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.runAt.localeCompare(a.runAt)).map(r => r.id))
    events(host, {
      track: b => track(b),
      sidebar: () => {
        if (narrow()) host.classList.toggle('nt-open-list')
        else {
          host.classList.toggle('nt-focus')
          saveData('models.focus', host.classList.contains('nt-focus'))
        }
      },
      'add-result': () => addResult({ modelId: currentId ?? undefined }),
      link: () => link(),
      sync: () => check(),
      'load-catalog': () => check({ quiet: !!$('.mo-sync', page) }),
    })
    store.on('models', d => {
      if (!host.isConnected) return
      paintList(true)
      if (d?.removed && d.id === currentId) show(modelList()[0]?.id, { animate: false })
    })
    store.on('runs', () => {
      if (!host.isConnected) return
      paintList()
      if (!host.hidden) show(currentId, { animate: false })
    })
    store.on('sync', s => {
      if (!host.isConnected) return
      paintSyncLine()
      if (s.running) return
      if (checking) {
        const mode = checking
        checking = false
        const added = s.last?.added || 0
        if (s.last?.status === 'failed') toast('Couldn’t reach Artificial Analysis or Arena. Try again later.')
        else if (mode === 'first') toast(`Catalog loaded · ${fmt(s.counts?.releases || 0)} models`)
        else if (mode === 'toast') toast(added ? `${added} new model${added === 1 ? '' : 's'} in the catalog` : 'No new models since the last check')
      }
      if (!host.hidden && current()?.releaseKey) show(currentId, { animate: false })
    })
    // A first load publishes Artificial Analysis before Arena: fill a page
    // that was waiting for the catalog as soon as its model arrives.
    store.on(
      'catalog',
      debounce(() => {
        if (host.isConnected && !host.hidden && $('.mo-catalog[data-state=missing]', page)) show(currentId, { animate: false })
      }, 500)
    )
    paintList()

    return {
      enter() {
        paintList()
        show(currentId, { animate: false })
        paintSyncLine()
      },
      open(arg) {
        const id = Number(arg)
        if (store.models.has(id)) {
          paintList()
          show(id)
        }
      },
      route: () => currentId,
      commands: () => [
        { label: 'Track a model', icon: 'add', run: () => track() },
        { label: 'Edit model details', icon: 'edit', run: editModel },
        { label: 'Link model to the catalog', icon: 'link', run: link },
      ],
    }
  },
})
