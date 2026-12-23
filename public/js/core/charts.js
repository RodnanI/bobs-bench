// Canvas charts in Ply's visual language: grey tones on #111, Geist labels,
// hairline grids, a peak annotation and one white highlight on hover.
import { clamp, mix, smooth, esc, $ } from './util.js'
import { motion, timed, slow } from './motion.js'

export const TONES = ['#efefef', '#a5a5a5', '#757575', '#525252', '#363636']
export const baseStyle = (size = 11, weight = 450) => weight + ' ' + size + 'px Geist, sans-serif'

export function resolution(el, background = '#111', scale = 2) {
  const ctx = el.getContext('2d')
  const w = el.clientWidth
  const h = el.clientHeight
  const d = Math.min(devicePixelRatio || 1, scale)
  const width = Math.round(w * d)
  const height = Math.round(h * d)
  if (el.width !== width || el.height !== height) {
    el.width = width
    el.height = height
  }
  ctx.setTransform(d, 0, 0, d, 0, 0)
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, w, h)
  } else ctx.clearRect(0, 0, w, h)
  ctx.font = baseStyle()
  return { ctx, w, h }
}
export function label(c, text, x, y, color = '#959595', align = 'center', font = baseStyle(11)) {
  c.fillStyle = color
  c.font = font
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillText(text, x, y)
}
export function segment(c, x, y, u, v, color, width = 1) {
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(u, v)
  c.strokeStyle = color
  c.lineWidth = width
  c.stroke()
}
export function dot(c, x, y, r, fill, edge, weight = 1.5) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
  if (edge) {
    c.lineWidth = weight
    c.strokeStyle = edge
    c.stroke()
  }
}
export function tone(l) {
  const v = Math.round(clamp(l, 0, 255))
  return 'rgb(' + v + ',' + v + ',' + v + ')'
}
const lerpArray = (a, b, t) => a.map((v, i) => mix(v, b[i] ?? 0, t))
export function shrink(c, text, space) {
  if (c.measureText(text).width <= space) return text
  let t = text
  while (t.length > 1 && c.measureText(t + '…').width > space) t = t.slice(0, -1)
  return t + '…'
}
/* Break a label into at most `max` lines by words; the last line gets the ellipsis. */
export function wrapText(c, text, space, max = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean)
  const lines = []
  let line = ''
  for (let i = 0; i < words.length; i++) {
    const next = line ? line + ' ' + words[i] : words[i]
    if (!line || c.measureText(next).width <= space) {
      line = next
      continue
    }
    lines.push(line)
    if (lines.length === max - 1) {
      line = words.slice(i).join(' ')
      break
    }
    line = words[i]
  }
  if (line) lines.push(line)
  return lines.map(l => shrink(c, l, space))
}

/* Monotone cubic interpolation: no invented peaks between observations. */
export function interp(values, x) {
  const i = Math.floor(x)
  const u = x - i
  const b = values[i] || 0
  const c = values[i + 1] || 0
  const a = values[i - 1] || 0
  const d = values[i + 2] || 0
  const left = (b - a) * (c - b) > 0 ? (2 * (b - a) * (c - b)) / (c - a) : 0
  const right = (c - b) * (d - c) > 0 ? (2 * (c - b) * (d - c)) / (d - b) : 0
  return b + (c - b) * smooth(u) + u * (1 - u) * ((1 - u) * left - u * right)
}

/* Nice axis ticks. */
export function ticks(lo, hi, count = 4) {
  if (!(hi > lo)) return [lo]
  const span = hi - lo
  const step0 = span / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map(s => s * mag).find(s => span / s <= count + 0.5) || mag * 10
  const out = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10))
  return out
}
export function logTicks(lo, hi) {
  const out = []
  for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) {
    for (const m of [1, 3]) {
      const v = m * 10 ** e
      if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v)
    }
  }
  return out
}
/* Calendar ticks: month starts, every few months, or years, whichever fits.
   A span of under two months gets day ticks instead (every 1, 2, 7 or 14
   days), so a short history still reads as dates; `label` names them. */
const dayLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' })
export function dateTicks(lo, hi, count = 6) {
  const DAY = 86400000
  const days = (hi - lo) / DAY
  if (days < 56) {
    const step = [1, 2, 7, 14].find(s => days / s <= count) || 14
    const d = new Date(lo)
    d.setHours(0, 0, 0, 0)
    // Weekly ticks fall on Mondays, so the labels keep a rhythm.
    if (step === 7 || step === 14) while (d.getDay() !== 1) d.setDate(d.getDate() + 1)
    const out = []
    for (let i = 0; i < 80 && +d <= hi; i++) {
      if (+d >= lo) out.push(+d)
      d.setDate(d.getDate() + step)
    }
    return { ticks: out, step: 0, label: t => dayLabel.format(t) }
  }
  const months = days / 30.44
  const step = [1, 2, 3, 6, 12, 24].find(s => months / s <= count) || 48
  const d = new Date(lo)
  let y = d.getFullYear()
  let m = d.getMonth() + 1
  m = Math.ceil(m / step) * step
  const out = []
  for (let i = 0; i < 80; i++) {
    const t = +new Date(y, m, 1)
    if (t > hi) break
    if (t >= lo) out.push(t)
    m += step
  }
  return { ticks: out, step, label: null }
}

/* ---------- A plot surface: canvas, hover, tooltip and entrance ---------- */

