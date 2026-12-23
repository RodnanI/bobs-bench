// Copying a prompt starts a stopwatch. When the output comes back, the Add
// result dialog laps it (the time freezes while you fill in the form), Save
// stops it and Cancel lets it run on.
import { $$, esc, loadData, saveData } from './util.js'
import { icon } from './icons.js'
import { clock } from './format.js'
import { store } from './store.js'

// { promptId, startedAt, modelId?, lapAt? }
let state = loadData('timer', null)
// A lap belongs to an open Add result dialog, and after a reload there is none.
if (state?.lapAt) {
  delete state.lapAt
  saveData('timer', state)
}
let ticker = 0
const listeners = new Set()
export const onTimer = fn => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export const timerEnabled = () => loadData('timer.enabled', true)
export const setTimerEnabled = on => saveData('timer.enabled', !!on)

/* `modelId` remembers which model the prompt was copied for (the Overview
   heatmap knows), so Add result can preselect it. */
export function startTimer(promptId, { modelId } = {}) {
  if (!timerEnabled() || promptId == null) return
  state = { promptId, startedAt: Date.now(), ...(modelId != null ? { modelId } : {}) }
  changed()
}
/* Freeze the time: the pill and elapsed() hold it until resume or stop. */
export function lapTimer() {
  if (!state) return null
  if (!state.lapAt) {
    state = { ...state, lapAt: Date.now() }
    changed()
  }
  return state
}
export function resumeTimer() {
  if (!state?.lapAt) return
  const { lapAt, ...running } = state
  state = running
  changed()
}
export function stopTimer() {
  if (!state) return
  state = null
  changed()
}
export const timerState = () => state
export function elapsed(promptId) {
  if (!state || (promptId != null && state.promptId !== promptId)) return null
  return ((state.lapAt ?? Date.now()) - state.startedAt) / 1000
}

function changed() {
  saveData('timer', state)
  schedule()
  listeners.forEach(fn => fn(state))
}
/* Tick on the whole second, counted from the start, so the digits never lag. */
function schedule() {
  clearTimeout(ticker)
  if (!state || state.lapAt) return
  const wait = 1000 - ((Date.now() - state.startedAt) % 1000) + 8
  ticker = setTimeout(() => {
    tick()
    schedule()
  }, wait)
}
function tick() {
  if (!state) return
  const text = clock(elapsed())
  // Any element can show the running time: the bar pill, the drop overlay.
  for (const el of $$('.bb-timer .num, [data-timer-clock]')) if (el.textContent !== text) el.textContent = text
}

export function timerPill() {
  if (!state) return ''
  const prompt = store.prompts.get(state.promptId)
  const title = prompt?.title || 'Prompt'
  const lapped = !!state.lapAt
  // A pill that just appeared slides in once (see add.css).
  const fresh = !lapped && Date.now() - state.startedAt < 700
  return `<button type="button" class="bb-timer hit${lapped ? ' lapped' : ''}${fresh ? ' fresh' : ''}" data-shell="timer" aria-label="Stopwatch for ${esc(title)}" data-tip="${lapped ? 'Paused while you add the result' : 'Time since you copied this prompt'}"><i class="bb-pulse" aria-hidden="true"></i><span class="num tnum">${clock(elapsed())}</span><span class="clip">${esc(title)}</span>${icon('down', 13, 2)}</button>`
}

if (state) schedule()
