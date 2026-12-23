// Bob's Bench: boot the data, then the shell and its workspaces.
import { $, esc, set, editing } from './core/util.js'
import { boot, store, promptList, modelList, runList, api, startSync } from './core/store.js'
import {
  startShell,
  addCommands,
  addBarItem,
  addShellAction,
  addKeys,
  addSettings,
  refreshBarExtras,
  workspace,
  runAppCommand,
  currentWorkspace,
  settingRow,
  settingHead,
  mark,
} from './core/shell.js'
import { menu, rowItem, toast, tgl, btn, modalOpen, confirmButton, announce } from './core/ui.js'
import { icon } from './core/icons.js'
import { addResult, setViewer } from './core/addResult.js'
import { openResult } from './core/viewer.js'
import { catalogPalette } from './core/pickers.js'
import { timerPill, onTimer, stopTimer, startTimer, elapsed, timerState, timerEnabled, setTimerEnabled } from './core/timer.js'
import { clock, relTime, fmtScore, plural } from './core/format.js'
import './apps/overview.js'
import './apps/prompts.js'
import './apps/results.js'
import './apps/compare.js'
import './apps/models.js'
import './apps/leaderboard.js'

setViewer(openResult)

/* ---------- The stopwatch in the bar ---------- */

addBarItem(timerPill)
onTimer(() => refreshBarExtras())
addShellAction('timer', anchor => {
  const t = timerState()
  if (!t) return
  const p = store.prompts.get(t.promptId)
  const m = t.modelId ? store.models.get(t.modelId) : null
  const node = menu(
    anchor,
    [
      [p?.title || 'Prompt', m?.name].filter(Boolean).join(' · '),
      rowItem('upload', 'Add result with this time', () => addResult({ promptId: t.promptId }), { key: 'N' }),
      rowItem('notes', 'Open the prompt', () => workspace('prompts', t.promptId)),
      rowItem('reset', 'Restart the timer', () => startTimer(t.promptId, t.modelId ? { modelId: t.modelId } : {})),
      null,
      rowItem('close', 'Stop the timer', () => stopTimer()),
    ],
    { align: 'right' }
  )
  // The time in the header ticks with the pill (timer.js updates every
  // [data-timer-clock]), so the two never disagree.
  const head = node?.querySelector('.menu-label')
  if (head) head.insertAdjacentHTML('beforeend', ` · <span class="tnum" data-timer-clock>${clock(elapsed() || 0)}</span>`)
})

/* ---------- Global keys, drops and pastes ---------- */

/* The prompt open on the Prompts page, while that page shows: N and a paste
   add a result for it, and the drop overlay names it. Elsewhere Add result
   picks the prompt the stopwatch is timing, else the last one used. */
const shownPrompt = () => store.prompts.get(Number($('.workspace.prompts:not([hidden])')?.dataset.prompt)) || null
const forShown = (options = {}) => ({ promptId: shownPrompt()?.id, ...options })

addKeys((e, key, mod) => {
  if (key === 'n' && !mod && !e.altKey && !e.shiftKey) {
    e.preventDefault()
    addResult(forShown())
    return true
  }
})

const drop = $('#dropzone')
let dragDepth = 0
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files')
/* Say where the output will go: the prompt on screen, else the one the
   stopwatch is timing, and how long ago it was copied. */
function paintDrop() {
  const t = timerState()
  const p = shownPrompt() || (t && store.prompts.get(t.promptId)) || null
  const timed = !!(t && p && t.promptId === p.id)
  const m = timed && t.modelId != null ? store.models.get(t.modelId) : null
  set($('.bb-drop-title', drop), p ? `Drop ${m ? esc(m.name) + '’s output' : 'the output'} for <em>${esc(p.title)}</em>` : 'Drop to add a result')
  set(
    $('.bb-drop-sub', drop),
    timed ? `<span class="bb-pill">${icon('clock', 13)}<span class="tnum" data-timer-clock>${clock(elapsed() || 0)}</span></span><span>since you copied it</span>` : 'HTML, SVG, images or video'
  )
}
/* The dashes divide the edge evenly, so they march round it without a seam. */
function fitEdge() {
  const edge = $('.bb-drop-edge rect', drop)
  const length = edge?.getTotalLength?.()
  if (length > 0) edge.setAttribute('pathLength', Math.round(length / 16) * 16)
}
addEventListener('dragenter', e => {
  if (!hasFiles(e) || modalOpen()) return
  const first = !dragDepth
  if (first) paintDrop()
  dragDepth++
  drop.hidden = false
  if (first) fitEdge()
})
addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) drop.hidden = true
})
addEventListener('dragover', e => {
  if (hasFiles(e)) e.preventDefault()
})
addEventListener('drop', e => {
  dragDepth = 0
  drop.hidden = true
  if (!hasFiles(e) || e.defaultPrevented) return
  e.preventDefault()
  if (modalOpen()) return
  const files = [...e.dataTransfer.files]
  if (files.length) addResult({ file: files[0], extras: files.slice(1) })
})