export class Plot {
  constructor(host, { background = '#111', onHover, onClick, cursor = 'crosshair' } = {}) {
    this.host = host
    this.canvas = host.querySelector('canvas')
    this.tipEl = host.querySelector('.tk-tip')
    this.background = background
    this.k = 1
    this.hover = null
    this.strength = 0
    this.view = null
    this.prev = null
    this.fade = 1
    this.anim = {}
    this.hoverAnim = {}
    this.onHover = onHover
    this.onClick = onClick
    this.canvas.style.cursor = cursor
    this.canvas.addEventListener('pointermove', e => this.pointer(e))
    this.canvas.addEventListener('pointerleave', () => this.leave())
    this.canvas.addEventListener('click', e => {
      const hit = this.view?.hit?.(this.point(e))
      if (hit) this.onClick?.(hit)
    })
    new ResizeObserver(() => this.draw()).observe(this.canvas)
  }
  point(e) {
    const r = this.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  /* Show a view. Switching fades the old one out while the new one grows in. */
  show(view, { entrance = true, duration = 640 } = {}) {
    this.leave(true)
    if (this.view && entrance && !motion.still) {
      this.prev = this.view
      this.fade = 0
    } else this.prev = null
    this.view = view
    if (!entrance || motion.still) {
      this.k = 1
      this.fade = 1
      this.draw()
      return
    }
    this.k = 0
    timed(
      this.anim,
      duration,
      t => {
        this.k = slow(t)
        this.fade = clamp(t * 2.2)
        this.draw()
      },
      () => {
        this.prev = null
        this.draw()
      },
      t => t
    )
  }
  draw() {
    if (!this.canvas.isConnected || !this.canvas.clientWidth) return
    const { ctx, w, h } = resolution(this.canvas, this.background)
    if (this.prev && this.fade < 1) {
      ctx.globalAlpha = 1 - this.fade
      this.prev.draw(ctx, w, h, 1, null, 0)
      ctx.globalAlpha = 1
    }
    if (this.view) {
      ctx.globalAlpha = this.prev ? this.fade : 1
      this.view.draw(ctx, w, h, this.k, this.hover, this.strength)
      ctx.globalAlpha = 1
    }
  }
  pointer(e) {
    if (!this.view?.hit || this.k < 0.6) return
    const p = (this.at = this.point(e))
    const hit = this.view.hit(p)
    this.canvas.style.cursor = hit?.clickable ? 'pointer' : this.view.cursor || 'crosshair'
    if (!hit) return this.leave()
    const same = this.hover && hit.id === this.hover.id
    this.hover = hit
    if (!same) {
      const from = this.strength
      timed(this.hoverAnim, 150, t => {
        this.strength = mix(from, 1, t)
        this.draw()
      })
    } else this.draw()
    this.tip(hit, p)
    this.onHover?.(hit)
  }
  /* Read the hovered spot again after its data changed (e.g. a click acted on it). */
  rehover() {
    if (!this.hover || !this.at || !this.view?.hit) return this.draw()
    const hit = this.view.hit(this.at)
    if (!hit) return this.leave(true)
    this.hover = hit
    this.canvas.style.cursor = hit.clickable ? 'pointer' : this.view.cursor || 'crosshair'
    this.draw()
    this.tip(hit, this.at)
  }
  leave(immediate = false) {
    if (!this.hover) return
    this.hover = null
    if (this.tipEl) this.tipEl.hidden = true
    this.onHover?.(null)
    if (immediate) {
      this.strength = 0
      return
    }
    const from = this.strength
    timed(this.hoverAnim, 160, t => {
      this.strength = mix(from, 0, t)
      this.draw()
    })
  }
  tip(hit, p) {
    const el = this.tipEl
    if (!el || !hit.tip) return
    el.innerHTML = hit.tip
    el.hidden = false
    const w = el.offsetWidth
    const h = el.offsetHeight
    const W = this.canvas.clientWidth
    const H = this.canvas.clientHeight
    const ax = hit.x ?? p.x
    const ay = hit.y ?? p.y
    let x = ax + 18
    if (x + w > W - 4) x = ax - w - 18
    let y = ay - h / 2
    y = clamp(y, 2, Math.max(2, H - h - 2))
    el.style.transform = `translate(${Math.max(2, x)}px,${y}px)`
  }
}

export function tipHtml(head, value, sub = '', side = '') {
  return `<div class="between"><span class="tk-pop-time clip">${esc(head)}</span>${side ? `<span class="num clip">${esc(side)}</span>` : ''}</div><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`
}

/* ---------- Terrain: one ridge per row, oldest at the back ---------- */

export function ridgeView({ rows, columns, peakText, emptyText, tip, rowTitle = '', columnTitle = '' }) {
  // rows: [{ id, label, values: [0..1 | null] }], columns: [label]
  const n = rows.length
  const ticksN = Math.max(1, columns.length)
  let mesh = null
  function layout(w, h, foot = 29) {
    const compact = w < 600
    const labelSpace = compact ? 66 : Math.min(150, w * 0.13)
    const x0 = labelSpace
    const x1 = w - 13
    const top = 18
    const bottom = h - foot
    const width = x1 - x0
    const height = bottom - top
    const skew = Math.min(width * 0.183, h * 0.72)
    const lean = Math.min(h * 0.12, width * 0.046)
    const left = x0 + (compact ? 0 : 16)
    const right = x1 - 6
    const side = right - left - skew
    const depth = Math.max(30, height * 0.636 - lean * 0.38)
    const floor = bottom - 9
    const y0 = floor - depth
    const px = (z, u) => left + skew * (1 - z) + side * u
    const py = (z, u) => y0 + z * depth - lean * u
    // Keep the tallest peak below the top edge.
    let elevation = height * 0.477
    const spacing = Math.max(1, n - 1)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < ticksN; j++) {
        const v = rows[i].values[j] || 0
        if (v > 0.02) elevation = Math.min(elevation, (py(i / spacing, (j + 0.5) / ticksN) - 13) / v)
      }
    return { px, py, elevation, compact, spacing }
  }
  function profile(c, p, row, z, amplitude) {
    const sx = p.px(z, 0)
    const dx = (p.px(z, 1) - sx) / ticksN
    const sy = p.py(z, 0)
    const dy = (p.py(z, 1) - sy) / ticksN
    c.beginPath()
    c.moveTo(sx, sy)
    let x = sx
    let y = sy
    let prev = 0
    for (let j = 0; j <= ticksN; j++) {
      const v = row[j] || 0
      const old = row[j - 1] || 0
      const next = row[j + 1] || 0
      const delta = v - old
      const slope = delta * (next - v) > 0 ? (2 * delta * (next - v)) / (next - old) : 0
      const distance = j === 0 || j === ticksN ? 0.5 : 1
      const X = sx + Math.min(j + 0.5, ticksN) * dx
      const Y = sy + Math.min(j + 0.5, ticksN) * dy - amplitude * v
      if (!old && !v) c.lineTo(X, Y)
      else
        c.bezierCurveTo(
          x + (dx * distance) / 3,
          y + ((dy - prev * amplitude) * distance) / 3,
          X - (dx * distance) / 3,
          Y - ((dy - amplitude * slope) * distance) / 3,
          X,
          Y
        )
      x = X
      y = Y
      prev = slope
    }
  }
  return {
    cursor: 'crosshair',
    draw(c, w, h, k, hover, strength) {
      if (!n) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(13))
      // Prompt names take a second line when they don't fit on one.
      const colFont = baseStyle(w < 600 ? 10 : 11.4)
      c.font = colFont
      let p = layout(w, h)
      const colSpace = (p.px(1, 1) - p.px(1, 0)) / ticksN
      const step = Math.max(1, Math.ceil(64 / Math.max(1, colSpace)))
      const colLines = columns.map((text, j) => (j % step ? null : wrapText(c, text, colSpace * step - 8, 2)))
      const lineH = p.compact ? 12 : 13.5
      if (colLines.some(l => l?.length > 1)) p = layout(w, h, 29 + lineH)
      mesh = p
      const amplitude = p.elevation * k
      const alpha = c.globalAlpha
      const activeRow = hover?.row ?? -1
      // Reference lines for each column on the floor plane.
      for (let j = 0; j <= ticksN; j++) {
        const u = j / ticksN
        segment(c, p.px(0, u), p.py(0, u), p.px(1, u), p.py(1, u), '#ffffff17', 0.75)
      }
      const gap = p.compact ? 6 : 11
      // Tightly packed rows get a slightly smaller label.
      const rowGap = n > 1 ? (p.py(1, 0) - p.py(0, 0)) / (n - 1) : 99
      const rowFont = on => baseStyle(p.compact ? 9.5 : rowGap < 14 ? 10.6 : 11.4, on ? 600 : 450)
      const rowAt = i => {
        const z = n === 1 ? 1 : i / p.spacing
        const y = p.py(z, 0)
        let x = p.px(z, 0)
        // A taller ridge in front can hide the start of this row. Keep the
        // label left of every ridge that reaches its height (as in Ply).
        for (let j = i + 1; j < n; j++) {
          const zj = j / p.spacing
          if (p.py(zj, 0) - amplitude > y + 8) break
          if (p.px(zj, 0) >= x) continue
          const vals = rows[j].values
          for (let k = 0; k < ticksN && p.px(zj, k / ticksN) < x; k++) {
            if (p.py(zj, (k + 0.5) / ticksN) - amplitude * (vals[k] || 0) <= y + 7) {
              x = Math.min(x, p.px(zj, k / ticksN))
              break
            }
          }
        }
        return { i, x, y }
      }
      // Label every row that has room, from the front row back.
      const placed = []
      const room = p.compact ? 10 : 11.5
      for (let i = n - 1; i >= 0; i--) {
        const at = rowAt(i)
        if (!placed.length || placed.at(-1).y - at.y >= room) placed.push(at)
      }
      const back = placed.at(-1)
      if (activeRow >= 0 && !placed.some(q => q.i === activeRow)) placed.push({ ...rowAt(activeRow), over: true })
      for (const { i, x, y, over } of placed) {
        const on = activeRow === i
        c.font = rowFont(on)
        const text = shrink(c, rows[i].label, Math.max(24, x - gap - 4))
        if (over) {
          c.fillStyle = '#111'
          c.fillRect(x - gap - c.measureText(text).width - 4, y - 8, c.measureText(text).width + 8, 16)
        }
        segment(c, x - gap * 0.56, y, x, y, '#555', 1)
        c.globalAlpha = alpha * (activeRow >= 0 && !on ? 1 - 0.6 * strength : 1)
        label(c, text, x - gap, y, on ? '#fff' : '#aaa', 'right', rowFont(on))
        c.globalAlpha = alpha
      }
      // Axis titles: the models stack up the left, the prompts run along the front.
      if (rowTitle && back) label(c, rowTitle, back.x - gap, back.y - (p.compact ? 16 : 20), '#7d7d7d', 'right', baseStyle(p.compact ? 9.5 : 11, 500))
      const sub = n < 10 ? 7 : n < 22 ? 4 : n <= 40 ? 2 : 1
      let high = { v: 0, i: 0, j: 0 }
      c.lineJoin = 'round'
      c.lineCap = 'round'
      const dense = n > 38
      for (let s = 0; s <= (n - 1) * sub; s++) {
        const i = Math.floor(s / sub)
        const z = n === 1 ? 1 : s / sub / p.spacing
        const offset = s / sub - i
        const series = rows[i].values.map(v => v || 0)
        const next = rows[i + 1]?.values.map(v => v || 0) || series
        const values = offset === 0 ? series : lerpArray(series, next, smooth(offset))
        if (!offset) for (let j = 0; j < ticksN; j++) if (values[j] > high.v) high = { v: values[j], i, j }
        const closeness = activeRow < 0 ? 0 : Math.max(0, 1 - Math.abs(activeRow - i - offset)) * strength
        profile(c, p, values, z, amplitude)
        const muted = activeRow >= 0 ? 1 - 0.36 * strength + 0.36 * closeness : 1
        c.globalAlpha = alpha
        c.fillStyle = tone(21 + 6 * z + 17 * closeness)
        c.fill()
        c.globalAlpha = alpha * muted
        c.strokeStyle = offset > 0 ? tone(62 + 27 * z) : tone(137 + 105 * z)
        c.lineWidth = offset ? 0.8 : dense ? 0.85 : p.compact ? 1.05 : 1.32
        c.stroke()
      }
      c.globalAlpha = alpha
      // Retrace the hovered row in white above everything else.
      if (activeRow >= 0 && rows[activeRow]) {
        const z = n === 1 ? 1 : activeRow / p.spacing
        const row = rows[activeRow].values.map(v => v || 0)
        const j = hover.col
        const u = (j + 0.5) / ticksN
        const ax = p.px(z, u)
        const ay = p.py(z, u) - amplitude * interp(row, j)
        c.globalAlpha = strength * alpha
        profile(c, p, row, z, amplitude)
        c.lineWidth = 4.8
        c.strokeStyle = '#111d'
        c.stroke()
        c.lineWidth = 1.7
        c.strokeStyle = '#fff'
        c.stroke()
        c.setLineDash([3, 4])
        segment(c, ax, ay, ax, p.py(z, u), '#d2d2d2')
        segment(c, ax, p.py(z, u), p.px(1, u), p.py(1, u), '#ffffff77')
        c.setLineDash([])
        dot(c, ax, ay, 4.4, '#111', '#fff', 2)
        hover.x = ax
        hover.y = ay
        c.globalAlpha = alpha
      }
      // The highest point gets a leader line and a label when nothing is hovered.
      if (k > 0.6 && high.v > 0.05 && peakText && (!hover || strength < 1)) {
        const z = n === 1 ? 1 : high.i / p.spacing
        const u = (high.j + 0.5) / ticksN
        const ax = p.px(z, u)
        const ay = p.py(z, u) - amplitude * high.v
        c.globalAlpha = alpha * (1 - strength) * clamp((k - 0.6) / 0.4)
        const font = baseStyle(p.compact ? 10.3 : 11.6, 500)
        const txt = peakText(high.i, high.j)
        c.font = font
        const tw = c.measureText(txt).width
        const placeRight = ax + tw + 23 < w
        const x = clamp(placeRight ? ax + 14 : ax - 14, placeRight ? 3 : tw + 10, placeRight ? w - tw - 10 : w - 3)
        const cap = Math.max(10, ay - 33)
        segment(c, ax, ay, x, cap, '#b0b0b0', 0.9)
        c.fillStyle = '#111'
        c.fillRect(placeRight ? x : x - tw - 10, cap - 10, tw + 10, 20)
        label(c, txt, x + (placeRight ? 5 : -5), cap, '#e2e2e2', placeRight ? 'left' : 'right', font)
        dot(c, ax, ay, 3.1, 'white', '#111', 1.5)
        c.globalAlpha = alpha
      }
      // Column labels along the front edge, then the axis title past its end.
      const colY = p.compact ? 15 : 21
      for (let j = 0; j < ticksN; j += step) {
        const u = (j + 0.5) / ticksN
        const on = hover?.col === j && strength > 0.5
        ;(colLines[j] || []).forEach((text, li) => label(c, text, p.px(1, u), p.py(1, u) + colY + li * lineH, on ? '#fff' : '#a6a6a6', 'center', colFont))
      }
      if (columnTitle) {
        const font = baseStyle(p.compact ? 9.5 : 11, 500)
        c.font = font
        const end = p.px(1, 1) + (p.compact ? 10 : 16)
        if (end + c.measureText(columnTitle).width < w - 4) label(c, columnTitle, end, p.py(1, 1) + colY, '#7d7d7d', 'left', font)
      }
      c.lineCap = 'butt'
    },
    hit({ x, y }) {
      if (!mesh || !n) return null
      const p = mesh
      // Pick the row whose baseline at this x is closest above the pointer.
      let best = null
      for (let i = 0; i < n; i++) {
        const z = n === 1 ? 1 : i / p.spacing
        const u = clamp((x - p.px(z, 0)) / (p.px(z, 1) - p.px(z, 0)), 0, 0.9999)
        const j = clamp(Math.floor(u * ticksN), 0, ticksN - 1)
        const base = p.py(z, u)
        const v = rows[i].values[j] || 0
        const top = base - p.elevation * v
        const d = y > base ? (y - base) * 2.2 : y < top ? (top - y) * 1.2 : 0
        const score = d + Math.abs(y - (base + top) / 2) * 0.05
        if (!best || score < best.score) best = { score, i, j }
      }
      if (!best || best.score > 60) return null
      return { id: best.i + ':' + best.j, row: best.i, col: best.j, ...(tip?.(best.i, best.j) || {}) }
    },
  }
}

