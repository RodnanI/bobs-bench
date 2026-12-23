// DOM and value helpers shared by every workspace (from Ply's core).
export const $ = (selector, scope = document) => scope.querySelector(selector)
export const $$ = (selector, scope = document) => Array.from(scope.querySelectorAll(selector))
export const root = document.documentElement

export const esc = value =>
  String(value ?? '').replace(/[&<>"']/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[t])
export const clone = x => JSON.parse(JSON.stringify(x))
export const clamp = (x, min = 0, max = 1) => Math.min(max, Math.max(min, x))
export const mix = (a, b, t) => a + (b - a) * t
export const smooth = t => t * t * (3 - 2 * t)
export const rndId = () => Math.random().toString(36).slice(2, 10)
export const sum = a => a.reduce((s, v) => s + (v || 0), 0)
export const avg = a => (a.length ? sum(a) / a.length : null)
export const set = (el, html) => {
  if (el) el.innerHTML = html
  return el
}
export const editing = e => e.target.closest?.('input,textarea,select,[contenteditable=true]')
export const mac = /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = mac ? '⌘' : 'Ctrl'
const narrowMedia = matchMedia('(max-width:760px)')
export const narrow = () => narrowMedia.matches
export const pxAligned = n => Math.round(n * devicePixelRatio) / devicePixelRatio

const STORE = 'bench.1.'
export function loadData(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(STORE + key)) ?? fallback
  } catch {
    return fallback
  }
}
export function saveData(key, data) {
  try {
    localStorage.setItem(STORE + key, JSON.stringify(data))
  } catch {}
}

export function debounce(fn, ms) {
  let t
  const run = (...args) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...args), ms)
  }
  run.flush = (...args) => {
    clearTimeout(t)
    fn(...args)
  }
  run.cancel = () => clearTimeout(t)
  return run
}

export function saveBlob(content, name, mime = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime })
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 20000)
}