const looksHtml = t => /^\s*(<!doctype html|<html[\s>]|<svg[\s>])/i.test(t)
addEventListener('paste', e => {
  if (editing(e) || modalOpen()) return
  const files = [...(e.clipboardData?.files || [])]
  if (files.length) {
    e.preventDefault()
    return addResult(forShown({ file: files[0], extras: files.slice(1) }))
  }
  const text = e.clipboardData?.getData('text/plain') || ''
  if (looksHtml(text)) {
    e.preventDefault()
    addResult(forShown({ html: text }))
  }
})

/* ---------- Palette entries ---------- */

function checkedHint() {
  const s = store.sync || {}
  if (s.running) return 'Checking now…'
  if (!s.lastSuccessAt) return 'Never checked'
  const ago = relTime(s.lastSuccessAt)
  return 'Checked ' + (ago === 'Just now' ? 'just now' : ago)
}

addCommands(() => {
  const here = currentWorkspace()
  const t = timerState()
  const counts = new Map()
  for (const r of store.runs.values()) counts.set(r.promptId, (counts.get(r.promptId) || 0) + 1)
  const prompts = promptList()
  const recent = runList()
    .slice(0, 150)
    .map(r => {
      const m = store.models.get(r.modelId)
      const p = store.prompts.get(r.promptId)
      if (!m || !p) return null
      return {
        label: `${m.name} on ${p.title}`,
        icon: 'photo',
        group: 'Results',
        info: [m.creator, p.category, r.reasoning, r.interface].filter(Boolean).join(' '),
        hint: (r.score == null ? 'Not scored' : fmtScore(r.score)) + ' · ' + relTime(r.runAt),
        searchOnly: true,
        verb: 'Open',
        run: () => openResult(r.id),
      }
    })
    .filter(Boolean)
  return [
    { label: 'Add a result', icon: 'upload', key: 'N', run: () => addResult() },
    { label: 'Track a model', icon: 'cube', run: () => catalogPalette({ onPick: m => workspace('models', m.id) }) },
    { label: 'Check for new models', icon: 'reset', hint: checkedHint(), run: checkForModels },
    ...(t ? [{ label: 'Stop the timer', icon: 'clock', hint: clock(elapsed() || 0), run: () => stopTimer() }] : []),
    { label: 'New prompt', icon: 'compose', group: 'Prompts', searchOnly: true, run: () => runAppCommand('prompts', /^new prompt/i) },
    { label: 'Export backup', icon: 'transfers', hint: 'Everything, with files, as JSON', info: 'download save', searchOnly: true, verb: 'Export', run: () => exportBackup(true) },
    ...(here === 'overview'
      ? []
      : [{ label: 'Export results as CSV', icon: 'transfers', hint: 'Overview', info: 'download spreadsheet', searchOnly: true, verb: 'Export', run: () => runAppCommand('overview', /csv/i) }]),
    ...prompts.map(p => ({ label: p.title, icon: 'notes', group: 'Prompts', info: p.category + ' ' + p.body.slice(0, 160), searchOnly: true, verb: 'Open', run: () => workspace('prompts', p.id) })),
    ...prompts.map(p => ({ label: 'Copy “' + p.title + '”', icon: 'copy', group: 'Copy prompt', info: p.category, searchOnly: true, verb: 'Copy', run: () => copyPromptAnywhere(p) })),
    ...prompts
      .filter(p => counts.get(p.id))
      .map(p => ({ label: 'Compare “' + p.title + '”', icon: 'compare', group: 'Compare', info: p.category, hint: plural(counts.get(p.id), 'result'), searchOnly: true, verb: 'Compare', run: () => workspace('compare', p.id) })),
    ...modelList().map(m => ({ label: m.name, icon: 'cube', group: 'Models', info: m.creator, searchOnly: true, verb: 'Open', run: () => workspace('models', m.id) })),
    ...recent,
  ]
})