/* ---------- Heatmap: rows × columns ---------- */

export function heatView({ rows, columns, cell, emptyText, maxCell = [220, 56], reserve = 0, onLayout }) {
  // cell(i, j) => { v: 0..1 | null, text, alt: longer text when it fits, hit, running, ring: 0..1 while it rings }
  // v == null is a pair nobody tested: a dotted outline that offers "+" on
  // hover, or, while a timer runs for it, a solid outline with the time.
  // reserve keeps space free under the grid for a note in the DOM, which
  // onLayout({ top, bottom }) can place right under the column labels.
  let box = null
  return {
    cursor: 'pointer',
    draw(c, w, h, k, hover, strength) {
      if (!rows.length || !columns.length) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(13))
      const compact = w < 600
      const size = compact ? 10 : 11.4
      const labelSpace = compact ? 70 : Math.min(170, w * 0.15)
      const room = w - 10 - labelSpace
      const cw = Math.min(room / columns.length, maxCell[0])
      // Prompt names take a second line before they shorten.
      c.font = baseStyle(size)
      const step = Math.max(1, Math.ceil(64 / cw))
      const lines = columns.map((text, j) => (j % step ? null : wrapText(c, text, cw * step - 8, 2)))
      const lineH = compact ? 12 : 13.5
      const foot = (compact ? 24 : 28) + (lines.some(l => l?.length > 1) ? lineH : 0)
      const tall = Math.max(20, h - 10 - foot - reserve)
      const ch = Math.min(tall / rows.length, maxCell[1])
      // A few cells sit together in the middle instead of stretching out.
      const x0 = labelSpace + Math.max(0, (room - cw * columns.length) / 2)
      const top = 10 + Math.max(0, (tall - ch * rows.length) / 2)
      const bottom = top + ch * rows.length
      // Big cells (few results) get bigger digits.
      const digits = clamp(ch * 0.27, compact ? 10 : 11.5, 15)
      onLayout?.({ top, bottom: bottom + foot })
      const gapX = Math.min(4, cw * 0.12)
      const gapY = Math.min(4, ch * 0.14)
      const r = Math.min(5, cw * 0.2, ch * 0.2)
      const every = Math.max(1, Math.ceil(13 / ch))
      const alpha = c.globalAlpha
      let ring = null
      box = { x0, top, cw, ch }
      for (let i = 0; i < rows.length; i++) {
        const y = top + i * ch
        const on = hover?.row === i && strength > 0.3
        if (i % every === 0 || on) {
          const font = baseStyle(size, on ? 600 : 450)
          c.font = font
          label(c, shrink(c, rows[i].label, labelSpace - 14), x0 - 10, y + ch / 2, on ? '#fff' : '#aaa', 'right', font)
        }
        for (let j = 0; j < columns.length; j++) {
          const x = x0 + j * cw
          const d = cell(i, j)
          const e = smooth(clamp((k - ((i + j) / (rows.length + columns.length)) * 0.45) / 0.55))
          const isHover = hover?.row === i && hover?.col === j
          const inset = (1 - e) * Math.min(cw, ch) * 0.3
          const bx = x + gapX / 2 + inset
          const by = y + gapY / 2 + inset
          const bw = cw - gapX - inset * 2
          const bh = ch - gapY - inset * 2
          if (bw < 2 || bh < 2) continue
          const cx = x + cw / 2
          const cy = y + ch / 2
          if (d?.v == null) {
            const lift = isHover ? strength : 0
            c.beginPath()
            c.roundRect(Math.round(bx) + 0.5, Math.round(by) + 0.5, Math.round(bw) - 1, Math.round(bh) - 1, r)
            if (d?.running) {
              c.fillStyle = '#ffffff0a'
              c.fill()
              c.strokeStyle = `rgba(255,255,255,${0.45 + 0.4 * lift})`
              c.lineWidth = 1
              c.stroke()
              if (e > 0.8) {
                c.globalAlpha = alpha * clamp((e - 0.8) * 5)
                const font = baseStyle(digits, 520)
                c.font = font
                const tw = c.measureText(d.running).width
                const fits = bw > tw + 30 && bh > 13
                const dx = fits ? -(tw + 10) / 2 : 0
                dot(c, cx + dx, cy, 2.6, '#f2f2f2')
                if (fits) label(c, d.running, cx + dx + 8, cy, '#e8e8e8', 'left', font)
                c.globalAlpha = alpha
              }
            } else {
              if (lift) {
                c.fillStyle = `rgba(255,255,255,${0.045 * lift})`
                c.fill()
              }
              c.setLineDash([1, 3])
              c.strokeStyle = `rgba(255,255,255,${0.17 + 0.43 * lift})`
              c.lineWidth = 1
              c.stroke()
              c.setLineDash([])
              if (lift > 0.02 && bw > 12 && bh > 10) {
                const s = Math.min(4.5, bw * 0.2, bh * 0.25)
                c.globalAlpha = alpha * lift
                segment(c, cx - s, cy, cx + s, cy, '#ededed', 1.5)
                segment(c, cx, cy - s, cx, cy + s, '#ededed', 1.5)
                c.globalAlpha = alpha
              }
            }
          } else {
            const dim = hover && !isHover ? 1 - 0.25 * strength : 1
            const fill = (38 + 214 * d.v) * dim
            c.beginPath()
            c.roundRect(bx, by, bw, bh, r)
            c.fillStyle = tone(fill)
            c.fill()
            if (isHover) {
              c.strokeStyle = '#fff'
              c.lineWidth = 1.6
              c.stroke()
            }
            if (cw > 28 && ch > 15 && e > 0.8 && d.text) {
              c.globalAlpha = alpha * clamp((e - 0.8) * 5)
              const font = baseStyle(digits, digits > 12 ? 560 : 540)
              c.font = font
              // A longer note (e.g. "Not rated") replaces the glyph when it fits.
              const alt = d.alt && bw > c.measureText(d.alt).width + 18
              // Dark digits on light cells (above 50% lightness), light digits on dark ones.
              label(c, alt ? d.alt : d.text, cx, cy, alt ? '#8f8f8f' : fill >= 119 ? '#141414' : '#e6e6e6', 'center', alt ? baseStyle(Math.min(digits, 12.5), 480) : font)
              c.globalAlpha = alpha
            }
            if (d.ring != null) ring = { bx, by, bw, bh, t: d.ring }
          }
        }
      }
      // A cell that just got its result rings once, over its neighbours.
      if (ring) {
        const { bx, by, bw, bh, t } = ring
        const out = 2 + 9 * t
        c.beginPath()
        c.roundRect(bx - 1.5, by - 1.5, bw + 3, bh + 3, r + 1.5)
        c.strokeStyle = `rgba(255,255,255,${0.9 * (1 - t) ** 0.7})`
        c.lineWidth = 1.5
        c.stroke()
        c.beginPath()
        c.roundRect(bx - out, by - out, bw + out * 2, bh + out * 2, r + out)
        c.strokeStyle = `rgba(255,255,255,${0.22 * (1 - t)})`
        c.lineWidth = 1
        c.stroke()
      }
      for (let j = 0; j < columns.length; j += step) {
        const on = hover?.col === j && strength > 0.3
        ;(lines[j] || []).forEach((text, li) => label(c, text, x0 + (j + 0.5) * cw, bottom + 16 + li * lineH, on ? '#fff' : '#a6a6a6', 'center', baseStyle(size)))
      }
    },
    hit({ x, y }) {
      if (!box) return null
      const j = Math.floor((x - box.x0) / box.cw)
      const i = Math.floor((y - box.top) / box.ch)
      if (i < 0 || j < 0 || i >= rows.length || j >= columns.length) return null
      const d = cell(i, j)
      return {
        id: i + ':' + j,
        row: i,
        col: j,
        x: box.x0 + (j + 0.5) * box.cw,
        y: box.top + (i + 0.5) * box.ch,
        clickable: d?.v != null,
        ...(d?.hit || {}),
      }
    },
  }
}

