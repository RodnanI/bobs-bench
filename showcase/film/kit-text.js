// Film kit typography: captions, statements, kickers, feature titles, slot
// machine lines, odometers, callouts and the logo. See kit.js for the API.
import { E, easeOf, clamp, mix, prog, smoothstep, scalar, el, esc, css, px, show } from './kit-core.js'

const blurCss = b => (b > 0.05 ? `blur(${b.toFixed(2)}px)` : 'none')
const pos = (it, x0, y0) => ({ x: it.x ?? x0, y: it.y ?? y0 })
// Horizontal anchor transform for an absolutely placed block.
const anchor = align => (align === 'left' ? '0' : align === 'right' ? '-100%' : '-50%')

/* ---------- caption: v1 eyebrow + headline, word-by-word blur-in ---------- */
function caption(it, ctx) {
  const node = el('div', 'cap' + (it.pos === 'left' ? ' left' : ''), ctx.text)
  node.style.top = it.y + 'px'
  if (it.x != null) node.style.left = it.x + 'px'
  if (it.pos === 'center') node.style.transform = 'translateY(-50%)'
  let scrim = null
  if (it.scrim) {
    scrim = el('div', 'scrim', ctx.text)
    scrim.style.background = typeof it.scrim === 'string' ? it.scrim : 'linear-gradient(90deg, rgba(10,10,10,.92) 0%, rgba(10,10,10,.78) 30%, rgba(10,10,10,0) 52%)'
    node.before(scrim)
  }
  let html = ''
  if (it.eyebrow) html += `<div class="eyebrow"><i>${esc(it.eyebrow[0])}</i><span>${esc(it.eyebrow[1])}</span></div>`
  const lines = it.lines.map(l => (typeof l === 'string' ? [l] : l))
  lines.forEach(([text, kind = '', delay = 0], li) => {
    const parts = text.split(/(\s+)/).filter(Boolean)
    html += `<span class="line ${kind}">${parts.map(p => (/^\s+$/.test(p) ? (p.includes('\n') ? '<br>' : p) : `<span class="w" data-l="${li}" data-d="${delay}">${esc(p)}</span>`)).join('')}</span>`
  })
  node.innerHTML = html
  const words = [...node.querySelectorAll('.w')].map((w, i) => ({ el: w, i, delay: Number(w.dataset.d) + Number(w.dataset.l) * 0.12 }))
  const eyebrow = node.querySelector('.eyebrow')
  const inDur = it.in ?? 0.95
  const outDur = it.out ?? 0.42
  return {
    span: () => [it.keepIn ? it.from : it.from - 0.05, it.keepOut || it.to + 0.05],
    nodes: [node, scrim].filter(Boolean),
    draw(t) {
      if (scrim) {
        const a = it.keepIn ? (t >= it.from ? 1 : 0) : prog(t, it.from - 0.2, it.from + 0.5)
        const b = it.keepOut ? (t < it.keepOut ? 1 : 0) : 1 - prog(t, it.to - 0.4, it.to)
        css(scrim, 'opacity', String(clamp(a * b)))
      }
      const out = E.inout(prog(t, it.to - outDur, it.to))
      if (eyebrow) {
        const p = it.keepIn ? 1 : E.ease(prog(t, it.from - 0.1, it.from + 0.6))
        const o = it.keepOut ? 0 : out
        css(eyebrow, 'opacity', String(p * (1 - o)))
        css(eyebrow, 'transform', `translateY(${(1 - p) * 16 - o * 10}px)`)
      }
      for (const w of words) {
        const t0 = it.from + w.delay + w.i * 0.042
        const p = E.ease(prog(t, t0, t0 + inDur))
        css(w.el, 'opacity', String(p * (1 - out)))
        css(w.el, 'transform', `translateY(${(1 - p) * 36 - out * 14}px)`)
        css(w.el, 'filter', blurCss((1 - p) * 14 + out * 7))
      }
    },
  }
}
// Back-to-back captions in the same place share their eyebrow and scrim (v1).
export function linkCaptions(caps) {
  const same = (a, b) => a && b && a.eyebrow && b.eyebrow && a.eyebrow.join() === b.eyebrow.join() && a.pos === b.pos && a.y === b.y
  caps.forEach((c, k) => {
    const prev = caps[k - 1]
    const next = caps[k + 1]
    c.keepIn = same(prev, c) && c.from - prev.to <= 0.3
    c.keepOut = same(c, next) && next.from - c.to <= 0.3 ? next.from : 0
  })
}

