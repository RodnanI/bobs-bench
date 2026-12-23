// A 0–10 score on Ply's progress marks. A click gives a whole point: the
// mark under the pointer. Half points come from Alt-click, a drag across the
// marks, or ←/→. Keys: 1–9, 0 for 10, arrows, Backspace clears.
// The hint is no hover tooltip (it would cover whatever sits below the
// marks while you aim): it shows on keyboard focus, or when the pointer
// rests on the marks for a while.
import { $, $$, esc, clamp } from './util.js'
import { prefs } from './motion.js'
import { fmtScore } from './format.js'
import { odometer } from './charts.js'
import { drag } from './ui.js'

const HOW = 'Click for a whole point. Alt-click, drag or use the arrow keys for half points.'
const KEYS = 'Type 1–9, or 0 for 10. Arrow keys for half points. Backspace clears.'
const REST = 1400 // ms the pointer rests on the marks before the hint shows
const spoken = v => (v == null ? 'Not rated' : fmtScore(v) + ' out of 10')

export function ratingHtml(value, { label = 'Score', compact = false } = {}) {
  const marks = Array.from({ length: 10 }, (_, i) => `<button type="button" tabindex="-1" data-mark="${i + 1}" aria-hidden="true"></button>`).join('')
  return `<div class="bb-rating ${compact ? 'compact' : ''}" role="slider" tabindex="0" aria-label="${esc(label)}" aria-description="${HOW}" data-how="${HOW}" data-keys="${KEYS}" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${value ?? ''}" aria-valuetext="${spoken(value)}" data-value="${value ?? ''}">
    <div class="ta-marks">${marks}</div><output class="bb-rating-value num tnum">${value == null ? '–' : fmtScore(value)}</output><span class="bb-rating-of">/10</span></div>`
}

export function wireRating(root, onChange) {
  const el = root.matches?.('.bb-rating') ? root : $('.bb-rating', root)
  if (!el) return
  const out = $('output', el)
  const row = $('.ta-marks', el)
  const marks = $$('[data-mark]', el)
  let value = el.dataset.value === '' ? null : Number(el.dataset.value)
  out._value = value // what the readout shows, for the odometer roll

  const show = (v, quick) => {
    if (v == null) {
      out._value = null
      out.textContent = '–'
    } else odometer(out, v, quick ? 300 : 460, fmtScore)
  }
  const paint = (v, preview = false) => {
    marks.forEach((m, i) => {
      const n = i + 1
      const fill = v == null ? 0 : v >= n ? 1 : v >= n - 0.5 ? 0.5 : 0
      m.style.setProperty('--fill', fill)
      m.classList.toggle('lit', fill > 0)
      m.classList.toggle('full', fill === 1)
    })
    show(v, preview)
    el.classList.toggle('previewing', preview)
  }
  const commit = v => {
    value = v == null ? null : clamp(Math.round(v * 2) / 2, 0, 10)
    el.dataset.value = value ?? ''
    el.setAttribute('aria-valuenow', value ?? '')
    el.setAttribute('aria-valuetext', spoken(value))
    paint(value)
    onChange?.(value)
  }
  // The pointer's place on the row of marks: the whole mark under it, or the
  // nearest half when `half` is set.
  const at = (x, half) => {
    const r = row.getBoundingClientRect()
    const raw = clamp((x - r.left) / r.width) * 10
    return half ? clamp(Math.ceil(raw * 2) / 2, 0.5, 10) : clamp(Math.ceil(raw), 1, 10)
  }
  // The hint bubble (see add.css): 'keys' on keyboard focus, 'how' after a rest.
  let rest = 0
  const hint = kind => {
    clearTimeout(rest)
    if (kind && prefs.labels !== false) el.dataset.hint = kind
    else delete el.dataset.hint
  }
  el.addEventListener('focus', () => el.matches(':focus-visible') && hint('keys'))
  el.addEventListener('blur', () => hint(null))

  row.addEventListener('pointermove', e => {
    if (!el.classList.contains('dragging') && e.pointerType !== 'touch') paint(at(e.clientX, e.altKey), true)
    if (e.pointerType === 'mouse' && el.dataset.hint !== 'how') {
      clearTimeout(rest)
      rest = setTimeout(() => !el.classList.contains('dragging') && hint('how'), REST)
    }
  })
  row.addEventListener('pointerleave', () => {
    if (!el.classList.contains('dragging')) paint(value)
    if (el.dataset.hint === 'how') hint(null)
    clearTimeout(rest)
  })
  row.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    hint(null)
    el.focus({ preventScroll: true })
    drag(e, {
      slop: 3,
      cursor: 'ew-resize',
      tap: p => {
        const v = at(p.x, p.e.altKey || e.altKey)
        commit(value === v ? null : v)
      },
      start: () => el.classList.add('dragging'),
      move: p => paint(at(p.x, true), true),
      end: p => {
        el.classList.remove('dragging')
        commit(at(p.x, true))
      },
      cancel: () => {
        el.classList.remove('dragging')
        paint(value)
      },
    })
  })
  el.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    // Once a key scores, the hint has done its job.
    if (/^([0-9]|Arrow(Right|Left|Up|Down)|Backspace|Delete)$/.test(e.key)) hint(null)
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault()
      e.stopPropagation()
      commit(e.key === '0' ? 10 : Number(e.key))
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault()
      commit(Math.min(10, (value ?? 0) + 0.5))
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault()
      commit(Math.max(0, (value ?? 0.5) - 0.5))
    } else if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      commit(null)
    }
  })
  paint(value)
  return {
    get value() {
      return value
    },
    set(v) {
      commit(v)
    },
  }
}