/* ---------- Scatter with optional frontier, log axes and labels ---------- */

export function scatterView({
  points, // [{ id, x, y, label, strong, size, tip }]
  xLabel = v => v,
  yLabel = v => v,
  xLog = false,
  yLog = false,
  xDomain,
  yDomain,
  frontier = false, // 'up' keeps the running maximum of y along x
  frontierFlip = false,
  xDates = false,
  labels = 6,
  emptyText,
  xTitle = '',
  yTitle = '',
}) {
  let geo = null
  let layout = null
  const ok = p => Number.isFinite(p.x) && Number.isFinite(p.y) && (!xLog || p.x > 0) && (!yLog || p.y > 0)
  const data = points.filter(ok)
  const fx = xLog ? Math.log10 : v => v
  const fy = yLog ? Math.log10 : v => v
  function domain() {
    const xs = data.map(p => p.x)
    const ys = data.map(p => p.y)
    let [xlo, xhi] = xDomain || [Math.min(...xs), Math.max(...xs)]
    let [ylo, yhi] = yDomain || [Math.min(...ys), Math.max(...ys)]
    if (xlo === xhi) [xlo, xhi] = xLog ? [xlo / 2, xhi * 2] : [xlo - 1, xhi + 1]
    if (ylo === yhi) [ylo, yhi] = yLog ? [ylo / 2, yhi * 2] : [ylo - 1, yhi + 1]
    if (!xDomain) {
      const pad = (fx(xhi) - fx(xlo)) * 0.04
      ;[xlo, xhi] = xLog ? [10 ** (fx(xlo) - pad), 10 ** (fx(xhi) + pad)] : [xlo - pad, xhi + pad]
    }
    if (!yDomain) {
      const pad = (fy(yhi) - fy(ylo)) * 0.08
      ;[ylo, yhi] = yLog ? [10 ** (fy(ylo) - pad), 10 ** (fy(yhi) + pad)] : [ylo - pad, yhi + pad]
    }
    return { xlo, xhi, ylo, yhi }
  }
  return {
    cursor: 'crosshair',
    draw(c, w, h, k, hover, strength) {
      if (!data.length) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(13))
      const { xlo, xhi, ylo, yhi } = domain()
      const compact = w < 600
      // The y title runs up the axis, beside its ticks, so it never reads as a
      // caption of the big number above the chart.
      const x0 = (compact ? 40 : 56) + (yTitle ? 16 : 0)
      const x1 = w - 16
      const top = 14
      const bottom = h - 30
      const sx = v => x0 + ((fx(v) - fx(xlo)) / (fx(xhi) - fx(xlo))) * (x1 - x0)
      const sy = v => bottom - ((fy(v) - fy(ylo)) / (fy(yhi) - fy(ylo))) * (bottom - top)
      geo = { sx, sy, x0, x1, top, bottom }
      const alpha = c.globalAlpha
      // Grid
      const yt = yLog ? logTicks(ylo, yhi) : ticks(ylo, yhi, Math.max(3, Math.floor((bottom - top) / 60)))
      for (const v of yt) {
        const y = sy(v)
        if (y < top - 1 || y > bottom + 1) continue
        segment(c, x0, y, x1, y, '#ffffff12')
        label(c, yLabel(v), x0 - 10, y, '#999', 'right')
      }
      const dates = xDates ? dateTicks(xlo, xhi, Math.max(3, Math.floor((x1 - x0) / 110))) : null
      const xt = dates ? dates.ticks : xLog ? logTicks(xlo, xhi) : ticks(xlo, xhi, Math.max(3, Math.floor((x1 - x0) / 110)))
      const tickText = dates?.label || xLabel
      for (const v of xt) {
        const x = sx(v)
        if (x < x0 - 1 || x > x1 + 1) continue
        segment(c, x, bottom, x, bottom + 4, '#555')
        label(c, tickText(v), x, bottom + 17, '#aaa')
      }
      segment(c, x0, bottom, x1, bottom, '#4b4b4b')
      const titles = []
      c.font = baseStyle(11)
      if (yTitle) {
        c.save()
        c.translate(7, (top + bottom) / 2)
        c.rotate(-Math.PI / 2)
        label(c, yTitle, 0, 0, '#8b8b8b', 'center', baseStyle(11))
        c.restore()
      }
      if (xTitle) {
        label(c, xTitle, x1, bottom - 10, '#8b8b8b', 'right', baseStyle(11))
        titles.push({ l: x1 - c.measureText(xTitle).width - 4, r: x1 + 2, t: bottom - 18, b: bottom - 2 })
      }
      // Frontier: the best y seen so far along x, drawn as a step line.
      const path = []
      if (frontier && data.length > 1) {
        const sorted = [...data].sort((a, b) => (frontierFlip ? b.x - a.x : a.x - b.x))
        let best = -Infinity
        const steps = []
        for (const p of sorted) {
          if (p.y > best) {
            best = p.y
            steps.push(p)
          }
        }
        if (frontierFlip) steps.reverse()
        c.beginPath()
        const reveal = x0 + (x1 - x0) * k
        steps.forEach((p, i) => {
          const x = Math.min(sx(p.x), reveal)
          const y = sy(p.y)
          if (i === 0) c.moveTo(x, y)
          else {
            const px = Math.min(sx(steps[i - 1].x), reveal)
            c.lineTo(x, sy(steps[i - 1].y))
            c.lineTo(x, y)
            if (px > reveal) return
          }
        })
        const last = steps.at(-1)
        if (last && !frontierFlip) c.lineTo(Math.min(x1, reveal), sy(last.y))
        c.strokeStyle = '#d8d8d8'
        c.lineWidth = 1.5
        c.setLineDash([])
        c.stroke()
        for (const p of steps) p.onFrontier = true
        // The same path as thin boxes, so labels can keep off it.
        const thin = (ax, ay, bx, by) => path.push({ l: Math.min(ax, bx) - 1.5, r: Math.max(ax, bx) + 1.5, t: Math.min(ay, by) - 1.5, b: Math.max(ay, by) + 1.5 })
        for (let i = 1; i < steps.length; i++) {
          const ax = sx(steps[i - 1].x)
          const ay = sy(steps[i - 1].y)
          const bx = sx(steps[i].x)
          thin(ax, ay, bx, ay)
          thin(bx, ay, bx, sy(steps[i].y))
        }
        if (last && !frontierFlip) thin(sx(last.x), sy(last.y), x1, sy(last.y))
      }
      // Points, staggered in from the left.
      const ordered = [...data].sort((a, b) => (a.strong ? 1 : 0) - (b.strong ? 1 : 0))
      for (const p of ordered) {
        const x = sx(p.x)
        const y = sy(p.y)
        const e = smooth(clamp((k - ((x - x0) / (x1 - x0)) * 0.5) / 0.5))
        if (e <= 0) continue
        const isHover = hover?.id === p.id
        const dim = hover && !isHover ? 1 - 0.45 * strength : 1
        c.globalAlpha = alpha * e * dim
        const r = (p.size || (p.strong ? 4.2 : 3)) * (0.4 + 0.6 * e)
        if (p.strong) dot(c, x, y, r, '#f2f2f2', '#111', 1.5)
        else dot(c, x, y, r, p.onFrontier ? '#cfcfcf' : '#6b6b6b', '#111', 1)
        if (isHover) {
          c.globalAlpha = alpha * strength
          dot(c, x, y, r + 3.5, 'transparent', '#fff', 1.6)
        }
      }
      c.globalAlpha = alpha
      // Labels for the most notable points, placed greedily: each label tries
      // spots around its dot and takes the first that stays inside the plot,
      // clear of other labels and, if it can, of the frontier and other dots.
      // Tracked models (strong) always get a label: they go first, the limit
      // only counts the others, and they may sit a little further out, with
      // a hairline back to the dot. The layout only changes with the size,
      // so hover frames reuse it.
      if (k > 0.7 && labels) {
        const font = baseStyle(compact ? 10 : 11.2, 500)
        c.font = font
        const size = w + 'x' + h
        if (layout?.size !== size) {
          const lh = compact ? 15 : 17
          const hits = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t
          const dots = data.map(p => {
            const x = sx(p.x)
            const y = sy(p.y)
            const r = (p.size || (p.strong ? 4.2 : 3)) + 1.5
            return { p, l: x - r, r: x + r, t: y - r, b: y + r }
          })
          const taken = [...titles]
          const spots = []
          const notable = [...data]
            .filter(p => p.label && (p.strong || p.onFrontier || !frontier))
            .sort((a, b) => (b.strong ? 1 : 0) - (a.strong ? 1 : 0) || (b.onFrontier ? 1 : 0) - (a.onFrontier ? 1 : 0) || b.y - a.y)
          let others = 0
          for (const p of notable) {
            if (!p.strong && others >= labels) break
            // One label per name: repeated points of the same model stay unlabelled.
            if (spots.some(s => s.p.label === p.label)) continue
            const x = sx(p.x)
            const y = sy(p.y)
            const tw = c.measureText(p.label).width
            const near = [
              [x + 8, y, 'left'],
              [x - 8, y, 'right'],
              [x + 5, y - lh + 4, 'left'],
              [x - 5, y - lh + 4, 'right'],
              [x + 5, y + lh - 4, 'left'],
              [x - 5, y + lh - 4, 'right'],
            ]
            const far = p.strong
              ? [
                  [x + 10, y - 2 * lh + 6, 'left'],
                  [x - 10, y - 2 * lh + 6, 'right'],
                  [x + 10, y + 2 * lh - 6, 'left'],
                  [x - 10, y + 2 * lh - 6, 'right'],
                  [x - tw / 2, y - lh - 2, 'left'],
                  [x - tw / 2, y + lh + 2, 'left'],
                ]
              : []
            let found = null
            for (const strict of [true, false]) {
              for (const [i, [lx, ly, align]] of [...near, ...far].entries()) {
                const l = align === 'left' ? lx : lx - tw
                const box = { l: l - 3, r: l + tw + 3, t: ly - lh / 2, b: ly + lh / 2 }
                if (box.l < x0 + 2 || box.r > w - 2 || box.t < 2 || box.b > bottom - 1) continue
                if (taken.some(o => hits(box, o))) continue
                if (strict && (path.some(o => hits(box, o)) || dots.some(o => o.p !== p && hits(box, o)))) continue
                found = { p, lx: l, ly, box, lead: i >= near.length ? { x, y } : null }
                break
              }
              if (found) break
            }
            if (!found) continue
            if (!p.strong) others++
            taken.push(found.box)
            spots.push(found)
          }
          layout = { size, spots }
        }
        c.globalAlpha = alpha * clamp((k - 0.7) / 0.3) * (1 - 0.8 * strength)
        for (const { p, lx, ly, box, lead } of layout.spots) {
          if (lead) segment(c, lead.x, lead.y, clamp(lead.x, box.l, box.r), clamp(lead.y, box.t, box.b), '#ffffff3a')
          c.fillStyle = '#111111d0'
          c.fillRect(box.l, box.t, box.r - box.l, box.b - box.t)
          label(c, p.label, lx, ly, p.strong ? '#f0f0f0' : '#bdbdbd', 'left', font)
        }
        c.globalAlpha = alpha
      }
    },
    hit({ x, y }) {
      if (!geo) return null
      let best = null
      for (const p of data) {
        const d = Math.hypot(geo.sx(p.x) - x, geo.sy(p.y) - y)
        if (d < 22 && (!best || d < best.d)) best = { d, p }
      }
      if (!best) return null
      return { id: best.p.id, x: geo.sx(best.p.x), y: geo.sy(best.p.y), clickable: !!best.p.click, point: best.p, tip: best.p.tip }
    },
  }
}