/* ---------- statement: big lines revealed through a mask, line by line ---------- */
function statement(it, ctx) {
  const { x, y } = pos(it, 960, 540)
  const align = it.align || 'center'
  const scrim = it.scrim ? el('div', 'k-pool', ctx.text) : null
  const node = el('div', 'k-stmt', ctx.text)
  node.style.cssText = `left:${x}px;top:${y}px;text-align:${align};font-size:${it.size ?? 112}px;font-weight:${it.weight ?? 620};transform:translate(${anchor(align)},-50%)`
  const soft = new Set(it.soft || [])
  const lines = it.lines.map((text, i) => {
    const ln = el('div', 'ln', node)
    const inner = el('span', 'in' + (soft.has(i) ? ' soft' : ''), ln, esc(text))
    return inner
  })
  const n = lines.length
  const stagger = it.stagger ?? 0.13
  const inDur = it.in ?? 0.85
  const outDur = it.out ?? 0.5
  const exit = it.exit || 'up'
  if (scrim) {
    // A soft dark pool sized to the block, for type over busy pictures.
    const r = node.getBoundingClientRect()
    const pw = r.width * 1.6 + 400
    const ph = r.height * 1.5 + 300
    scrim.style.cssText = `left:${r.left + r.width / 2 - pw / 2}px;top:${r.top + r.height / 2 - ph / 2}px;width:${pw}px;height:${ph}px;--a:${typeof it.scrim === 'number' ? it.scrim : 0.85}`
  }
  return {
    nodes: [node, scrim].filter(Boolean),
    draw(t) {
      if (scrim) css(scrim, 'opacity', String(E.smooth(prog(t, it.from - 0.2, it.from + 0.5)) * (1 - E.smooth(prog(t, it.to - outDur, it.to)))))
      lines.forEach((ln, i) => {
        const a = it.from + i * stagger
        const p = E.expo(prog(t, a, a + inDur))
        const b = it.to - outDur - (n - 1 - i) * stagger * 0.45
        const q = E.inout(prog(t, b, b + outDur))
        let ty = (1 - p) * 112
        let o = smoothstep(0, 0.35, p)
        let blur = (1 - p) * 6
        if (exit === 'up') ty -= q * 112
        else {
          o *= 1 - q
          blur += q * 10
        }
        css(ln, 'transform', `translateY(${ty.toFixed(3)}%)`)
        css(ln, 'opacity', String(o))
        css(ln, 'filter', blurCss(blur))
      })
    },
  }
}

/* ---------- kicker: small centred label that tracks in ---------- */
function kicker(it, ctx) {
  const { x, y } = pos(it, 960, 540)
  const node = el('div', 'k-kick' + (it.mono === false ? '' : ' mono'), ctx.text, esc(it.text))
  node.style.cssText = `left:${x}px;top:${y}px;font-size:${it.size ?? 20}px;transform:translate(${anchor(it.align)},-50%)`
  if (it.color) node.style.color = it.color
  const [s0, s1] = it.tracking || [0.62, 0.26]
  const inDur = it.in ?? 1.1
  const outDur = it.out ?? 0.45
  return {
    nodes: [node],
    draw(t) {
      const p = E.expo(prog(t, it.from, it.from + inDur))
      const q = E.inout(prog(t, it.to - outDur, it.to))
      css(node, 'letterSpacing', mix(s0, s1, p).toFixed(4) + 'em')
      css(node, 'opacity', String(smoothstep(0, 0.6, p) * (1 - q)))
      css(node, 'filter', blurCss((1 - p) * 8 + q * 6))
    },
  }
}

