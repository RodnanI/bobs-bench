// Prompts: a library laid out like Ply's Notes. Copy a prompt, run it on
// a model, then drop the output back here. A prompt opens for reading; E (or
// a double-click) edits it. Editing a prompt that has results drafts the next
// revision, so the results keep the exact text they were made with.
import { $, $$, esc, set, debounce, loadData, saveData, narrow, modKey, avg } from '../core/util.js'
import { move, curves, reorder, positionMap, motion } from '../core/motion.js'
import { icon } from '../core/icons.js'
import { ib, btn, tools, sep, contextBtn, menu, rowItem, dialog, closeDialog, modalOpen, ask, confirmAction, confirmButton, toast, copyText, tip, describe, events } from '../core/ui.js'
import { register, workspace } from '../core/shell.js'
import { store, promptList, runsOf, runList, savePrompt, removePrompt, api } from '../core/store.js'
import { fmtDay, relTime, words, tokensEstimate, fmt, small, fmtScore, fmtAvg, clock } from '../core/format.js'
import { resultCard, wireCards, wakeLive, swapThumb } from '../core/cards.js'
import { openResult } from '../core/viewer.js'
import { odometer } from '../core/charts.js'
import { addResult } from '../core/addResult.js'
import { startTimer, timerState, elapsed, onTimer } from '../core/timer.js'

const lines = text => String(text ?? '').replace(/\r\n?/g, '\n')
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