/* ---------- Bars: grouped columns over time, stacked by band ---------- */

export function barsView({ bars, bandTones = ['#efefef', '#a5a5a5', '#5a5a5a'], yLabel = v => v, emptyText, integer = false }) {
  // bars: [{ id, label, parts: [n...], tip }]; integer keeps count axes on whole numbers
  let geo = null
  return {
    cursor: 'crosshair',
    draw(c, w, h, k, hover, strength) {
      const total = bars.map(b => b.parts.reduce((s, v) => s + v, 0))
      const max = Math.max(1, ...total)
      if (!bars.length || max <= 0) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(13))
      const compact = w < 600
      const x0 = compact ? 34 : 48
      const x1 = w - 12
      const top = 14
      const bottom = h - 30
      const n = bars.length
      const slot = (x1 - x0) / n
      const bw = Math.max(2, Math.min(slot * 0.72, 46))
      geo = { x0, slot, n, top, bottom }
      for (const v of ticks(0, max, Math.max(2, Math.floor((bottom - top) / 60))).filter(v => !integer || Number.isInteger(v))) {
        const y = bottom - (v / max) * (bottom - top)
        segment(c, x0, y, x1, y, v === 0 ? '#4b4b4b' : '#ffffff15')
        label(c, yLabel(v), x0 - 10, y, '#999', 'right')
      }
      const alpha = c.globalAlpha
      bars.forEach((b, i) => {
        const e = slow(clamp((k - (i / n) * 0.35) / 0.65))
        const x = x0 + i * slot + (slot - bw) / 2
        let y = bottom
        const isHover = hover?.id === b.id
        c.globalAlpha = alpha * (hover && !isHover ? 1 - 0.4 * strength : 1)
        b.parts.forEach((v, j) => {
          if (!v) return
          const hgt = (v / max) * (bottom - top) * e
          c.fillStyle = bandTones[j] || '#444'
          c.beginPath()
          c.roundRect(x, y - hgt, bw, Math.max(0, hgt - 1), [Math.min(3, bw / 3), Math.min(3, bw / 3), 0, 0])
          c.fill()
          y -= hgt
        })
      })
      c.globalAlpha = alpha
      const step = Math.max(1, Math.ceil(70 / slot))
      for (let i = 0; i < n; i += step) label(c, bars[i].label, x0 + (i + 0.5) * slot, bottom + 17, hover?.id === bars[i].id ? '#fff' : '#aaa')
    },
    hit({ x }) {
      if (!geo) return null
      const i = Math.floor((x - geo.x0) / geo.slot)
      const b = bars[i]
      if (!b) return null
      return { id: b.id, x: geo.x0 + (i + 0.5) * geo.slot, y: geo.top + 40, tip: b.tip, bar: b, clickable: !!b.click }
    },
  }
}