/* ---------- feature: lower-left feature title (number, rule, title, sub) ---------- */
function feature(it, ctx) {
  const { x, y } = pos(it, 120, 940)
  // Optional soft dark pool behind the block, for legibility over busy UI.
  const scrim = it.scrim ? el('div', 'k-feat-scrim', ctx.text) : null
  if (scrim) scrim.style.cssText = `left:${x - 520}px;top:${y - 420}px`
  const node = el('div', 'k-feat', ctx.text)
  node.style.cssText = `left:${x}px;top:${y}px`
  node.innerHTML = `<div class="top"><span class="num">${esc(it.num ?? '')}</span><span class="rule"></span><span class="lab">${esc(it.label ?? '')}</span></div><div class="ttl"><span style="font-size:${it.size ?? 64}px">${esc(it.title ?? '')}</span></div>${it.sub ? `<div class="sub">${esc(it.sub)}</div>` : ''}`
  const num = node.querySelector('.num')
  const rule = node.querySelector('.rule')
  const lab = node.querySelector('.lab')
  const ttl = node.querySelector('.ttl span')
  const sub = node.querySelector('.sub')
  const outDur = it.out ?? 0.45
  return {
    nodes: [node, scrim].filter(Boolean),
    draw(t) {
      const t0 = it.from
      const q = E.inout(prog(t, it.to - outDur, it.to))
      if (scrim) css(scrim, 'opacity', String(E.smooth(prog(t, t0 - 0.2, t0 + 0.6)) * (1 - q)))
      const r = E.expo(prog(t, t0, t0 + 0.8))
      css(rule, 'transform', `scaleX(${r.toFixed(4)})`)
      const n = E.ease(prog(t, t0 + 0.05, t0 + 0.7))
      css(num, 'opacity', String(n))
      css(lab, 'opacity', String(E.ease(prog(t, t0 + 0.25, t0 + 0.9))))
      const p = E.expo(prog(t, t0 + 0.12, t0 + 1.0))
      css(ttl, 'transform', `translateY(${((1 - p) * 110).toFixed(3)}%)`)
      if (sub) {
        const s = E.ease(prog(t, t0 + 0.4, t0 + 1.25))
        css(sub, 'opacity', String(s))
        css(sub, 'transform', `translateY(${(1 - s) * 14}px)`)
        css(sub, 'filter', blurCss((1 - s) * 8))
      }
      css(node, 'opacity', String(1 - q))
      css(node, 'transform', `translateY(${q * 16}px)`)
      css(node, 'filter', blurCss(q * 6))
    },
  }
}

/* ---------- slot: a line that rolls through strings and lands on the last ---------- */
const SIDE = 800
function slot(it, ctx) {
  const { x, y } = pos(it, 960, 540)
  const align = it.align || 'center'
  const items = it.items
  const loops = it.loops ?? 1
  const seq = []
  for (let l = 0; l < loops; l++) seq.push(...items)
  seq.push(...items)
  const steps = seq.length - 1
  const start = it.start ?? it.from + 0.15
  const land = it.land ?? it.to - 0.9
  const ease = easeOf(it.ease || (u => 1 - (1 - u) ** 4))
  const node = el('div', 'k-slot', ctx.text)
  node.style.cssText = `left:${x}px;top:${y}px;font-size:${it.size ?? 72}px;transform:translate(${anchor(align)},-50%)`
  const before = it.before ? el('span', 'pre', node, esc(it.before)) : null
  const reel = el('span', 'reel', node)
  const after = it.after ? el('span', 'post', node, esc(it.after)) : null
  // The reel keeps the layout width; a much wider window inside it carries a
  // soft vertical mask, so rolling names never clip at the sides.
  const win = el('span', 'win', reel)
  const cells = seq.map(s => el('span', 'cell', win, esc(s)))
  const widths = cells.map(c => c.getBoundingClientRect().width)
  const fid = ctx.filter(win)
  const inDur = it.in ?? 0.7
  const outDur = it.out ?? 0.45
  const at = t => steps * ease(prog(t, start, land))
  const reelAlign = before ? 'left' : after ? 'right' : 'center'
  it._ticks = () => {
    if (it.ticks === false) return []
    const out = []
    let prev = at(start)
    for (let t = start; t <= land + 1e-9; t += 1 / 480) {
      const p = at(t)
      if (Math.floor(p + 1e-9) > Math.floor(prev + 1e-9)) out.push(t)
      prev = p
    }
    return out
  }
  return {
    nodes: [node],
    draw(t) {
      const p = at(t)
      const v = (at(t + 1 / 240) - at(t - 1 / 240)) * 120
      const i0 = Math.floor(p)
      const f = p - i0
      const wv = mix(widths[i0], widths[Math.min(steps, i0 + 1)], E.smooth(f))
      css(reel, 'width', px(wv))
      cells.forEach((c, i) => {
        const d = i - p
        const on = Math.abs(d) < 1.2
        show(c, on)
        if (!on) return
        css(c, 'transform', `translateY(${(d * 100).toFixed(3)}%)`)
        css(c, 'opacity', String(1 - smoothstep(0.1, 1.0, Math.abs(d))))
        css(c, 'left', px(SIDE + (reelAlign === 'left' ? 0 : reelAlign === 'right' ? wv - widths[i] : (wv - widths[i]) / 2)))
      })
      fid.set(0, Math.min(18, Math.abs(v) * 0.012 * (it.size ?? 72) * 0.16))
      const pin = E.ease(prog(t, it.from, it.from + inDur))
      const q = E.inout(prog(t, it.to - outDur, it.to))
      css(node, 'opacity', String(pin * (1 - q)))
      css(node, 'transform', `translate(${anchor(align)},-50%) translateY(${(1 - pin) * 22 - q * 12}px)`)
      css(node, 'filter', blurCss((1 - pin) * 10 + q * 8))
    },
  }
}