register({
  id: 'prompts',
  name: 'Prompts',
  icon: 'notes',
  cl: 'notes prompts',
  tags: 'prompt library copy tests write edit',
  init(host) {
    let currentId = loadData('prompts.current', null)
    let needle = ''
    let editMode = false
    let board = null // what the scoreboard shows: { promptId, count, avg }
    let arrival = null // { runId, before } while a new result is on its way in
    host.innerHTML =
      tools(
        ib('sidebar', 'Show prompt list', 'sidebar', 'desktop-only', 18, '', '\\') +
          sep +
          ib('edit', 'Edit prompt', 'edit', '', 18, 'aria-pressed="false"', 'E') +
          ib('versions', 'Revision history', 'history', '', 18),
        btn('copy', 'Copy prompt', 'copy', 'solid', tip('Copy prompt', 'C'))
      ) +
      `<div class="nt-sidebar stack">
        <div class="nt-search flex"><label class="row grow">${icon('search', 17)}<input class="grow" type="search" placeholder="Find prompts" aria-label="Find prompts" spellcheck="false"></label>${ib('compose', 'New prompt', 'new', '', 18, '', 'Alt N')}</div>
        <div class="nt-list scroll grow" role="listbox" aria-label="Prompts"></div>
      </div>
      <div class="nt-main stack grow">
        <div class="nt-scroll scroll grow">
          <article class="nt-page">
            <h1 class="nt-name bb-title-read"></h1>
            <textarea class="nt-name bb-title-input" rows="1" placeholder="Untitled prompt" aria-label="Prompt title" maxlength="160" spellcheck="true" hidden></textarea>
            <div class="bb-prompt-meta flex"></div>
            <div class="bb-board" hidden></div>
            <div class="nt-body bb-body-read" aria-label="Prompt text"></div>
            <textarea class="nt-body bb-body-input" placeholder="Write the prompt you want to give every model…" aria-label="Prompt text" spellcheck="true" hidden></textarea>
            <section class="bb-prompt-results"></section>
          </article>
          <div class="bb-prompt-empty" hidden></div>
        </div>
        <div class="nt-line between"><span class="bb-stats-line tnum"></span><span class="row"><span class="bb-saving"></span></span></div>
      </div>`
    const list = $('.nt-list', host)
    const search = $('.nt-search input', host)
    const titleRead = $('.bb-title-read', host)
    const bodyRead = $('.bb-body-read', host)
    const title = $('.bb-title-input', host)
    const body = $('.bb-body-input', host)
    const meta = $('.bb-prompt-meta', host)
    const boardEl = $('.bb-board', host)
    const results = $('.bb-prompt-results', host)
    const page = $('.nt-page', host)
    const emptyState = $('.bb-prompt-empty', host)
    const scroller = $('.nt-scroll', host)
    if (loadData('prompts.focus', false)) host.classList.add('nt-focus')

    const current = () => store.prompts.get(currentId)
    const grow = el => {
      if (el.hidden) return
      el.style.height = 'auto'
      el.style.height = el.scrollHeight + 'px'
    }
    const runsHere = (p = current()) => (p ? runsOf({ promptId: p.id }) : [])
    // Results made with the text as it is now: editing that text drafts a new revision.
    const usedNow = (p = current()) => runsHere(p).filter(r => r.promptRevision === p.revision)
    const dirtyBody = () => !!current() && body.value !== lines(current().body)
    const dirtyTitle = () => !!current() && !!title.value.trim() && title.value.trim() !== current().title
    const drafting = () => editMode && usedNow().length > 0

    /* ---------- List ---------- */

    function paintList(animate = false) {
      const before = animate ? positionMap(list) : null
      const q = needle.trim().toLowerCase()
      const all = promptList().filter(p => !q || (p.title + ' ' + p.body + ' ' + p.category).toLowerCase().includes(q))
      const item = p => {
        const runs = runsOf({ promptId: p.id })
        const best = runs.reduce((m, r) => (r.score != null && (m == null || r.score > m) ? r.score : m), null)
        const snippet = p.body.replace(/\s+/g, ' ').trim().slice(0, 90)
        return `<button type="button" class="nt-item" role="option" data-id="${p.id}" data-keyed="p${p.id}" aria-current="${p.id === currentId}">
          <b class="clip">${esc(p.title || 'Untitled prompt')}</b>
          <span class="flex"><time class="tnum">${runs.length ? `${plural(runs.length, 'result')}${best != null ? ' · best ' + fmtScore(best) : ''}` : 'No results'}</time><span class="clip">${esc(snippet || 'Empty prompt')}</span></span>
        </button>`
      }
      let html = ''
      if (q) html = all.map(item).join('')
      else {
        const pinned = all.filter(p => p.pinned)
        const rest = all.filter(p => !p.pinned)
        if (pinned.length) html += `<div class="nt-index-title">Pinned</div>` + pinned.map(item).join('')
        const groups = new Map()
        for (const p of rest) {
          const key = p.category || ''
          if (!groups.has(key)) groups.set(key, [])
          groups.get(key).push(p)
        }
        const keys = [...groups.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b))
        for (const k of keys) html += `<div class="nt-index-title">${esc(k || (keys.length > 1 ? 'Other' : 'Prompts'))}</div>` + groups.get(k).map(item).join('')
      }
      // The main pane already offers "New prompt" when the library is empty.
      set(list, html || `<div class="bb-list-hint">${q ? 'No prompts match' : 'Your prompts will appear here'}</div>`)
      if (before) reorder(list, before, 300)
    }

    function paintContext() {
      const p = current()
      const slot = $('.bar-context', host)
      if (!slot) return
      set(slot, p ? contextBtn(p.title || 'Untitled prompt', p.pinned ? 'thumbtack' : 'notes') : '')
      const button = $('.context-btn', slot)
      if (button) button.onclick = () => promptMenu(button)
    }

    /* ---------- Page: meta chips or the edit bar ---------- */

    function paintMeta() {
      const p = current()
      if (!p) return
      if (editMode) return paintEditBar()
      const older = runsHere(p).filter(r => r.promptRevision < p.revision).length
      set(
        meta,
        `<button type="button" class="bb-chip hit" data-act="category">${icon('tag', 14)}<span>${esc(p.category || 'Add category')}</span></button>
        <span class="bb-chip-static" data-tip="Edits to a prompt that already has results start a new revision, so comparisons stay fair.">${icon('versions', 14)}<span>Revision ${p.revision}</span></span>
        ${older ? `<span class="bb-chip-static warn">${icon('alert', 14)}<span>${plural(older, 'result')} on older text</span></span>` : ''}
        <span class="bb-chip-static hint">Edited ${esc(relTime(p.updatedAt).toLowerCase())}</span>`
      )
    }

    function paintEditBar() {
      const p = current()
      const draft = usedNow(p).length > 0
      set(
        meta,
        `<div class="bb-editbar ${draft ? 'drafting' : ''}">${icon('edit', 15)}<span class="bb-editbar-note grow"></span>${
          draft
            ? `<button type="button" class="btn subtle sm" data-act="discard" ${describe('Discard the edits', 'Esc')}><span>Discard</span></button><button type="button" class="btn solid sm" data-act="save-edit" ${describe('Save', modKey + ' Enter')}>${icon('check', 15)}<span>Save revision</span></button>`
            : `<button type="button" class="btn line sm" data-act="done" ${describe('Stop editing', 'Esc')}>${icon('check', 15)}<span>Done</span></button>`
        }</div>`
      )
      syncEditBar()
    }
    /* Keep the edit bar's message and Save button true to the draft. */
    function syncEditBar() {
      const p = current()
      const bar = $('.bb-editbar', meta)
      if (!p || !bar) return
      const used = usedNow(p).length
      const note = $('.bb-editbar-note', bar)
      const save = $('[data-act=save-edit]', bar)
      if (!used) {
        set(note, `<b>Editing</b><span>Changes save as you type</span>`)
        return
      }
      const renaming = !dirtyBody() && dirtyTitle()
      set(
        note,
        renaming
          ? `<b>Renaming</b><span>keeps revision ${p.revision}</span>`
          : `<b>Editing creates revision ${p.revision + 1}</b><span class="clip">· ${used === 1 ? 'this result stays' : `these ${used} results stay`} on revision ${p.revision}</span>`
      )
      if (save) {
        save.disabled = !dirtyBody() && !dirtyTitle()
        $('span', save).textContent = renaming ? 'Save' : 'Save revision'
      }
    }

    function paintFooter() {
      const p = current()
      if (!p) return set($('.bb-stats-line', host), '')
      const text = editMode ? body.value : p.body
      set($('.bb-stats-line', host), `${fmt(words(text))} words · about ${small(tokensEstimate(text))} tokens`)
    }

    /* ---------- Scoreboard: the top three models, the count and the average ---------- */

    function numbers(p) {
      const runs = runsHere(p)
      const scored = runs.filter(r => r.score != null)
      return { promptId: p.id, count: runs.length, avg: scored.length ? Math.round(avg(scored.map(r => r.score)) * 10) / 10 : null }
    }
    function paintBoard({ from = null } = {}) {
      const p = current()
      const runs = runsHere(p)
      if (!p || !runs.length) {
        boardEl.hidden = true
        set(boardEl, '')
        board = p ? numbers(p) : null
        return
      }
      // Each model's best result, best first.
      const best = new Map()
      for (const r of runs) {
        if (r.score == null) continue
        const b = best.get(r.modelId)
        if (!b || r.score > b.score || (r.score === b.score && r.runAt > b.runAt)) best.set(r.modelId, r)
      }
      const top = [...best.values()].sort((a, b) => b.score - a.score || b.runAt.localeCompare(a.runAt)).slice(0, 3)
      const n = numbers(p)
      const roll = from?.promptId === p.id ? from : null
      // When a new result counts in, the pills slide to their new places.
      const places = roll && !boardEl.hidden ? positionMap(boardEl) : null
      boardEl.hidden = false
      set(
        boardEl,
        top
          .map(
            (r, i) =>
              `<button type="button" class="bb-board-pill" data-run="${r.id}" data-keyed="b${r.modelId}" ${describe('Open this result')}><span class="bb-rank${i === 0 ? ' first' : ''}">${i + 1}</span><span class="clip">${esc(store.models.get(r.modelId)?.name || 'Unknown model')}</span><b class="tnum">${fmtScore(r.score)}</b></button>`
          )
          .join('') +
          `<span class="bb-board-sum"><b class="bb-odo tnum" data-odo="count"></b> ${n.count === 1 ? 'result' : 'results'}${n.avg != null ? ` · average <b class="bb-odo tnum" data-odo="avg"></b>` : ''}</span>`
      )
      for (const o of $$('[data-odo]', boardEl)) {
        const key = o.dataset.odo
        o._value = roll ? roll[key] ?? undefined : undefined
        odometer(o, n[key], roll ? 560 : 0, key === 'avg' ? fmtAvg : String)
      }
      if (places) reorder(boardEl, places, 360)
      board = n
    }

    /* ---------- Results ---------- */

    const ranked = () => runsHere().sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.runAt.localeCompare(a.runAt))
    const rankOf = (r, i, all) => (r.score != null && i < 3 && all.length > 2 ? i + 1 : 0)
    function firstResult() {
      const t = timerState()
      const copied = t?.promptId === currentId
      return `<button type="button" class="bb-ghost bb-first-result" data-act="add-result">
        <span class="bb-steps"><span class="${copied ? 'done' : ''}"><i>${copied ? icon('check', 13, 2.2) : '1'}</i>${copied ? `Copied <span class="tnum" data-timer-clock>${clock(elapsed() || 0)}</span>` : 'Copy the prompt'}</span><span><i>2</i>Run it in any model</span><span><i>3</i>Drop the output here</span></span>
        <span class="bb-first-sub">Or choose the file, or paste the HTML with ${modKey} V</span>
      </button>`
    }
    function paintResults(animate = false) {
      const p = current()
      if (!p) return set(results, '')
      const runs = ranked()
      const before = animate ? positionMap(results) : null
      set(
        results,
        `<div class="bb-section-head bb-results-head">
          <h2>Results</h2>${runs.length ? `<span class="count tnum bb-odo" data-count>${runs.length}</span>` : ''}<span class="grow"></span>
          ${runs.length > 1 ? btn('compare', 'Compare', 'compare', 'subtle sm') : ''}${btn('upload', 'Add result', 'add-result', 'line sm', tip('Add a result', 'N'))}
        </div>
        ${runs.length ? `<div class="fl-grid bb-grid">${runs.map((r, i, all) => resultCard(r, { showPrompt: false, rank: rankOf(r, i, all) })).join('')}</div>` : firstResult()}`
      )
      wakeLive(results)
      if (before) reorder(results, before, 320)
    }
    /* A rendered thumbnail replaces only the card's art, so a card keeps its
       place and any arrival ring that is still playing. The picture fades in
       over the live preview (swapThumb). */
    function refreshThumb(runId) {
      const card = $(`.bb-card[data-run="${runId}"]`, results)
      const all = ranked()
      const i = all.findIndex(r => r.id === runId)
      if (!card || i < 0) return paintResults()
      const tmp = document.createElement('div')
      tmp.innerHTML = resultCard(all[i], { showPrompt: false, rank: rankOf(all[i], i, all) })
      const art = $('.fl-art', tmp)
      const old = $('.fl-art', card)
      if (!art?.firstElementChild || !old) return paintResults()
      const picture = art.firstElementChild
      ;[...old.children].slice(1).filter(n => !n.matches('.bb-thumb-in')).forEach(n => n.remove())
      old.append(...[...art.children].filter(n => n !== picture))
      swapThumb(old, picture.outerHTML)
    }

    /* ---------- Read and edit ---------- */

    /* Read mode shows each line as its own block, so a line that starts with
       "- " reads as a list item with a hanging indent. Every character stays
       in the text ("- " included, drawn as a bullet), and copying gives back
       the raw prompt. */
    function renderBody(text) {
      const raw = lines(text)
      let at = 0
      const html = raw
        .split('\n')
        .map(line => {
          const start = at
          at += line.length + 1
          return line.startsWith('- ')
            ? `<span class="bb-line bb-li" data-at="${start}"><span class="bb-dash">- </span>${esc(line.slice(2))}</span>`
            : `<span class="bb-line" data-at="${start}">${esc(line)}</span>`
        })
        .join('')
      set(bodyRead, html)
      bodyRead._raw = raw
    }
    function fill(p) {
      titleRead.textContent = p.title || 'Untitled prompt'
      if (p.body.trim()) renderBody(p.body)
      else {
        set(bodyRead, `<span class="bb-body-empty">This prompt is empty. <button type="button" class="bb-textlink" data-act="edit">Write it</button></span>`)
        bodyRead._raw = null
      }
      title.value = p.title
      body.value = lines(p.body)
    }
    function setMode(on) {
      editMode = on
      host.classList.toggle('bb-editing', on)
      titleRead.hidden = on
      bodyRead.hidden = on
      title.hidden = !on
      body.hidden = !on
      $('.bar-slot [data-act=edit]', host)?.setAttribute('aria-pressed', on)
      if (on) {
        grow(title)
        grow(body)
      }
    }

    /* Where a selection in the read view sits in the raw text, so editing can
       start right there and copying gives back the exact characters. */
    function selectionIn(el) {
      const s = getSelection()
      if (!s?.rangeCount || el._raw == null || !el.contains(s.anchorNode) || !el.contains(s.focusNode)) return null
      const offset = (node, at) => {
        if (node === el) {
          const next = el.children[at]
          return next?.dataset.at != null ? Number(next.dataset.at) : el._raw.length
        }
        const line = (node.nodeType === 1 ? node : node.parentElement)?.closest('.bb-line')
        if (!line) return 0
        const r = document.createRange()
        r.selectNodeContents(line)
        r.setEnd(node, at)
        return Math.min(el._raw.length, Number(line.dataset.at) + r.toString().length)
      }
      const a = offset(s.anchorNode, s.anchorOffset)
      const b = offset(s.focusNode, s.focusOffset)
      return [Math.min(a, b), Math.max(a, b)]
    }
    bodyRead.addEventListener('copy', e => {
      const at = selectionIn(bodyRead)
      if (!at || at[0] === at[1]) return
      e.preventDefault()
      e.clipboardData.setData('text/plain', bodyRead._raw.slice(at[0], at[1]))
    })

    function enterEdit({ focus = 'body', select = null } = {}) {
      const p = current()
      if (!p) return
      if (!editMode) {
        const sel = select || (focus === 'body' ? selectionIn(bodyRead) : null)
        fill(p)
        setMode(true)
        paintMeta()
        move($('.bb-editbar', meta), [{ opacity: 0, transform: 'translateY(-4px) scale(0.99)' }, { opacity: 1, transform: 'none' }], 240, curves.ease)
        if (focus === 'title') {
          title.focus({ preventScroll: true })
          title.select()
        } else {
          body.focus({ preventScroll: true })
          const at = sel || [body.value.length, body.value.length]
          body.setSelectionRange(at[0], at[1])
        }
      } else (focus === 'title' ? title : body).focus()
    }

    function exitEdit({ revert = false } = {}) {
      if (!editMode) return
      const p = current()
      // Focus in the editor or its bar goes back to the Edit button, not to the page.
      const hadFocus = page.contains(document.activeElement)
      setMode(false)
      if (p) {
        // Plain edits may still be on their way to the server: show what was typed.
        if (revert) fill(p)
        else {
          titleRead.textContent = title.value.trim() || p.title || 'Untitled prompt'
          if (body.value.trim()) renderBody(body.value)
          else fill({ ...p, title: titleRead.textContent, body: '' })
        }
      }
      paintMeta()
      paintFooter()
      move(meta, [{ opacity: 0.2 }, { opacity: 1 }], 200, curves.ease)
      if (hadFocus && !host.hidden) $('.bar-slot [data-act=edit]', host)?.focus({ preventScroll: true })
    }

    async function saveEdit() {
      const p = current()
      if (!p) return
      const fields = {}
      if (dirtyTitle()) fields.title = title.value.trim()
      if (dirtyBody()) fields.body = body.value
      if (!Object.keys(fields).length) return exitEdit()
      const button = $('[data-act=save-edit]', meta)
      if (button) button.disabled = true
      try {
        const next = await savePrompt(p.id, fields)
        const bumped = next.revision !== p.revision
        exitEdit()
        paintContext()
        paintList()
        set($('.bb-saving', host), bumped ? `Saved as revision ${next.revision}` : 'Saved')
        if (bumped) {
          const chip = $$('.bb-chip-static', meta)[0]
          if (chip) chip.classList.add('bb-sheen')
          toast(`Saved as revision ${next.revision}. Earlier results keep their original text.`)
        }
      } catch (err) {
        if (button) button.disabled = false
        toast(err.message)
      }
    }

    function discardEdit() {
      const p = current()
      if (!p) return exitEdit()
      const draft = { id: p.id, title: title.value, body: body.value }
      const changed = dirtyBody() || dirtyTitle()
      exitEdit({ revert: true })
      if (changed)
        toast('Edits discarded', 'Undo', () => {
          if (currentId !== draft.id) show(draft.id, { animate: false })
          enterEdit()
          title.value = draft.title
          body.value = draft.body
          grow(title)
          grow(body)
          syncEditBar()
          paintFooter()
        }, 6000)
    }

    /* Leaving a prompt with a drafted revision asks first; plain edits are
       already saved. */
    function leaving(next) {
      if (!editMode) return next()
      if (!drafting()) {
        persist.flush()
        exitEdit()
        return next()
      }
      if (!dirtyBody() && !dirtyTitle()) {
        exitEdit()
        return next()
      }
      const p = current()
      dialog({
        title: `Save your edits to “${p.title}”?`,
        body: `<p>${dirtyBody() ? `Saving creates revision ${p.revision + 1}. The results stay on revision ${p.revision}.` : 'Only the title changed, so the revision stays the same.'}</p>`,
        actions: `<button type="button" class="btn subtle" data-dismiss>Keep editing</button><span class="grow"></span><button type="button" class="btn line" data-act="drop">Discard</button><button type="submit" class="btn solid">${dirtyBody() ? 'Save revision' : 'Save'}</button>`,
        cl: 'bb-wide-foot',
        submit: async () => {
          await saveEdit()
          next()
        },
        onOpen: el =>
          $('[data-act=drop]', el).addEventListener('click', () => {
            closeDialog()
            discardEdit()
            next()
          }),
      })
    }

    /* ---------- Show a prompt ---------- */

    function show(id, { animate = true, edit = false, focusTitle = false } = {}) {
      const p = store.prompts.get(id) || promptList()[0]
      if (editMode) setMode(false)
      currentId = p?.id ?? null
      host.dataset.prompt = currentId ?? '' // the drop overlay names this prompt
      saveData('prompts.current', currentId)
      for (const b of $$('.nt-item', list)) b.setAttribute('aria-current', +b.dataset.id === currentId)
      $(`.nt-item[data-id="${currentId}"]`, list)?.scrollIntoView({ block: 'nearest' })
      page.hidden = !p
      emptyState.hidden = !!p
      if (!p) {
        set(emptyState, `<div class="empty">${icon('notes', 26)}<b>Start your prompt library</b><div>Write the tasks you want to give every model, then compare how each one does.</div>${btn('compose', 'New prompt', 'new', 'line sm')}</div>`)
        set($('.bar-context', host), '')
        set(boardEl, '')
        return
      }
      fill(p)
      paintContext()
      paintMeta()
      paintBoard()
      paintFooter()
      paintResults()
      set($('.bb-saving', host), '')
      if (animate) {
        move(page, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], 300, curves.ease)
        scroller.scrollTop = 0
      }
      if (edit) enterEdit({ focus: focusTitle ? 'title' : 'body' })
      host.classList.remove('nt-open-list')
    }
    const go = (id, opts) => leaving(() => show(id, opts))

    /* Prompts without results on this revision save as you type. */
    const persist = debounce(async () => {
      const p = current()
      if (!p || !editMode || drafting()) return
      const fields = {}
      if (dirtyTitle()) fields.title = title.value.trim()
      if (dirtyBody()) fields.body = body.value
      if (!Object.keys(fields).length) return
      set($('.bb-saving', host), 'Saving…')
      try {
        await savePrompt(p.id, fields)
        set($('.bb-saving', host), 'Saved')
        paintContext()
        paintList()
        if (!editMode) paintMeta()
      } catch (err) {
        set($('.bb-saving', host), '')
        toast(err.message)
      }
    }, 700)

    title.addEventListener('input', () => {
      grow(title)
      if (drafting()) syncEditBar()
      else persist()
    })
    body.addEventListener('input', () => {
      grow(body)
      paintFooter()
      if (drafting()) syncEditBar()
      else persist()
    })
    for (const field of [title, body]) {
      field.addEventListener('blur', () => {
        if (!drafting()) persist.flush()
      })
      field.addEventListener('keydown', e => {
        const mod = e.ctrlKey || e.metaKey
        if (field === title && e.key === 'Enter' && !mod) {
          e.preventDefault()
          body.focus()
        } else if (mod && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
          e.preventDefault()
          if (drafting()) saveEdit()
          else {
            persist.flush()
            exitEdit()
          }
        } else if (e.key === 'Escape') {
          e.preventDefault()
          if (drafting()) discardEdit()
          else {
            persist.flush()
            exitEdit()
          }
        }
      })
    }
    bodyRead.addEventListener('dblclick', () => enterEdit())
    titleRead.addEventListener('dblclick', () => enterEdit({ focus: 'title' }))
    addEventListener('beforeunload', e => {
      if (editMode && drafting() && (dirtyBody() || dirtyTitle())) e.preventDefault()
    })

    search.addEventListener('input', () => {
      needle = search.value
      paintList(true)
    })
    search.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const first = $('.nt-item', list)
        if (first) go(+first.dataset.id)
      }
      if (e.key === 'Escape') {
        search.value = needle = ''
        paintList(true)
      }
    })
    list.addEventListener('click', e => {
      const b = e.target.closest('.nt-item')
      if (b && +b.dataset.id !== currentId) go(+b.dataset.id)
    })
    list.addEventListener('keydown', e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      const items = $$('.nt-item', list)
      const i = items.indexOf(document.activeElement)
      const next = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
      if (next) {
        e.preventDefault()
        next.focus()
        go(+next.dataset.id, { animate: false })
      }
    })
    wireCards(results, () => ranked().map(r => r.id))
    boardEl.addEventListener('click', e => {
      const pill = e.target.closest('.bb-board-pill[data-run]')
      if (pill) openResult(+pill.dataset.run, ranked().map(r => r.id))
    })

    /* ---------- Copy ---------- */

    /* Copying starts the stopwatch. Its pill joins the bar to the left of the
       Copy button, which stays under the pointer; should anything still move
       it, it glides instead of jumping. */
    function glide(button, change) {
      const before = button?.getBoundingClientRect().left
      change()
      if (!button?.isConnected || before == null) return
      const dx = before - button.getBoundingClientRect().left
      if (Math.abs(dx) > 1) move(button, [{ translate: `${dx}px 0` }, { translate: '0 0' }], 420, curves.easeSnap, 0, 'glide')
    }

    async function copyPrompt(button) {
      const p = current()
      if (!p) return
      if (drafting() && dirtyBody()) {
        toast('Save the revision first, so new results match the text.', 'Save revision', () => saveEdit(), 5000)
        return
      }
      if (editMode) persist.flush()
      const text = editMode ? body.value : lines(p.body)
      if (!text.trim()) return toast('This prompt is empty.')
      const ok = await copyText(text, '', null)
      if (!ok) return
      const barButton = $('.bar-slot [data-act=copy]', host)
      // The button answers in place ("Copied" with a drawn check).
      confirmButton(button || barButton, 'Copied')
      glide(barButton, () => startTimer(p.id))
      // New benches get one line of guidance after the button has answered,
      // unless a dialog has opened in the meantime.
      if (runList().length < 3)
        setTimeout(() => !modalOpen() && toast('Run it in any model, then drop the output here.', 'Add result', () => addResult({ promptId: p.id }), 4200), 650)
    }

    /* ---------- Prompt actions ---------- */

    async function newPrompt() {
      leaving(async () => {
        try {
          const p = await savePrompt(null, { title: 'Untitled prompt', body: '', category: current()?.category || '' })
          needle = search.value = ''
          paintList(true)
          show(p.id, { edit: true, focusTitle: true })
        } catch (err) {
          toast(err.message)
        }
      })
    }

    function categoryMenu(anchor) {
      const p = current()
      const cats = [...new Set(promptList().map(x => x.category).filter(Boolean))].sort()
      menu(anchor, [
        'Category',
        ...cats.map(c => rowItem('tag', c, () => setCategory(c), { active: p.category === c })),
        rowItem('add', 'New category…', () =>
          ask('New category', 'Name', '', 'Save', async v => {
            await setCategory(v)
          }, { max: 40, placeholder: 'e.g. 3D, Games, Design' })
        ),
        ...(p.category ? [null, rowItem('close', 'Remove category', () => setCategory(''))] : []),
      ])
    }
    async function setCategory(c) {
      const p = await savePrompt(currentId, { category: c })
      paintMeta()
      paintList(true)
      return p
    }

    function promptMenu(anchor) {
      const p = current()
      if (!p) return
      menu(anchor, [
        rowItem('copy', 'Copy prompt', () => copyPrompt(null), { key: 'C' }),
        rowItem('edit', 'Edit prompt', () => enterEdit(), { key: 'E' }),
        rowItem('upload', 'Add a result', () => addResult({ promptId: p.id }), { key: 'N' }),
        rowItem('compare', 'Compare results', () => workspace('compare', p.id)),
        null,
        rowItem('text', 'Rename', () => enterEdit({ focus: 'title' })),
        rowItem('thumbtack', p.pinned ? 'Unpin' : 'Pin to top', async () => {
          await savePrompt(p.id, { pinned: !p.pinned })
          paintContext()
          paintList(true)
        }),
        rowItem('tag', 'Category…', () => categoryMenu(anchor)),
        rowItem('copy', 'Duplicate', () =>
          leaving(async () => {
            const d = await api.post(`/api/prompts/${p.id}/duplicate`)
            store.prompts.set(d.id, d)
            store.emit('prompts', { id: d.id })
            paintList(true)
            show(d.id, { edit: true, focusTitle: true })
          })
        ),
        rowItem('versions', 'Revision history', () => history()),
        null,
        rowItem('trash', 'Delete prompt', () => deletePrompt(), { danger: true }),
      ])
    }

    async function deletePrompt() {
      const p = current()
      if (!p) return
      const n = runsHere(p).length
      const run = async () => {
        if (editMode) setMode(false)
        const undo = await removePrompt(p.id)
        const next = promptList()[0]
        paintList(true)
        show(next?.id)
        toast('Prompt deleted', 'Undo', async () => {
          await undo()
          paintList(true)
          show(p.id)
        }, 6000)
      }
      if (n) confirmAction(`Delete “${p.title}”?`, `Its ${plural(n, 'result')} will be hidden too. You can undo this for a week.`, 'Delete', run, true)
      else run()
    }

    async function history() {
      const p = current()
      if (!p) return
      const revisions = await api.get(`/api/prompts/${p.id}/revisions`)
      const runs = runsHere(p)
      dialog({
        title: 'Revision history',
        width: 620,
        body: `<p class="bb-dialog-intro">A prompt that already has results starts a new revision when its text changes. Each result remembers the revision it was made with.</p>
        <div class="bb-revisions">${revisions
          .map(r => {
            const n = runs.filter(x => x.promptRevision === r.revision).length
            return `<details class="bb-revision" ${r.revision === p.revision ? 'open' : ''}><summary class="between"><span><b>Revision ${r.revision}</b>${r.revision === p.revision ? ' <em class="bb-tag">Current</em>' : ''}</span><span class="hint small tnum">${esc(fmtDay(r.createdAt))} · ${n ? plural(n, 'result') : 'No results'}</span></summary><pre class="bb-revision-body">${esc(r.body)}</pre>${r.revision !== p.revision ? `<div class="row bb-revision-actions">${btn('copy', 'Copy this text', 'copy-rev', 'subtle sm', `data-value="${r.revision}"`)}${btn('reset', 'Restore as new revision', 'restore-rev', 'subtle sm', `data-value="${r.revision}"`)}</div>` : ''}</details>`
          })
          .join('')}</div>`,
        onOpen: el =>
          el.addEventListener('click', async e => {
            const b = e.target.closest('[data-act]')
            if (!b) return
            const rev = revisions.find(r => r.revision === +b.dataset.value)
            if (!rev) return
            if (b.dataset.act === 'copy-rev') copyText(rev.body, 'Copied revision ' + rev.revision, b)
            if (b.dataset.act === 'restore-rev') {
              closeDialog()
              if (editMode) setMode(false)
              const next = await savePrompt(p.id, { body: rev.body })
              show(p.id, { animate: false })
              toast(next.revision === p.revision ? 'That is already the current text' : `Restored the text of revision ${rev.revision} as revision ${next.revision}`)
            }
          }),
      })
    }

    events(host, {
      new: () => newPrompt(),
      sidebar: () => toggleList(),
      copy: b => copyPrompt(b),
      edit: () => (editMode ? (drafting() ? body.focus() : (persist.flush(), exitEdit())) : enterEdit()),
      done: () => {
        persist.flush()
        exitEdit()
      },
      discard: () => discardEdit(),
      'save-edit': () => saveEdit(),
      'add-result': () => addResult({ promptId: currentId }),
      compare: () => workspace('compare', currentId),
      history: () => history(),
      category: b => categoryMenu(b),
    })

    function toggleList() {
      if (narrow()) host.classList.toggle('nt-open-list')
      else {
        host.classList.toggle('nt-focus')
        saveData('prompts.focus', host.classList.contains('nt-focus'))
      }
    }

    // Dropping a file on the prompt page adds a result for this prompt. The
    // window's own drop handler hides the overlay and skips handled drops.
    host.addEventListener('drop', e => {
      if (!e.dataTransfer?.files?.length) return
      e.preventDefault()
      const files = [...e.dataTransfer.files]
      addResult({ promptId: currentId, file: files[0], extras: files.slice(1) })
    })

    store.on('prompts', d => {
      if (!host.isConnected) return
      paintList(!!d?.remote)
      if (d?.remote && d.id === currentId && !editMode) show(currentId, { animate: false })
    })
    store.on('runs', d => {
      if (!host.isConnected) return
      // A result saved from the Add result dialog lands after the dialog
      // closes (see "arrived"): until then the scoreboard keeps what it said,
      // so it can count the new one in. If no arrival comes (Save and add
      // another, then Cancel), it catches up on its own.
      if (d?.created && store.runs.get(d.id)?.promptId === currentId) {
        clearTimeout(arrival?.timer)
        const pending = { runId: d.id, before: board }
        pending.timer = setTimeout(() => {
          if (arrival !== pending) return
          arrival = null
          paintBoard()
        }, 4000)
        arrival = pending
      }
      paintList()
      paintResults(true)
      if (!arrival) paintBoard()
      if (editMode) syncEditBar()
      else paintMeta()
    })
    store.on('arrived', ({ runId, promptId }) => {
      if (!host.isConnected || host.hidden || promptId !== currentId) return
      const before = arrival?.runId === runId ? arrival.before : board
      clearTimeout(arrival?.timer)
      arrival = null
      const view = scroller.getBoundingClientRect()
      const seen = el => {
        const r = el.getBoundingClientRect()
        return r.height > 0 && r.top >= view.top && r.bottom <= view.bottom
      }
      const replay = (el, cl) => {
        el.classList.remove(cl)
        void el.offsetWidth
        el.classList.add(cl)
      }
      // The scoreboard counts the new result first, while it is on screen…
      const boardShown = !boardEl.hidden && seen(boardEl)
      paintBoard({ from: before })
      const card = $(`.bb-card[data-run="${runId}"]`, results)
      const run = store.runs.get(runId)
      if (!card || !run) return
      const others = runsHere().filter(r => r.id !== runId && r.score != null)
      const newBest = run.score != null && others.length > 0 && run.score > Math.max(...others.map(r => r.score))
      const pill = newBest && $(`.bb-board-pill[data-run="${runId}"]`, boardEl)
      if (pill) replay(pill, 'bb-sheen')
      // …then the page brings the card into view: a ring round its picture
      // (the part of the card that reads as the tile), the Results count
      // rolls, and a new best catches the light on its rank badge.
      const land = card => {
        const count = $('[data-count]', results)
        if (count && before?.promptId === promptId) {
          count._value = before.count
          odometer(count, runsHere().length, 480, String)
        }
        replay($('.fl-art', card) || card, 'bb-arrived')
        const badge = newBest && $('.bb-rank', card)
        if (badge) setTimeout(() => badge.isConnected && replay(badge, 'bb-sheen'), 260 * motion.pace)
      }
      const away = !seen(card)
      setTimeout(() => {
        // Look again: the grid may have been painted since.
        const now = $(`.bb-card[data-run="${runId}"]`, results)
        if (!now) return
        if (away) now.scrollIntoView({ block: 'nearest', behavior: motion.still ? 'auto' : 'smooth' })
        land(now)
      }, away && boardShown ? 420 * motion.pace : 0)
    })
    store.on('thumb', ({ runId }) => {
      const r = store.runs.get(runId)
      if (r?.promptId === currentId) refreshThumb(runId)
    })
    store.on('models', () => {
      paintResults()
      paintBoard()
    })
    // The empty results state shows the running stopwatch as step one.
    onTimer(() => {
      if (current() && !runsHere().length) paintResults()
    })

    paintList()
    show(currentId, { animate: false })
    // Text boxes are measured with the final font and at the final width.
    document.fonts?.ready.then(() => {
      grow(title)
      grow(body)
    })
    let measuredWidth = 0
    new ResizeObserver(entries => {
      const w = entries[0].contentRect.width
      if (Math.abs(w - measuredWidth) < 1) return
      measuredWidth = w
      grow(title)
      grow(body)
    }).observe(page)

    return {
      enter() {
        paintList()
        if (!store.prompts.has(currentId)) show(promptList()[0]?.id, { animate: false })
        else paintContext()
      },
      open(arg) {
        const id = Number(arg)
        if (store.prompts.has(id) && id !== currentId) {
          go(id)
          paintList()
        }
      },
      route: () => currentId,
      leave() {
        if (editMode && !drafting()) persist.flush()
      },
      keys: [
        ['Copy the prompt', 'C'],
        ['Edit the prompt', 'E'],
        ['Save the edits', modKey + ' Enter'],
        ['New prompt', 'Alt N'],
        ['Toggle the list', '\\'],
      ],
      commands: () => [
        { label: 'Copy prompt', icon: 'copy', key: 'C', run: () => copyPrompt(null) },
        { label: 'Edit prompt', icon: 'edit', key: 'E', run: () => enterEdit() },
        { label: 'New prompt', icon: 'compose', key: 'Alt N', run: newPrompt },
        { label: 'Add a result for this prompt', icon: 'upload', key: 'N', run: () => addResult({ promptId: currentId }) },
        { label: 'Compare results', icon: 'compare', run: () => workspace('compare', currentId) },
        { label: 'Revision history', icon: 'versions', run: history },
      ],
      key(e, key, mod) {
        if (key === 'c' && !mod && !e.altKey) {
          e.preventDefault()
          copyPrompt($('.bar-slot [data-act=copy]', host))
        } else if (key === 'e' && !mod && !e.altKey) {
          e.preventDefault()
          enterEdit()
        } else if (key === 'escape' && editMode) {
          e.preventDefault()
          if (drafting()) discardEdit()
          else exitEdit()
        } else if (mod && key === 'enter' && editMode) {
          e.preventDefault()
          if (drafting()) saveEdit()
          else exitEdit()
        } else if (key === 'n' && e.altKey) {
          e.preventDefault()
          newPrompt()
        } else if (key === '\\') {
          e.preventDefault()
          toggleList()
        }
      },
    }
  },
})