/* ---------- Ranking: horizontal bars ---------- */

export function rankView({ items, max, valueLabel = v => v, emptyText }) {
  // items: [{ id, label, value, strong, tip }], best first. Shows as many as
  // fit at a readable row height, so callers can pass a generous list.
  let geo = null
  return {
    cursor: 'default',
    draw(c, w, h, k, hover, strength) {
      if (!items.length) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(13))
      const compact = w < 600
      const list = items.slice(0, Math.max(1, Math.floor((h - 12) / (compact ? 17 : 19))))
      const labelSpace = compact ? 124 : Math.min(250, w * 0.24)
      const x0 = labelSpace
      const x1 = w - 64
      const top = 6
      const rowH = Math.min(28, (h - top - 6) / list.length)
      const hi = max ?? Math.max(...list.map(i => i.value))
      geo = { top, rowH, x0, list }
      const alpha = c.globalAlpha
      // Rank numbers sit in one column just left of the longest name.
      const nameFont = it => baseStyle(compact ? 10.5 : 12, it.strong ? 560 : 450)
      const names = list.map(it => {
        c.font = nameFont(it)
        const text = shrink(c, it.label, labelSpace - 40)
        return { text, width: c.measureText(text).width }
      })
      const rankX = Math.max(22, x0 - 12 - Math.max(...names.map(n => n.width)) - 12)
      list.forEach((it, i) => {
        const y = top + i * rowH + rowH / 2
        const e = slow(clamp((k - (i / list.length) * 0.4) / 0.6))
        const isHover = hover?.id === it.id
        c.globalAlpha = alpha * (hover && !isHover ? 1 - 0.4 * strength : 1)
        label(c, String(i + 1), rankX, y, isHover ? '#d0d0d0' : '#6f6f6f', 'right', baseStyle(compact ? 10 : 11, 500))
        label(c, names[i].text, x0 - 12, y, it.strong || isHover ? '#f2f2f2' : '#b5b5b5', 'right', nameFont(it))
        const bw = Math.max(1, ((it.value || 0) / hi) * (x1 - x0) * e)
        c.fillStyle = it.strong ? '#ececec' : tone(95 + 70 * (1 - i / list.length))
        c.beginPath()
        c.roundRect(x0, y - Math.min(7, rowH * 0.3), bw, Math.min(14, rowH * 0.6), 3)
        c.fill()
        label(c, valueLabel(it.value), x0 + bw + 8, y, it.strong || isHover ? '#f2f2f2' : '#cfcfcf', 'left', baseStyle(compact ? 10.5 : 11.5, 500))
      })
      c.globalAlpha = alpha
    },
    hit({ y }) {
      if (!geo) return null
      const i = Math.floor((y - geo.top) / geo.rowH)
      const it = geo.list[i]
      return it ? { id: it.id, tip: it.tip, item: it, x: geo.x0 + 24, y: geo.top + i * geo.rowH, clickable: !!it.click } : null
    },
  }
}

/* ---------- Line: one or two series over time ---------- */