/* ---------- odometer: digits roll to each keyed value ---------- */
function odometer(it, ctx) {
  const { x, y } = pos(it, 960, 540)
  const align = it.align || 'center'
  const dec = it.decimals ?? 0
  const keys = (Array.isArray(it.keys) ? it.keys : [[it.from, it.value ?? 0]]).map(([t, v, e]) => [t, Math.round(v * 10 ** dec), easeOf(e || 'inout')])
  const digitsOf = v => Math.max(dec + 1, String(Math.abs(v)).length)
  const cols = Math.max(...keys.map(k => digitsOf(k[1])))
  const node = el('div', 'k-odo', ctx.text)
  node.style.cssText = `left:${x}px;top:${y}px;font-size:${it.size ?? 72}px;transform:translate(${anchor(align)},-50%)`
  if (it.color) node.style.color = it.color
  if (it.prefix) el('span', 'pre', node, esc(it.prefix))
  const row = el('span', 'digits', node)
  const comma = it.comma ?? true
  const columns = []
  for (let c = cols - 1; c >= 0; c--) {
    const col = el('span', 'col', row)
    const strip = el('span', 'strip', col, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(d => `<span>${d}</span>`).join(''))
    const fid = ctx.filter(strip)
    columns[c] = { col, strip, fid }
    if (c === dec && dec > 0) columns[c].sep = el('span', 'sep', row, '.')
    else if (comma && c > dec && (c - dec) % 3 === 0) columns[c].sep = el('span', 'sep', row, ',')
  }
  if (it.suffix) el('span', 'suf', node, esc(it.suffix))
  const probe = el('span', 'probe', row, '0')
  const dw = probe.getBoundingClientRect().width
  probe.remove()
  const sw = columns.find(c => c.sep)?.sep.getBoundingClientRect().width || 0
  const stagger = it.stagger ?? 0.08
  const spin = it.spin ?? 1
  // Roll position of every column at time t (digit units, continuous).
  function state(t) {
    let i = keys.length - 1
    while (i > 0 && t < keys[i][0]) i--
    const a = keys[i][1]
    const nxt = keys[i + 1]
    if (!nxt || t < keys[i][0]) return { pos: columns.map((_, c) => Math.floor(a / 10 ** c) % 10), len: digitsOf(a), a, b: a, q: 1 }
    const b = nxt[1]
    const dur = nxt[0] - keys[i][0]
    const q = nxt[2](prog(t, keys[i][0], nxt[0]))
    const la = digitsOf(a)
    const lb = digitsOf(b)
    let top = -1
    for (let c = cols - 1; c >= 0; c--)
      if (Math.floor(a / 10 ** c) % 10 !== Math.floor(b / 10 ** c) % 10) {
        top = c
        break
      }
    const pos = columns.map((_, c) => {
      const da = Math.floor(a / 10 ** c) % 10
      const db = Math.floor(b / 10 ** c) % 10
      if (c > top) return da
      const dist = ((db - da + 10) % 10) + (c < top ? 10 * spin : 0)
      // Columns start left to right, so the units land last.
      const lag = (top - c) * stagger
      const qc = clamp((q * (dur + top * stagger) - lag) / dur)
      return da + dist * E.inout(qc)
    })
    return { pos, len: mix(la, lb, E.smooth(q)), a, b, q }
  }
  const inDur = it.in ?? 0.6
  const outDur = it.out ?? 0.45
  return {
    nodes: [node],
    draw(t) {
      const s = state(t)
      const s2 = state(t + 1 / 240)
      columns.forEach((c, i) => {
        const vis = clamp(s.len - i)
        css(c.col, 'width', px(dw * E.smooth(vis)))
        css(c.col, 'opacity', String(E.smooth(vis)))
        const r = ((s.pos[i] % 10) + 10) % 10
        css(c.strip, 'transform', `translateY(${(-r * (100 / 11)).toFixed(4)}%)`)
        c.fid.set(0, Math.min(14, Math.abs(s2.pos[i] - s.pos[i]) * 240 * 0.0035 * (it.size ?? 72)))
        if (c.sep) {
          const sv = i === dec && dec > 0 ? 1 : clamp(s.len - i)
          css(c.sep, 'width', px(sw * E.smooth(sv)))
          css(c.sep, 'opacity', String(E.smooth(sv)))
        }
      })
      const pin = E.ease(prog(t, it.from, it.from + inDur))
      const q = E.inout(prog(t, it.to - outDur, it.to))
      css(node, 'opacity', String(pin * (1 - q)))
      css(node, 'filter', blurCss((1 - pin) * 10 + q * 8))
    },
  }
}