async function checkForModels() {
  toast('Checking Artificial Analysis and Arena for new models…')
  try {
    await startSync()
  } catch (err) {
    toast(err.message)
  }
}

function exportBackup(say) {
  const a = document.createElement('a')
  a.href = '/api/export'
  a.download = ''
  a.click()
  if (say) toast('Downloading your backup', '', null, { icon: 'transfers' })
}

async function copyPromptAnywhere(p) {
  try {
    await navigator.clipboard.writeText(p.body)
  } catch {
    return workspace('prompts', p.id)
  }
  startTimer(p.id)
  toast(timerEnabled() ? `Copied “${p.title}”. The timer is running.` : `Copied “${p.title}”.`)
}

/* ---------- Settings ---------- */

const SYNC_EVERY = [
  [6, 'Every 6 hours'],
  [12, 'Every 12 hours'],
  [24, 'Once a day'],
  [72, 'Every 3 days'],
  [168, 'Once a week'],
]
const everyLabel = h =>
  h % 168 === 0 ? (h === 168 ? 'Once a week' : `Every ${h / 168} weeks`) : h % 24 === 0 ? (h === 24 ? 'Once a day' : `Every ${h / 24} days`) : h === 1 ? 'Every hour' : `Every ${h} hours`
/* The usual choices, plus the stored value as its own option when it is none of them. */
function intervalOptions(current) {
  const known = SYNC_EVERY.some(([v]) => v === current) || !(current > 0)
  const list = known ? SYNC_EVERY : [...SYNC_EVERY, [current, everyLabel(current)]].sort((a, b) => a[0] - b[0])
  return list.map(([v, label]) => `<option value="${v}"${v === current ? ' selected' : ''}>${esc(label)}</option>`).join('')
}

function keyRow() {
  const s = store.settings
  const status = s.aaKeySet ? `Saved ${s.aaKeyHint}. Data comes from the official API.` : 'Optional. Without a key, the public leaderboard pages are read instead.'
  return `<div class="bb-setting bb-setting-key">
    <div class="bb-setting-text"><span class="bb-setting-label">Artificial Analysis API key</span><small class="bb-setting-hint">${esc(status)}</small></div>
    <div class="bb-setting-field"><input class="field" name="aaKey" type="password" placeholder="${s.aaKeySet ? 'Paste a new key to replace it' : 'Paste your key'}" autocomplete="off" spellcheck="false" aria-label="Artificial Analysis API key"><button type="button" class="btn line sm" data-set="save-key">Save</button>${
      s.aaKeySet ? `<button type="button" class="btn subtle sm" data-set="clear-key">Remove</button>` : ''
    }</div>
  </div>`
}