export function lineView({ series, xLabel = v => v, yLabel = v => v, emptyText }) {
  // series: [{ id, points: [{ x, y, tip }], dashed }]
  let geo = null
  const all = series.flatMap(s => s.points)
  return {
    cursor: 'crosshair',
    draw(c, w, h, k, hover, strength) {
      if (all.length < 1) return emptyText && label(c, emptyText, w / 2, h / 2, '#777', 'center', baseStyle(12))
      const xs = all.map(p => p.x)
      const ys = all.map(p => p.y)
      let xlo = Math.min(...xs)
      let xhi = Math.max(...xs)
      if (xlo === xhi) {
        xlo -= 86400000
        xhi += 86400000
      }
      let ylo = Math.min(...ys)
      let yhi = Math.max(...ys)
      const pad = Math.max(4, (yhi - ylo) * 0.12)
      ylo -= pad
      yhi += pad
      const x0 = 46
      const x1 = w - 12
      const top = 10
      const bottom = h - 24
      const sx = v => x0 + ((v - xlo) / (xhi - xlo)) * (x1 - x0)
      const sy = v => bottom - ((v - ylo) / (yhi - ylo)) * (bottom - top)
      geo = { sx, sy }
      for (const v of ticks(ylo, yhi, 3)) {
        const y = sy(v)
        if (y < top || y > bottom) continue
        segment(c, x0, y, x1, y, '#ffffff12')
        label(c, yLabel(v), x0 - 8, y, '#999', 'right', baseStyle(10.5))
      }
      const dates = dateTicks(xlo, xhi, Math.max(2, Math.floor((x1 - x0) / 120)))
      c.font = baseStyle(10.5)
      for (const v of dates.ticks) {
        const text = (dates.label || xLabel)(v)
        const half = c.measureText(text).width / 2
        if (sx(v) - half < 2 || sx(v) + half > w - 2) continue
        segment(c, sx(v), bottom, sx(v), bottom + 3, '#555')
        label(c, text, sx(v), bottom + 14, '#999', 'center', baseStyle(10.5))
      }
      segment(c, x0, bottom, x1, bottom, '#4b4b4b')
      const reveal = x0 + (x1 - x0) * k
      c.save()
      c.beginPath()
      c.rect(0, 0, reveal, h)
      c.clip()
      for (const [si, s] of series.entries()) {
        const pts = [...s.points].sort((a, b) => a.x - b.x)
        if (!pts.length) continue
        c.beginPath()
        pts.forEach((p, i) => (i ? c.lineTo(sx(p.x), sy(p.y)) : c.moveTo(sx(p.x), sy(p.y))))
        c.strokeStyle = si === 0 ? '#ececec' : '#9a9a9a'
        c.lineWidth = si === 0 ? 1.6 : 1.2
        c.setLineDash(s.dashed ? [4, 4] : [])
        c.stroke()
        c.setLineDash([])
        for (const p of pts) if (pts.length < 40) dot(c, sx(p.x), sy(p.y), 2.2, si === 0 ? '#ececec' : '#9a9a9a', '#111', 1)
      }
      c.restore()
      if (hover) {
        c.globalAlpha = strength
        dot(c, sx(hover.point.x), sy(hover.point.y), 4.4, '#111', '#fff', 2)
        c.globalAlpha = 1
      }
    },
    hit({ x, y }) {
      if (!geo) return null
      let best = null
      for (const s of series)
        for (const p of s.points) {
          const d = Math.abs(geo.sx(p.x) - x) + Math.abs(geo.sy(p.y) - y) * 0.3
          if (!best || d < best.d) best = { d, p }
        }
      if (!best || best.d > 40) return null
      return { id: best.p.x + ':' + best.p.y, point: best.p, x: geo.sx(best.p.x), y: geo.sy(best.p.y), tip: best.p.tip }
    },
  }
}

/* ---------- Ring: a donut of thin radial tracks ---------- */

export class Ring {
  constructor(canvas, { onSector } = {}) {
    this.canvas = canvas
    this.tracks = 120
    this.iris = []
    this.hits = []
    this.lift = new Float32Array(32)
    this.pointed = -1
    this.anim = {}
    this.zoom = {}
    this.onSector = onSector
    canvas.addEventListener('pointermove', e => this.select(this.at(e)))
    canvas.addEventListener('pointerleave', () => this.select(-1))
    new ResizeObserver(() => this.draw()).observe(canvas)
  }
  model(parts) {
    // parts: [{ value, light }]
    const TAU = Math.PI * 2
    const total = parts.reduce((s, p) => s + p.value, 0)
    const out = []
    if (total > 0) {
      const occupied = parts.filter(p => p.value > 0).length
      const gap = occupied <= 1 ? 0 : 0.027
      let cursor = 0
      let remaining = this.tracks
      let groups = occupied
      parts.forEach((p, i) => {
        if (!p.value) return
        groups--
        const v = p.value / total
        const num = groups ? clamp(Math.round(this.tracks * v), 1, remaining - groups) : remaining
        const width = v * (TAU - gap * occupied)
        for (let j = 0; j < num; j++)
          out.push({ a: cursor + gap / 2 + (j * width) / num, b: cursor + gap / 2 + ((j + 1) * width) / num, g: i, inside: 0.624, outside: 0.92, light: p.light })
        cursor += gap + width
        remaining -= num
      })
    }
    while (out.length < this.tracks) {
      const i = out.length
      out.push({ a: (TAU * i) / this.tracks, b: (TAU * (i + 1)) / this.tracks, g: -1, inside: 0.69, outside: 0.89, light: 40 })
    }
    out.forEach((v, i) => (v.join = v.g >= 0 && v.g === out[i + 1]?.g && Math.abs(v.b - out[i + 1].a) < 0.001 ? 0.012 : 0))
    return out
  }
  set(parts, duration = 620) {
    const dest = this.model(parts)
    const previous = this.iris.length ? this.iris : dest.map(b => ({ ...b, inside: 0.6, outside: 0.61, a: b.a * 0.15, b: b.b * 0.15 }))
    this.pointed = -1
    this.lift.fill(0)
    timed(
      this.anim,
      duration,
      t => {
        this.iris = dest.map((b, i) => {
          const a = previous[i] || b
          const u = slow(clamp((t - (0.18 * i) / this.tracks) / 0.82))
          return {
            g: b.g,
            a: mix(a.a, b.a, u),
            b: mix(a.b, b.b, u),
            inside: mix(a.inside, b.inside, u),
            outside: mix(a.outside, b.outside, u),
            light: mix(a.light, b.light, u),
            join: mix(a.join || 0, b.join, u),
          }
        })
        this.draw()
      },
      () => {
        this.iris = dest
        this.draw()
      },
      u => u
    )
  }
  draw() {
    if (!this.iris.length || !this.canvas.clientWidth) return
    const { ctx: c, w, h } = resolution(this.canvas, null)
    const x = w / 2
    const y = h / 2
    const r = Math.min(w, h) * 0.5
    this.hits = []
    this.size = { x, y, r }
    for (const it of this.iris) {
      const a = it.a - Math.PI / 2
      const b = it.b - Math.PI / 2
      const lift = it.g >= 0 ? this.lift[it.g] || 0 : 0
      const ir = r * it.inside
      const or = r * it.outside + lift * 3.4
      c.beginPath()
      c.arc(x, y, or, a, b + it.join)
      c.arc(x, y, ir, b + it.join, a, true)
      c.closePath()
      c.fillStyle = tone(Math.min(255, it.light + lift * 20))
      c.fill()
      this.hits.push({ g: it.g, a: it.a, b: it.b, ir, or })
    }
  }
  at(e) {
    if (!this.size) return -1
    const b = this.canvas.getBoundingClientRect()
    const x = e.clientX - b.x - this.size.x
    const y = e.clientY - b.y - this.size.y
    const TAU = Math.PI * 2
    const a = (Math.atan2(y, x) + Math.PI / 2 + TAU) % TAU
    const dist = Math.hypot(x, y)
    return this.hits.find(p => dist > p.ir - 8 && dist <= p.or + 9 && a >= p.a && a < p.b)?.g ?? -1
  }
  select(i) {
    if (this.pointed === i) return
    this.pointed = i
    this.onSector?.(i)
    const before = this.lift.slice()
    timed(this.zoom, 152, t => {
      for (let k = 0; k < before.length; k++) this.lift[k] = mix(before[k], k === i ? 1 : 0, t)
      this.draw()
    })
  }
}

/* ---------- Range brush: bars over all time with a draggable band ---------- */