/* ---------- callout: label + leader line to a point in a window ---------- */
function callout(it, ctx) {
  const label = el('div', 'k-call' + (it.pill === false ? '' : ' pill'), ctx.text, `<b>${esc(it.label ?? '')}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}`)
  const ns = 'http://www.w3.org/2000/svg'
  const g = document.createElementNS(ns, 'g')
  g.innerHTML = `<path fill="none" stroke="rgba(242,242,242,.9)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><circle r="9" fill="none" stroke="rgba(242,242,242,.9)" stroke-width="1.5"/><circle r="4" fill="#f2f2f2"/>`
  ctx.fx.append(g)
  const [path, ring, dot] = g.children
  const lw = label.getBoundingClientRect()
  const inDur = it.in ?? 0.9
  const outDur = it.out ?? 0.35
  const [dx, dy] = it.offset || [-240, -120]
  return {
    nodes: [label, g],
    draw(t) {
      const P = it.win ? ctx.project(it.win, it.at[0], it.at[1]) : { x: it.at[0], y: it.at[1], ok: true }
      if (!P || !P.ok) {
        show(label, false)
        g.style.display = 'none'
        return
      }
      g.style.display = ''
      show(label, true)
      const L = it.pos ? { x: it.pos[0], y: it.pos[1] } : { x: P.x + dx, y: P.y + dy }
      const left = L.x < P.x
      // Leader: from the label's edge, level, then a 45 degree run into the point.
      const ax = left ? L.x + 14 : L.x - 14
      const ay = L.y
      const ddx = P.x - ax
      const ddy = P.y - ay
      const run = Math.min(Math.abs(ddx), Math.abs(ddy))
      const kx = P.x - Math.sign(ddx) * run
      const pts = [
        [P.x, P.y],
        [kx, ay],
        [ax, ay],
      ]
      const len = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) + Math.abs(pts[2][0] - pts[1][0])
      path.setAttribute('d', `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}L${pts[1][0].toFixed(2)} ${pts[1][1].toFixed(2)}L${pts[2][0].toFixed(2)} ${pts[2][1].toFixed(2)}`)
      const t0 = it.from
      const q = E.inout(prog(t, it.to - outDur, it.to))
      const pd = E.back(prog(t, t0, t0 + 0.32))
      const pl = E.inout(prog(t, t0 + 0.12, t0 + 0.12 + inDur * 0.55))
      const pt = E.ease(prog(t, t0 + inDur * 0.45, t0 + inDur))
      path.setAttribute('stroke-dasharray', `${len.toFixed(2)} ${(len + 10).toFixed(2)}`)
      path.setAttribute('stroke-dashoffset', (len * (1 - pl) + len * q).toFixed(2))
      dot.setAttribute('cx', P.x.toFixed(2))
      dot.setAttribute('cy', P.y.toFixed(2))
      dot.setAttribute('r', (4 * pd).toFixed(3))
      ring.setAttribute('cx', P.x.toFixed(2))
      ring.setAttribute('cy', P.y.toFixed(2))
      const rp = prog(t, t0, t0 + 0.9)
      ring.setAttribute('r', (6 + 16 * E.out(rp)).toFixed(3))
      ring.setAttribute('opacity', ((1 - rp) * 0.9 + 0.0).toFixed(3))
      g.setAttribute('opacity', (1 - q).toFixed(3))
      css(label, 'left', px(left ? L.x - lw.width + 14 : L.x - 14))
      css(label, 'top', px(L.y - lw.height / 2))
      css(label, 'opacity', String(pt * (1 - q)))
      css(label, 'transform', `translateX(${((1 - pt) * (left ? 10 : -10)).toFixed(2)}px)`)
      css(label, 'filter', blurCss((1 - pt) * 6 + q * 4))
    },
  }
}