/* Errors sit under the control they belong to. */
function fieldError(row, message, control) {
  let box = $('.bb-field-error', row)
  if (!box) {
    box = document.createElement('div')
    box.className = 'bb-field-error'
    box.setAttribute('role', 'alert')
    row.append(box)
  }
  set(box, `${icon('alert', 14, 2)}<span>${esc(message)}</span>`)
  if (!control) return
  control.setAttribute('aria-invalid', 'true')
  control.classList.remove('bb-shake')
  void control.offsetWidth
  control.classList.add('bb-shake')
  control.focus()
}
function clearError(row) {
  $('.bb-field-error', row)?.remove()
  for (const el of row.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid')
}
/* A quiet "Saved" beside a control that has no button of its own. */
function savedHere(row) {
  const tag = $('.bb-saved', row)
  if (!tag) return
  clearTimeout(tag.timer)
  tag.classList.add('on')
  tag.timer = setTimeout(() => tag.classList.remove('on'), 1600)
  announce('Saved')
}

addSettings({
  html: () => `
  ${settingHead('Benchmarking')}
  ${settingRow('Start a timer when copying a prompt', tgl('Timer on copy', timerEnabled(), 'set-timer'), 'The time fills in when you add the result')}
  ${settingRow('Back up everything', btn('transfers', 'Export', 'set-export', 'line sm'), 'Prompts, results and every output file in one JSON file')}
  ${settingHead('Model catalog')}
  ${keyRow()}
  ${settingRow('Read public pages when there is no key', tgl('Read public pages', store.settings.aaAllowPages, 'set-pages'))}
  ${settingRow(
    'Check for new models',
    `<span class="bb-saved" aria-hidden="true">${icon('check', 14, 2)}Saved</span><select class="field" name="syncEvery" aria-label="Check for new models">${intervalOptions(Number(store.settings.syncIntervalHours))}</select>`,
    'Checked only when you search for a model, never on page load'
  )}`,
  wire(el) {
    el.addEventListener('change', async e => {
      if (e.target.name !== 'syncEvery') return
      const choice = e.target
      const row = choice.closest('.bb-setting')
      const before = String(store.settings.syncIntervalHours)
      clearError(row)
      try {
        store.settings = await api.patch('/api/settings', { syncIntervalHours: Number(choice.value) })
        savedHere(row)
      } catch (err) {
        choice.value = before
        fieldError(row, err.message, choice)
      }
    })
    el.addEventListener('input', e => {
      if (e.target.name === 'aaKey') clearError(e.target.closest('.bb-setting'))
    })
    el.addEventListener('keydown', e => {
      if (e.target.name === 'aaKey' && e.key === 'Enter') {
        e.preventDefault()
        $('[data-set=save-key]', el)?.click()
      }
    })
    el.addEventListener('click', async e => {
      const b = e.target.closest('button')
      if (!b) return
      const act = b.dataset.set || b.dataset.act
      const row = b.closest('.bb-setting')
      try {
        if (act === 'save-key') {
          const input = $('[name=aaKey]', row)
          const key = input.value.trim()
          clearError(row)
          if (!key) return fieldError(row, 'Paste your key first.', input)
          b.disabled = true
          set(b, '<i class="bb-spin" aria-hidden="true"></i><span>Checking</span>')
          const test = await api.post('/api/settings/test-aa', { key }).catch(err => ({ error: err.message }))
          if (test.error) {
            b.disabled = false
            set(b, 'Save')
            return fieldError(row, test.error, input)
          }
          store.settings = await api.patch('/api/settings', { aaApiKey: key })
          row.outerHTML = keyRow()
          confirmButton($('[data-set=save-key]', el), 'Saved')
          toast(`Key saved (${test.tier} tier). Checking for new models…`)
          startSync()
        }
        if (act === 'clear-key') {
          store.settings = await api.patch('/api/settings', { aaApiKey: '' })
          row.outerHTML = keyRow()
          toast('Key removed')
        }
        if (act === 'set-pages') {
          const on = b.getAttribute('aria-checked') !== 'true'
          b.setAttribute('aria-checked', on)
          try {
            store.settings = await api.patch('/api/settings', { aaAllowPages: on })
          } catch (err) {
            b.setAttribute('aria-checked', !on)
            throw err
          }
        }
        if (act === 'set-timer') {
          const on = !timerEnabled()
          setTimerEnabled(on)
          if (!on) stopTimer()
          b.setAttribute('aria-checked', on)
        }
        if (act === 'set-export') {
          exportBackup(false)
          confirmButton(b, 'Exported', 1600)
        }
      } catch (err) {
        if (act === 'save-key' && b.isConnected) {
          b.disabled = false
          set(b, 'Save')
        }
        toast(err.message)
      }
    })
  },
})

/* ---------- Start ---------- */

try {
  await boot()
  startShell()
} catch (err) {
  fatal(err)
}

/* The start failed: say so plainly, offer a retry, and reconnect on our own
   when the server was only unreachable. */
function fatal(err) {
  const offline = /not reachable/i.test(err.message)
  set(
    document.body,
    `<main class="bb-fatal" role="alert">
      ${mark(40)}
      <h1>Bob’s Bench could not start</h1>
      <p>${esc(err.message)}</p>
      <button class="btn solid" type="button" data-act="retry">${icon('reset', 17)}<span>Try again</span></button>
      <small class="bb-fatal-note">${
        offline ? '<i class="bb-pulse" aria-hidden="true"></i>This page reloads by itself when the server is back.' : 'If it keeps happening, restart Bob’s Bench from your terminal.'
      }</small>
    </main>`
  )
  $('.bb-fatal [data-act=retry]').addEventListener('click', () => location.reload())
  if (!offline) return
  const check = async () => {
    try {
      if ((await fetch('/favicon.svg', { cache: 'no-store' })).ok) return location.reload()
    } catch {}
    setTimeout(check, 3000)
  }
  setTimeout(check, 3000)
}