export class Brush {
  // host: .tk-range with a canvas, a .tk-band (two handles) and an output tip.
  constructor(host, { onChange, label = (a, b) => `${a} – ${b}` } = {}) {
    this.host = host
    this.canvas = host.querySelector('canvas')
    this.band = host.querySelector('.tk-band')
    this.out = host.querySelector('.tk-range-tip')
    this.values = []
    this.span = [0, 0]
    this.onChange = onChange
    this.label = label
    new ResizeObserver(() => this.draw()).observe(this.canvas)
    host.addEventListener('pointerdown', e => this.down(e))
    this.band.addEventListener('keydown', e => {
      const n = this.values.length
      if (!n) return
      const len = this.span[1] - this.span[0]
      let [a, b] = this.span
      if (e.key === 'ArrowLeft') a = Math.max(0, a - 1)
      else if (e.key === 'ArrowRight') a = Math.min(n - 1 - len, a + 1)
      else return
      e.preventDefault()
      b = a + len
      this.set(this.values, [a, b])
      this.onChange?.([a, b])
    })
  }
  set(values, span) {
    this.values = values
    this.span = span
    this.draw()
  }
  index(x) {
    const w = this.canvas.clientWidth
    return clamp(Math.floor((x / w) * this.values.length), 0, this.values.length - 1)
  }
  draw() {
    if (!this.canvas.clientWidth) return
    drawBrush(this.canvas, this.values, this.span)
    const n = this.values.length || 1
    const w = this.canvas.clientWidth
    const [a, b] = this.span
    Object.assign(this.band.style, { left: (a / n) * w + 'px', width: Math.max(4, ((b - a + 1) / n) * w) + 'px' })
    this.band.classList.toggle('tk-thin', ((b - a + 1) / n) * w < 26)
  }
  down(e) {
    if (e.button !== 0 || !this.values.length) return
    const side = e.target.closest('[data-side]')?.dataset.side
    const onBand = e.target.closest('.tk-band')
    const r = this.canvas.getBoundingClientRect()
    const start = [...this.span]
    const x0 = e.clientX - r.left
    const i0 = this.index(x0)
    const n = this.values.length
    const len = start[1] - start[0]
    e.preventDefault()
    this.host.setPointerCapture?.(e.pointerId)
    const moveTo = ev => {
      const x = ev.clientX - r.left
      const i = this.index(x)
      let span
      if (side === 'left') span = [Math.min(i, start[1]), start[1]]
      else if (side === 'right') span = [start[0], Math.max(i, start[0])]
      else if (onBand) {
        const d = i - i0
        const a = clamp(start[0] + d, 0, n - 1 - len)
        span = [a, a + len]
      } else span = [Math.min(i0, i), Math.max(i0, i)]
      this.set(this.values, span)
      if (this.out) {
        this.out.hidden = false
        this.out.innerHTML = this.label(span[0], span[1])
        this.out.style.left = clamp(x, 40, r.width - 40) + 'px'
      }
    }
    const up = () => {
      removeEventListener('pointermove', moveTo)
      removeEventListener('pointerup', up)
      if (this.out) this.out.hidden = true
      if (this.span[0] !== start[0] || this.span[1] !== start[1]) this.onChange?.([...this.span])
    }
    addEventListener('pointermove', moveTo)
    addEventListener('pointerup', up)
    if (!onBand && !side) moveTo(e)
  }
}

export function drawBrush(canvas, values, band) {
  const { ctx: c, w, h } = resolution(canvas, '#111')
  const n = values.length
  if (!n) return
  const max = Math.max(1, ...values)
  const slot = w / n
  const bw = Math.max(1, slot - Math.min(2, slot * 0.3))
  for (let i = 0; i < n; i++) {
    const v = values[i]
    if (!v) continue
    const x = i * slot
    const inside = band ? i >= band[0] && i <= band[1] : true
    const hgt = Math.max(2, (v / max) * (h - 8))
    c.fillStyle = inside ? '#9a9a9a' : '#4a4a4a'
    c.fillRect(x + (slot - bw) / 2, h - 3 - hgt, bw, hgt)
  }
}

/* ---------- Sparkline path (SVG), as in the usage table ---------- */

export function sparkline(values, top) {
  const a = values.length ? values : [0]
  const max = Math.max(1e-9, ...a)
  const scale = top ? Math.sqrt(top * max) || 1 : max
  const round = n => Math.round(n * 100) / 100
  // One value is a level, not a trend: a flat line across, with no fill.
  if (a.length === 1) {
    const y = round(24 - (22 * (a[0] || 0)) / scale)
    return `<span class="tk-mini"><svg viewBox="0 0 132 26" preserveAspectRatio="none" aria-hidden="true"><path d="M6 ${y}H126" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="1.35" stroke-linecap="round"/></svg></span>`
  }
  const delta = 132 / a.length
  let lastY = round(24 - (22 * (a[0] || 0)) / scale)
  let d = `M${round(delta * 0.5)} ${lastY}`
  for (let j = 1; j < a.length; j++) {
    const y = round(24 - (22 * (a[j] || 0)) / scale)
    const x = delta * (j + 0.5)
    if (y === lastY) {
      if (j + 1 === a.length || round(24 - (22 * (a[j + 1] || 0)) / scale) !== y) d += 'H' + round(x)
    } else d += `C${round(x - delta * 0.52)} ${lastY} ${round(x - delta * 0.48)} ${y} ${round(x)} ${y}`
    lastY = y
  }
  return `<span class="tk-mini"><svg viewBox="0 0 132 26" preserveAspectRatio="none" aria-hidden="true"><path fill="currentColor" fill-opacity=".09" d="${d}V26H0Z"/><path d="${d}" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke" stroke-width="1.35" stroke-linejoin="round"/></svg></span>`
}

/* ---------- Odometer: digits roll into place ---------- */

export function odometer(readout, next, ms = 530, format = String, neighbour = null) {
  const old = readout._value
  if (old === next && readout.textContent) return
  const a = old == null ? '' : format(old)
  const b = format(next)
  readout._value = next
  const delta = b.length - a.length
  const before = readout.getBoundingClientRect().width
  const dir = (typeof next === 'number' && typeof old === 'number' ? next > old : true) ? 1 : -1
  readout.innerHTML = [...b]
    .map((digit, i) => {
      const prev = a[i - delta] ?? (old == null ? '' : '0')
      const roll = !motion.still && ms && /\d/.test(digit) && prev !== digit && /\d/.test(prev || '0')
      return roll
        ? `<span class="tk-odo"><i data-direction="${dir}" data-from="${esc(prev || '0')}">${esc(digit)}</i></span>`
        : `<span>${digit === ' ' ? '&nbsp;' : esc(digit)}</span>`
    })
    .join('')
  readout.style.setProperty('--characters', b.length)
  if (motion.still || !ms) return
  const digits = [...readout.querySelectorAll('i')]
  if (neighbour && before && a.length !== b.length) {
    const d = before - readout.getBoundingClientRect().width
    neighbour.animate([{ transform: `translateX(${d}px)` }, { transform: 'none' }], { duration: ms * 0.65 * motion.pace, easing: 'cubic-bezier(0.54, 0.015, 0.2, 1)' })
  }
  digits.forEach((el, i) =>
    el.animate([{ transform: `translateY(${dir * 100}%)` }, { transform: 'none' }], {
      duration: Math.min(425, ms * 0.72) * motion.pace,
      easing: 'cubic-bezier(0.54, 0.015, 0.2, 1)',
      delay: ((Math.min(126, ms * 0.21) * i) / Math.max(1, digits.length)) * motion.pace,
      fill: 'backwards',
    })
  )
}

/* ---------- The view switcher pill (tk-views) ---------- */

export function paintSwitcher(control, selected, snap = false) {
  const line = control.querySelector(':scope > i')
  const buttons = [...control.querySelectorAll('button')]
  const previous = line.getBoundingClientRect()
  const old = buttons.map(n => n.getBoundingClientRect())
  buttons.forEach((el, i) => el.setAttribute('aria-pressed', i === selected))
  const current = buttons.map(n => n.getBoundingClientRect())
  const parent = control.getBoundingClientRect()
  const box = current[selected]
  if (!box) return
  const dest = { width: box.width + 'px', left: box.x - parent.x + 'px' }
  Object.assign(line.style, dest)
  if (snap || motion.still || !previous.width) return
  const dx = box.x - previous.x
  const a = previous.x - parent.x
  const shift = Math.min(18, Math.abs(dx) * 0.14)
  const opts = { duration: 349 * motion.pace, easing: 'cubic-bezier(0.54, 0.015, 0.2, 1)' }
  if (Math.abs(dx) + Math.abs(box.width - previous.width) > 0.01)
    line.animate(
      [
        { left: a + 'px', width: previous.width + 'px' },
        { left: a + dx * 0.47 - shift * 0.5 + 'px', width: mix(previous.width, box.width, 0.47) + shift + 'px', offset: 0.47 },
        dest,
      ],
      opts
    )
  buttons.forEach((b, i) => {
    if (Math.abs(current[i].width - old[i].width) > 0.05) b.animate([{ width: old[i].width + 'px' }, { width: current[i].width + 'px' }], opts)
  })
}

export { $ }