/* ---------- logo: mark draws, wordmark rises, tagline, optional footer ---------- */
const MARK = `<svg viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" aria-hidden="true"><path d="M4.2 13.6c4.6 0 6.2-7.2 12.1-7.2h15.4"/><path d="M4.2 21.2h27.6"/><path d="M9.6 21.4c0 4.6-1.6 9-4.8 9.6"/><path d="M26.4 21.4c0 4.6 1.6 9 4.8 9.6"/></svg>`
function logo(it, ctx) {
  const node = el('div', 'k-logo', ctx.text)
  node.innerHTML = `<div class="lockup">${MARK}<div class="word"></div></div><div class="tag"></div><div class="foot"></div>`
  if (it.y) node.style.top = it.y + 'px'
  const word = node.querySelector('.word')
  word.innerHTML = [...(it.word ?? 'Bob’s Bench')].map(ch => `<span>${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')
  const letters = [...word.querySelectorAll('span')]
  const svg = node.querySelector('svg')
  const paths = [...svg.querySelectorAll('path')]
  const lengths = paths.map(p => p.getTotalLength())
  const tag = node.querySelector('.tag')
  tag.innerHTML = (it.tag ?? '')
    .split(/(\s+)/)
    .map(p => (/^\s+$/.test(p) ? p : `<span>${esc(p)}</span>`))
    .join('')
  const tagWords = [...tag.querySelectorAll('span')]
  const foot = node.querySelector('.foot')
  const footAt = it.foot ? (typeof it.foot === 'object' && it.foot.at != null ? it.foot.at : it.from + 1.9) : null
  if (it.foot) foot.innerHTML = `<span>${esc(it.foot.text ?? 'Runs on your machine')}</span><span class="dot"></span><code>${esc(it.foot.code ?? 'npm start')}</code>`
  else foot.style.display = 'none'
  const outDur = it.out ?? 0.7
  return {
    span: () => [it.from - 0.1, it.to],
    nodes: [node],
    draw(t) {
      const t0 = it.from
      const exit = E.inout(prog(t, it.to - outDur, it.to))
      paths.forEach((p, i) => {
        const k = E.ease(prog(t, t0 + i * 0.09, t0 + 0.75 + i * 0.09))
        p.style.strokeDasharray = lengths[i]
        p.style.strokeDashoffset = lengths[i] * (1 - k)
      })
      const ms = E.ease(prog(t, t0, t0 + 1.0))
      css(svg, 'transform', `scale(${0.86 + ms * 0.14}) rotate(${(1 - ms) * -8}deg)`)
      letters.forEach((l, i) => {
        const a = t0 + 0.22 + i * 0.035
        const p = E.ease(prog(t, a, a + 0.85))
        css(l, 'opacity', String(p))
        css(l, 'transform', `translateY(${(1 - p) * 42}px)`)
        css(l, 'filter', blurCss((1 - p) * 16))
      })
      tagWords.forEach((w, i) => {
        const a = t0 + 1.0 + i * 0.06
        const p = E.ease(prog(t, a, a + 0.8))
        css(w, 'opacity', String(p))
        css(w, 'transform', `translateY(${(1 - p) * 22}px)`)
        css(w, 'filter', p < 0.99 ? `blur(${((1 - p) * 9).toFixed(2)}px)` : 'none')
      })
      if (footAt != null) {
        const p = E.ease(prog(t, footAt, footAt + 0.9))
        css(foot, 'opacity', String(p))
        css(foot, 'transform', `translateY(${(1 - p) * 16}px)`)
      }
      css(node, 'opacity', String(1 - exit))
      css(node, 'transform', `translateY(${-exit * 70}px) scale(${1 - exit * 0.04})`)
      css(node, 'filter', exit > 0.01 ? `blur(${(exit * 10).toFixed(2)}px)` : 'none')
    },
  }
}

/* ---------- custom: your own HTML and draw function ---------- */
function custom(it, ctx) {
  const node = el('div', 'k-custom', ctx.text, it.html || '')
  if (it.style) node.style.cssText = it.style
  return { nodes: [node], draw: (t, c) => it.draw?.(node, t, c) }
}

export const TEXT_TYPES = { caption, statement, kicker, feature, slot, odometer, callout, logo, custom }
export { scalar }
