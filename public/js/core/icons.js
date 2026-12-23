// Ply icon set: drawn on a 24-unit grid, every glyph has a procedural
// rest pose and a short state animation that plays on hover or focus.
// Ported from the Ply design (ply-designs/ply/index.html).
import { motion, smooth } from './motion.js'
/* Drawn on a 24-unit grid. A path stays paired with its state changes. */
const DRAW = Object.create(null)
const solidGlyphs = new Set(['more', 'appgrid', 'grip'])
function icon(key, size = 18, stroke = 1.75) {
  if (!key) return ''
  const solid = solidGlyphs.has(key)
  const fill = solid || key === 'play' || key === 'pause'
  return `<svg xmlns="http://www.w3.org/2000/svg" class="i i-${key}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="${solid ? 'none' : 'currentColor'}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${DRAW[key] || DRAW.square}"/></svg>`
}

function mark() {
  return `<svg class="ply-mark" xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="3.7" stroke-linecap="round" aria-hidden="true"><path d="M3.5 16.8c5 0 5.9-11.7 12-11.7h5.4"/><path d="M4.1 23.4C12.5 23.4 14.5 5 24.6 5h2.3"/><path d="M9.2 30.8h2.6C22.2 30.8 23.2 12 31.9 12"/><path d="M15.6 30.8h5c6 0 7.1-11.6 12-11.6"/></svg>`
}

/* Local coordinates of the moving parts. A drawing at rest is also the exact
   path exported by the sprite. No layout changes and no permanent frame loop. */
function glyphPath(key, t) {
  const { PI, sin, cos } = Math
  const p = sin(PI * t) ** 2,
    phase = PI * 2 * t,
    scan = p * sin(phase)
  // Round each radius before taking the diameter. Independently rounded
  // halves of an SVG arc choose slightly different centres on some frames.
  const ellipse = (x, y, xr, yr) => {
    const rx = +xr.toFixed(2),
      ry = +yr.toFixed(2)
    return `M${x + rx} ${y}a${rx} ${ry} 0 1 1 ${-2 * rx} 0a${rx} ${ry} 0 1 1 ${2 * rx} 0Z`
  }
  const arc = (x, y, r) => ellipse(x, y, r, r)
  const line = (x, y, u, v) => `M${x} ${y}L${u} ${v}`
  const wave = i => p * sin(phase * 1.6 - i * 0.88)
  const box = (x, y, w, h, r = 1.8) => {
    r = Math.min(w / 2, h / 2, r)
    return `M${x + r} ${y}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - 2 * r}q0 ${r} -${r} ${r}h${2 * r - w}q-${r} 0 -${r} -${r}v${2 * r - h}q0 -${r} ${r} -${r}Z`
  }
  const seq = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('')
  const pulse = (start, end) => sin(PI * Math.min(1, Math.max(0, (t - start) / (end - start)))) ** 2
  const turn = t * t * (3 - 2 * t)
  const point = (x, y) => x + ' ' + y
  const loop = pts => 'M' + pts.join('L') + 'Z'
  const polar = (a, r, x = 12, y = 12) => point(x + sin(a) * r, y - cos(a) * r)
  const hinge = (a, cx, cy) => (x, y) =>
    point(cx + (x - cx) * cos(a) - (y - cy) * sin(a), cy + (x - cx) * sin(a) + (y - cy) * cos(a))
  const tick = (x, y, k, a) => {
    const endX = 5.9 - 4.1 * a,
      heel = 2.7 + 1.8 * a
    return `M${x} ${y}l${k * heel} ${k * (2.8 - 1.8 * a)}l${k * endX} ${-k * (6.1 - 5.9 * a)}`
  }
  switch (key) {
    case 'disk': {
      const orbit = (r, start, end) =>
        'M' +
        polar(start, r) +
        'A' +
        r +
        ' ' +
        r +
        ' 0 ' +
        (end - start > PI ? 1 : 0) +
        ' 1 ' +
        polar(end, r)
      const k = turn * PI * 2,
        open = 1.15 * p
      return (
        arc(12, 12, 2.2 + 0.86 * p) +
        orbit(6, k, k + 4.51 - open) +
        orbit(9.7, 0.03 + k * 1.0, 2.24 + k + 1.86 * p) +
        orbit(9.7, 2.78 + k + 1.86 * p, 5.76 + k)
      )
    }
    case 'jsonview': {
      const brace = f =>
        'M' +
        f(8, 3.1) +
        'C' +
        f(3.3, 3.1) +
        ' ' +
        f(7.6 + 1.95 * p, 11) +
        ' ' +
        f(2.8 + 2.65 * p, 12) +
        'C' +
        f(7.6 + 1.95 * p, 13) +
        ' ' +
        f(3.3, 20.9) +
        ' ' +
        f(8, 20.9)
      return (
        brace(point) +
        brace((x, y) => point(24 - x, y)) +
        line(12 - 1.9 * p, 9 - 1.25 * p, 12 + 1.9 * p, 9 - 1.25 * p) +
        line(12 - 1.9 * p, 15 + 1.25 * p, 12 + 1.9 * p, 15 + 1.25 * p)
      )
    }
    case 'swatches': {
      // Clip each card at the preceding card's moving edge. At small
      // separations its left edge disappears underneath the front one.
      const cx = 6.3,
        cy = 17.75,
        w = 3.45,
        length = 14.9,
        r = 1.18
      const near = PI / 4 - 0.64 * pulse(0.015, 0.86),
        far = PI / 4 - 0.64 * pulse(0.135, 0.985)
      const strip = (angle, delta) => {
        const rot = hinge(angle, cx, cy)
        const f = (x, y) => rot(cx + x, cy - y)
        const a = delta ? w / Math.tan(delta * 0.5) : 0,
          b = w * Math.tan(delta * 0.5)
        const x = Math.max(-w, (w - length * sin(delta)) / cos(delta))
        const left = a > length ? x : -w,
          rad = Math.min(r, length - Math.min(length, a))
        return (
          'M' +
          f(left, Math.min(length, a)) +
          'L' +
          f(left, length - rad) +
          'Q' +
          f(left, length) +
          ' ' +
          f(left + rad, length) +
          'L' +
          f(w - r, length) +
          'Q' +
          f(w, length) +
          ' ' +
          f(w, length - r) +
          'L' +
          f(w, b)
        )
      }
      return (
        strip(0, 0) +
        'a' +
        w +
        ' ' +
        w +
        ' 0 0 1 ' +
        -2 * w +
        ' 0Z' +
        strip(near, near) +
        strip(near + far, far) +
        line(cx, cy - 0.16, cx, cy + 0.16)
      )
    }
    case 'glyphs': {
      const orbits = [0, 1, 2].map(i => (PI * 2 * i) / 3 + (turn * PI * 2) / 3)
      const at = (a, r) => [12 + sin(a) * r, 12.5 - cos(a) * r]
      const [x, y] = at(orbits[0], 6.6 - p),
        [u, v] = at(orbits[1], 6.6 - p),
        [w, h] = at(orbits[2], 6.6 - p)
      // Unlike a uniform spinner, each orbit changes its construction.
      const k = turn
      const shape = (a, b, round, tilt) => {
        const rr = 3.55,
          rad = 0.55 + 2.95 * round
        const f = hinge(tilt, a, b)
        return `M${f(a - rr + rad, b - rr)}L${f(a + rr - rad, b - rr)}Q${f(a + rr, b - rr)} ${f(a + rr, b - rr + rad)}L${f(a + rr, b + rr - rad)}Q${f(a + rr, b + rr)} ${f(a + rr - rad, b + rr)}L${f(a - rr + rad, b + rr)}Q${f(a - rr, b + rr)} ${f(a - rr, b + rr - rad)}L${f(a - rr, b - rr + rad)}Q${f(a - rr, b - rr)} ${f(a - rr + rad, b - rr)}Z`
      }
      return (
        shape(x, y, 1 - k, 0) + shape(u, v, 0, PI * 0.25 * k) + shape(w, h, k, PI * 0.25 * (1 - k))
      )
    }
    case 'appgrid':
      return seq(4, i => {
        const a = (i * PI) / 2 + PI / 4 + (turn * PI) / 2
        const r = 7.42 + 0.4 * p
        const half = 3.75 - 0.85 * p
        return box(
          12 + sin(a) * r - half,
          12 - cos(a) * r - half,
          half * 2,
          half * 2,
          2.05 + 0.44 * p
        )
      })
    case 'more':
      return seq(3, i =>
        arc(5 + i * 7 + scan * (i - 1) * 1.2, 12 + 3.9 * wave(i * 1.7), 1.55 + 0.33 * wave(i * 1.7))
      )
    case 'grip':
      return seq(6, i => {
        const j = Math.floor(i / 2),
          d = i % 2 ? 1 : -1
        return arc(
          12 + d * (3 + 1.65 * wave(j * 1.7)),
          12 + (j - 1) * (6.8 - 2.3 * p) + d * 2.1 * scan,
          1.3
        )
      })
    case 'eyeOff': {
      const y = 6.4 * (1 - p)
      return `M${3 + 4 * p} 3L${21 - 4 * p} 21M4.6 ${12 - 0.5 * y}L2.2 12Q8 ${12 + 1.55 * y} 16.4 ${12 + y}M8 ${12 - y}Q15 ${12 - 1.47 * y} 21.8 12L19.3 ${12 + 0.5 * y}`
    }
    case 'pick': {
      const a = 7.1 + 2 * scan,
        b = 16.7 + 2.1 * scan,
        r = 15.5 + 2.3 * wave(0),
        s = 16.35 - 3 * p
      return (
        arc(a, r, 4.15) +
        arc(b, s, 3.85) +
        `M${a} ${r - 4.15}Q8 7 13.3 ${3.7 + p}Q${16 - 3 * p} 7 ${b} ${s - 3.85}M13 4Q${8 - p} 1 5.6 ${6 + 2 * p}Q10 ${7 + 1.6 * p} 13 4Z`
      )
    }
    case 'split': {
      const a = pulse(0, 0.74) * 4,
        b = pulse(0.2, 1) * 4
      return `M4 3.2v12Q4 19.5 8.8 19.5H${20 - b}m-3-3 3 3-3 3M4 5.5Q4 ${10.5 - a * 0.5} 9 ${10.5 - a * 0.5}H${19 - a}m-3-3 3 3-3 3`
    }
    case 'newFolder': {
      const q = hinge((turn * PI) / 2, 18.5, 17.5)
      return `M13.2 20H5q-2.5 0-2.5-2.5V6q0-2.4 2.4-2.4H${9 + p * 3}l2.4 2.9H19q2.5 0 2.5 2.5v${3 - p * 2}M2.5 17.5L${3 + 2.5 * p} ${17.5 - 6 * p}H${3 + 12 * p}M${q(15, 17.5)}L${q(22, 17.5)}M${q(18.5, 14)}L${q(18.5, 21)}`
    }
    case 'file':
    case 'codefile': {
      const fold = 5.3 + (key === 'file' ? 5.3 : 2.7) * p,
        x = 19.2 - fold,
        y = 2.7 + fold
      return (
        `M${x} 2.7H6.8q-2 0-2 2v14.6q0 2 2 2h10.4q2 0 2-2V${y}ZM${x} 2.7V${y - 1.2}q0 1.2 1.2 1.2h${fold - 1.2}` +
        (key === 'codefile'
          ? `M${10 + 1.4 * p} 12.6l-2.3 2.2 2.3 2.2M${14 - 1.4 * p} 12.6l2.3 2.2-2.3 2.2`
          : '')
      )
    }
    case 'inbox': {
      const y = 13 + 1.2 * p
      return (
        `M2.5 ${y}L6.2 5Q6.7 4 8 4H16q1.3 0 1.8 1L21.5 ${y}v${17.6 - y}q0 2.4-2.4 2.4H5q-2.5 0-2.5-2.4ZM2.7 ${y}H${8.3 - 2 * p}l1.8 3h${3.8 + 4 * p}l1.8-3h${5.7 - 2 * p}` +
        line(8 + 1.2 * p, 4 + 5 * p, 16 - 1.2 * p, 4 + 5 * p) +
        `M${9 + 1.2 * p} ${4 + 4 * p}L12 ${4 + 7 * p}L${15 - 1.2 * p} ${4 + 4 * p}`
      )
    }
    case 'close': {
      const a = PI * 0.5 * turn
      return seq(4, i => {
        const r = 8.9 - 1.1 * p
        const u = a + PI / 4 + (i * PI) / 2
        return 'M' + polar(u, 2.9 * p) + 'L' + polar(u, r)
      })
    }
    case 'check': {
      const u = 1 - pulse(0, 0.94)
      return `M4.1 ${12.1 + 4 * (1 - u)}Q${7.9 + 1.6 * p} ${14 + 4 * p} 9.4 17.6L${11 + 9 * u} ${15.9 - 9 * u}`
    }
    case 'circled': {
      // A short cut travels along the rim as the check is struck.
      const a = turn * PI * 2,
        b = a + p * 1.95
      return (
        'M' +
        polar(b, 9.4) +
        'A9.4 9.4 0 0 1 ' +
        polar((b + a + PI * 2) / 2, 9.4) +
        'A9.4 9.4 0 0 1 ' +
        polar(a, 9.4) +
        tick(7.7, 12.2 + 1.4 * scan, 1, p)
      )
    }
    case 'circle': {
      const q = 0.01 + 0.96 * p
      const start = turn * PI * 2 - q * 0.9,
        end = start + q * 2
      return (
        'M' +
        polar(end, 9.3) +
        'A9.3 9.3 0 1 1 ' +
        polar(start, 9.3) +
        'Q' +
        polar(start + q, 9.3 - 14 * p) +
        ' ' +
        polar(end, 9.3) +
        'Z'
      )
    }
    case 'add':
      return seq(4, i => {
        const a = (i * PI) / 2 + (turn * PI) / 2
        return (
          'M' +
          polar(a, 7.55 + 1.25 * p) +
          'L' +
          polar(a, 2.9 * p) +
          'L' +
          polar(a + PI / 2, 2.9 * p)
        )
      })
    case 'minus':
      return `M4.5 12Q${6 + 2 * p} ${12 - 4 * p} ${12 - 1.85 * p} 12M${12 + 1.85 * p} 12Q${18 - 2 * p} ${12 + 4 * p} 19.5 12`
    case 'down':
    case 'up':
    case 'left':
    case 'right': {
      const vertical = key === 'down' || key === 'up'
      const direction = key === 'down' || key === 'right' ? 1 : -1
      const xy = (a, b) =>
        vertical ? point(12 + a, 12 + direction * b) : point(12 + direction * b, 12 + a)
      const tip = 3 + 2.8 * p,
        wing = 6 + 0.6 * p
      return (
        'M' +
        xy(-wing, -3 + 3.8 * p) +
        'Q' +
        xy(-2.5, 1.5 - 2.3 * p) +
        ' ' +
        xy(0, tip) +
        'Q' +
        xy(2.5, 1.5 - 2.3 * p) +
        ' ' +
        xy(wing, -3 + 3.8 * p)
      )
    }
    case 'arrow':
    case 'back': {
      const xy = (a, b) => point(key === 'arrow' ? a : 24 - a, b)
      const x = 20 - 3.2 * scan
      return (
        'M' +
        xy(4 + 5 * p, 12) +
        'Q' +
        xy(10, 12 + 9 * scan) +
        ' ' +
        xy(x, 12) +
        'M' +
        xy(13 + 1.65 * p, 5 + 1.35 * p) +
        'L' +
        xy(x, 12) +
        'L' +
        xy(13 + 1.65 * p, 19 - 1.35 * p)
      )
    }
    case 'enter':
      return `M20 5V${13 - 6 * p}Q20 15 ${18 - 6 * p} 15H${4 + 4 * p}m5-5-5 5 5 5`
    case 'expand':
    case 'shrink':
      return seq(4, i => {
        const a = key === 'expand' ? 3.5 + 3.5 * p : 9 - 3.6 * p
        const len = (key === 'expand' ? 1 : -1) * (5.7 - 1.6 * p)
        const rot = hinge((i * PI) / 2, 12, 12)
        return 'M' + rot(a, a + len) + 'L' + rot(a, a) + 'L' + rot(a + len, a)
      })
    case 'tag': {
      const q = hinge(0.38 * scan, 8.1, 8.1)
      return (
        'M' +
        q(3.5, 5) +
        'L' +
        q(3.5, 11) +
        'Q' +
        q(3.5, 12) +
        ' ' +
        q(4.5, 13) +
        'L' +
        q(12, 20.5) +
        'Q' +
        q(13.4, 21.9) +
        ' ' +
        q(14.8, 20.5) +
        'L' +
        q(20.5, 14.8) +
        'Q' +
        q(21.9, 13.4) +
        ' ' +
        q(20.5, 12) +
        'L' +
        q(13, 4.5) +
        'Q' +
        q(12, 3.5) +
        ' ' +
        q(11, 3.5) +
        'L' +
        q(5, 3.5) +
        'Q' +
        q(3.5, 3.5) +
        ' ' +
        q(3.5, 5) +
        'Z' +
        arc(8.1, 8.1, 1.1)
      )
    }
    case 'settings': {
      const a = (turn * PI) / 3
      return (
        loop(
          Array.from({ length: 24 }, (_, i) => {
            const step = Math.floor(i / 4),
              m = i % 4
            return polar(
              a + (step * PI) / 3 + [-0.36, -0.19, 0.19, 0.36][m],
              m === 0 || m === 3 ? 7.85 : 10.08 - 0.4 * p
            )
          })
        ) + arc(12, 12, 3.2 + 1.47 * p)
      )
    }
    case 'square': {
      // The top right corner folds down onto the face.
      const k = 8.8 * p
      return `M6 3.4H${18 - k}Q${20.6 - k} 3.4 ${20.6 - 0.8 * k} ${3.4 + 0.2 * k}L${20.6 - 0.2 * k} ${3.4 + 0.8 * k}Q20.6 ${3.4 + k} 20.6 ${6 + k}V18q0 2.6-2.6 2.6H6q-2.6 0-2.6-2.6V6q0-2.6 2.6-2.6ZM${20.6 - k} 3.4V${3.4 + k * 0.78}Q${20.6 - k} ${3.4 + k} ${20.6 - 0.78 * k} ${3.4 + k}H20.6`
    }
    case 'play': {
      const tip = 20 + 2 * scan,
        x = 6.7 - 2 * scan
      return `M${x} 4.6q0-1.6 1.5-.7L${tip} 11.1q1.4.9 0 1.8L${x + 1.5} 20.1q-1.5.9-1.5-.7L${x + 7.6 * p} 12Z`
    }
    case 'pause':
      return seq(2, i => {
        const shift = 5 * (i ? 1 : -1) * scan
        const x = 6 + 9 * i
        return `M${x + shift} 4h3L${x + 3 - shift} 20h-3Z`
      })
    case 'star':
      return loop(
        Array.from({ length: 10 }, (_, i) =>
          polar(
            (i * PI) / 5 + turn * PI * 0.4,
            i % 2 ? 5.2 + 2.1 * p : 10 - 0.8 * pulse(0.38, 0.9),
            12,
            12.55
          )
        )
      )
    case 'urgent':
    case 'alert': {
      const urgent = key === 'urgent',
        k = urgent ? 3 : 0,
        f = hinge(0.15 * wave(0.6), 12, 18.5)
      return (
        (urgent
          ? ellipse(12, 12, 9.6 - 1.7 * p, 9.6 + 0.95 * p)
          : 'M' +
            f(10.3, 4) +
            'Q' +
            f(12, 1) +
            ' ' +
            f(13.7, 4) +
            'L' +
            f(22, 18.2) +
            'Q' +
            f(23.1, 20.4) +
            ' ' +
            f(20.5, 20.4) +
            'L' +
            f(3.5, 20.4) +
            'Q' +
            f(0.9, 20.4) +
            ' ' +
            f(2, 18.2) +
            'Z') +
        line(12 + 3.4 * scan, 7.8 - k + 3 * p, 12, 13 + 0.6 * k + 1.2 * p) +
        line(12, 16.3 + 0.9 * k - pulse(0, 0.48) * 2, 12, 16.6 + 0.9 * k - pulse(0, 0.48) * 2)
      )
    }
    case 'mirror': {
      const k = cos(PI * 2 * turn)
      return (
        line(12, 3, 12, 21) +
        seq(2, i => {
          const direction = i ? -1 : 1
          const a = 12 + direction * k * 3.7
          return loop([point(a, 6), point(12 + direction * k * 9.5, 18), point(a, 18)])
        })
      )
    }
    case 'fitWidth': {
      const d = 3.7 * p
      return (
        line(2.8 + d, 4, 2.8 + d, 20) +
        line(21.2 - d, 4, 21.2 - d, 20) +
        line(6 + d * 0.8, 12, 18 - d * 0.8, 12) +
        seq(2, i => {
          const k = i ? -1 : 1
          return `M${12 + k * (3 - d * 0.5)} ${9 + 1.4 * p}L${12 + k * (6 - d * 0.8)} 12L${12 + k * (3 - d * 0.5)} ${15 - 1.4 * p}`
        })
      )
    }
    case 'start':
      return (
        line(5, 4, 5, 20) +
        loop([
          point(19 + 1.8 * scan, 5 + 2 * p),
          point(8 + 3 * p, 12),
          point(19 + 1.8 * scan, 19 - 2 * p),
        ])
      )
    case 'repeat':
      return seq(2, i => {
        const step = pulse(i * 0.21, 0.79 + i * 0.21)
        const flip = hinge(PI * i, 12, 12)
        return (
          'M' +
          flip(3, 10 + 3 * step) +
          'L' +
          flip(3, 8.5) +
          'Q' +
          flip(3, 5) +
          ' ' +
          flip(6.5, 5) +
          'L' +
          flip(20 - 5 * step, 5) +
          'M' +
          flip(17 - 5 * step, 2) +
          'L' +
          flip(20 - 5 * step, 5) +
          'L' +
          flip(17 - 5 * step, 8)
        )
      })
    case 'piano':
      return (
        box(3, 4.5, 18, 15, 1.6) +
        seq(2, i => {
          const x = 9 + 6 * i,
            press = pulse(0.28 * i, 0.64 + 0.28 * i)
          return `M${x} 19.4V${12.5 + 4 * press}m${-1.5 - 0.65 * press} ${-7.9 - 4 * press}v${7.9 + 4 * press}h${3 + 1.3 * press}V4.6`
        }) +
        seq(3, i => {
          const y = 19.4 - 4.1 * pulse(i * 0.25, i * 0.25 + 0.49)
          return line(4 + i * 6, y, 8 + i * 6, y)
        })
      )
    case 'beat': {
      const y = 8 + 3 * pulse(0.05, 0.52) + 2 * pulse(0.47, 0.95)
      return (
        ellipse(12, y, 9, 3.3 - p) +
        `M3 ${y}V16a9 3 0 1 0 18 0V${y}M4 ${y + 1.6}L9 19L13 ${y + 3.3 - p}L17 19L20 ${y + 1.6}`
      )
    }
    case 'note': {
      const a = 17.7 - 4.2 * pulse(0.02, 0.68),
        b = 15.5 + 3.8 * pulse(0.26, 0.94)
      return (
        ellipse(5.65, a, 3.5, 2.7) +
        ellipse(16.65, b, 3.5, 2.7) +
        `M9.15 ${a}V${5.6 + 3.4 * scan}L20.15 ${3 + 3.3 * p}V${b}`
      )
    }
    case 'calendarPlus': {
      const q = hinge(PI * 0.5 * turn, 18, 18)
      return `M12 20H5.5q-2.5 0-2.5-2.5V7q0-2.5 2.5-2.5h13Q21 4.5 21 7v5M3 9Q12 ${9 + 7 * p} 21 9M7.6 2.4v4m8.8-4v4M${q(14.4, 18)}L${q(21.6, 18)}M${q(18, 14.4)}L${q(18, 21.6)}`
    }
    case 'pin': {
      const x = 12 + 4.65 * scan,
        y = 10.2 - 1.18 * p
      return (
        `M${x + 7.6} ${y}C${x + 7.6} 15.5 12 21.8 12 21.8S${x - 7.6} 15.5 ${x - 7.6} ${y}a7.6 7.6 0 1 1 15.2 0Z` +
        arc(x + 2 * scan, y, 2.7 - 1.35 * p)
      )
    }
    case 'checklist':
      return seq(2, i => {
        const k = pulse(0.28 * i, 0.7 + 0.28 * i)
        return tick(3, 6.5 + 10 * i, 0.65, k) + line(12, 7 + 10 * i, 21 - 4.5 * k, 7 + 10 * i)
      })
    case 'person':
      return (
        arc(12 + 3 * scan, 7.3 + 1.8 * p, 4.2) +
        `M4 20.4C4 ${16 + 4 * scan} ${7.6 + 3 * scan} ${14 + 1.3 * p} 12 ${14 + 1.3 * p}S20 ${16 - 4 * scan} 20 20.4Z`
      )
    case 'attach': {
      const d = p * 4.5
      return `M${15.3 - d} ${7.6 + d}L8 14.9a2.3 2.3 0 0 0 3.2 3.2L${19 - 3 * p} ${10.3 + 3 * p}a4.3 4.3 0 0 0-6.1-6.1L4.8 12.3a5.9 5.9 0 0 0 8.4 8.3L${20.7 + 1.3 * p} ${13.1 - 7.2 * p}`
    }
    case 'reply':
    case 'forward': {
      const f = (x, y) => point(key === 'reply' ? x : 24 - x, y)
      const x = 9.5 + 2 * p
      return (
        'M' +
        f(x, 5) +
        'L' +
        f(2.6 + 4 * p, 11.2) +
        'L' +
        f(x, 17.5) +
        'L' +
        f(x, 13.7) +
        'C' +
        f(15.2, 13.7) +
        ' ' +
        f(18.6, 14.8 - 5 * p) +
        ' ' +
        f(21.4, 19.4 - 8 * p) +
        'C' +
        f(21.4, 12.3 - 4 * p) +
        ' ' +
        f(17.3, 8.7) +
        ' ' +
        f(x, 8.7) +
        'Z'
      )
    }
    case 'snooze': {
      const f = hinge(-0.72 * p, 12, 12)
      return (
        arc(12, 12, 9.4) +
        'M' +
        f(9.4, 8.4 - 1.2 * p) +
        'L' +
        f(14.6, 8.4 - 1.2 * p) +
        'L' +
        f(9.4, 15.6 - 1.2 * p) +
        'L' +
        f(14.6, 15.6 - 1.2 * p)
      )
    }
    case 'type': {
      const a = 5 + 5.5 * p,
        b = 11.7 - 5.5 * p
      return `M3.4 ${a + 2.7}V${a}H${15.3 - 3 * p}v2.7M${9.4 - 1.5 * p} ${a}V19m-3 0h6M${14.2 - 1.5 * p} ${b}H21.4M${17.8 - 0.75 * p} ${b}V19m-2.3 0h4.6`
    }
    case 'bold':
      return `M6.2 3.7h7.2a${4.15 + 3 * p} 4.15 0 0 1 0 8.3H6.2Zm0 8.3h8a${4.15 + 2.6 * pulse(0.2, 0.95)} 4.15 0 0 1 0 8.3h-8ZM6.2 3.7V20.3M${6.2 + 1.65 * p} 3.7V20.3`
    case 'italic':
      return `M${10.4 - 3 * p} 4h8.2M${5.5 + 2.55 * p} 20h8.2M${14.7 - 3 * p} 4L${9.4 + 2.55 * p} 20`
    case 'underline':
      return `M6 4V${11 - 2.8 * p}a6 6 0 0 0 12 0V4M5 21Q12 ${21 - 8 * p} 19 21`
    case 'strike':
      return `M17.5 7q-.8-3.5-5.2-3.5-5.3 0-5.3 4Q7 10 10 11M16 13q2 1.2 2 3.4 0 4.2-6 4.2-5.6 0-6.3-4.2M${3 + 4.3 * pulse(0.04, 0.72)} ${12 + 3 * scan}L${21 - 4.3 * pulse(0.28, 0.99)} ${12 - 3 * scan}`
    case 'quote':
      return seq(2, i => {
        const a = pulse(i * 0.25, 0.7 + i * 0.25),
          y = 8 - 3 * a
        return `M${3.5 + i * 10.5} ${y + 6}h6.6v-6h-6.6v6q0 ${4 + 2 * a} ${4.2 + 1.6 * a} ${5.6 + 1.6 * a}`
      })
    case 'h2':
      return `M3 5v14M12 5v14M3 ${12 + 3 * wave(0)}h9M16 ${13 - 5 * p}q0-2 2.4-2 2.3 0 2.3 1.9 0 1.5-4.6 5.6h5`
    case 'text':
      return seq(4, i =>
        line(
          4 + 3.8 * pulse(i * 0.1, 0.67 + i * 0.1),
          5 + i * 5,
          [20, 16, 20, 12][i] - [7, 4, 8, -7][i] * pulse(i * 0.125, 0.59 + i * 0.125),
          5 + i * 5
        )
      )
    case 'blocks': {
      const x = 11.3 - 4.2 * p,
        y = 11 + 5 * pulse(0.18, 0.93)
      return (
        box(3.3, 3.5, 17.4, 17, 2.2) +
        line(x, 3.5, x, 20.5) +
        line(x, y, 20.7, y) +
        line((x + 20.7) * 0.5, y, (x + 20.7) * 0.5, 20.5)
      )
    }
    case 'eye': {
      const depth = 14 - 12 * p
      return (
        `M2 12Q12 ${12 - depth} 22 12Q12 ${12 + depth} 2 12Z` + arc(12 + scan * 2, 12, 3 - 2.8 * p)
      )
    }
    case 'git':
    case 'branch': {
      const x = 18 - 2.6 * p,
        y = 5.4 + 4.2 * p
      return (
        line(5.7, key === 'git' ? 3.2 : 8, 5.7, 15.4) +
        arc(5.7, 18, 2.65) +
        `M5.7 15.4C7 ${9 + 4 * p} ${x} ${14 + 2 * p} ${x} ${y + 2.6}` +
        arc(x, y, 2.65) +
        (key === 'branch' ? arc(5.7, 5.4, 2.6) : '')
      )
    }
    case 'merge': {
      const x = 18.3 - 5.8 * p,
        y = 18.5 - 5 * p
      return (
        arc(6, 5.5, 2.6) +
        arc(6, 18.5, 2.6) +
        line(6, 8, 6, 16) +
        arc(x, y, 2.6) +
        `M6 8C${6.9 + p} ${15 - 4 * p} ${x} ${10 - 3 * p} ${x} ${y - 2.6}`
      )
    }
    case 'rebase': {
      const y = 18.5 - 5.7 * p
      return (
        arc(6, 5.5, 2.55) +
        arc(6, 18.5, 2.55) +
        line(6, 8, 6, 16) +
        arc(18, y, 2.55) +
        `M18 ${y - 6 + p * 2}V8.8Q18 5.4 14.5 5.4h-2.7m2.7-2.6-2.8 2.6 2.8 2.7`
      )
    }
    case 'commit':
      return (
        line(2.6, 12, 7 + 4 * scan, 12) +
        arc(12 + 4 * scan, 12, 5) +
        line(17 + 4 * scan, 12, 21.4, 12)
      )
    case 'files': {
      const h = 9.6 + 4.9 * p
      return (
        'M2.8 11V6.4Q2.8 4 5.2 4h4.1l2.4 2.5H19q2.2 0 2.2 2.2V11' +
        `M2.8 10.4L${2.4 - 1.1 * p} ${h}H${21.6 + 1.1 * p}L21.2 18q-.2 2.2-2.6 2.2H5.4q-2.4 0-2.6-2.2L${2.4 - 1.1 * p} ${h}` +
        `M6 ${h}V${9.6 - 1.9 * p}h11V${h}`
      )
    }
    case 'calendar': {
      const fold = 7.8 * pulse(0.02, 0.94)
      return (
        `M3 9V7.5q0-3 3-3h12q3 0 3 3V${18 - fold}Q21 ${21 - fold} ${21 - 0.24 * fold} ${21 - 0.76 * fold}L${21 - 0.76 * fold} ${21 - 0.24 * fold}Q${21 - fold} 21 ${18 - fold} 21H6q-3 0-3-3V9H21M7.5 2.5v4m9-4v4M21 ${21 - fold}H${21 - 0.7 * fold}Q${21 - fold} ${21 - fold} ${21 - fold} ${21 - 0.7 * fold}V21` +
        seq(5, i => {
          const x = 7.4 + (i % 3) * 4.4 - (i % 3) * 1.25 * p,
            y = 13 + Math.floor(i / 3) * 4 - 0.85 * wave(i)
          return line(x, y, x + 0.25 + 0.8 * p, y)
        })
      )
    }
    case 'audio':
      return seq(6, i => {
        const lengths = [2.2, 6, 9.4, 4.4, 7.1, 2.3]
        const x = 2.5 + 3.8 * i,
          h = lengths[i] * (1 - p) + (5 + 3.7 * sin(phase * 2 - i * 1.8)) * p
        return line(x, 12 - h, x, 12 + h)
      })
    case 'photo':
      return (
        box(3.4, 3.4, 17.2, 17.2, 3.3) +
        `M3.7 16.6L${8.3 + p} ${11.7 - 1.8 * p}l6.4 ${6.1 + 1.7 * p}M12.8 15.7l${3.7 - p} ${-3.7 + p} 4.1 ${4.3 - p}` +
        arc(15.8 - 5.2 * p, 8.7 - 1.8 * p, 1.47)
      )
    case 'tasks':
      return (
        'M20.7 11v6a3.7 3.7 0 0 1-3.7 3.7H7A3.7 3.7 0 0 1 3.3 17V7A3.7 3.7 0 0 1 7 3.3h7.4' +
        `M${8.2 - 2 * p} ${11.4 + p}L${11.8 - 2.2 * p} ${15 + 1.7 * p}L${21 - 6.4 * p} ${5.6 + 3.7 * p}`
      )
    case 'mail':
    case 'mailOpen': {
      const a = key === 'mail' ? p : 1 - p
      return (
        box(2.4, 4.6 + 4 * a, 19.2, 14.8 - 2.8 * a, 2.8) +
        `M3.4 ${6.1 + 4 * a}l7.2 ${5.7 - a}q1.4 1.2 2.8 0l7.2 ${-5.7 + a}` +
        (a > 0.04 ? `M3.9 ${4.8 + 4 * a}L12 ${4.6 - 2.1 * a}l8.1 ${0.2 + 6.1 * a}` : '')
      )
    }
    case 'notes': {
      const a = 14 - 3 * p
      return `M7 3h10q3.4 0 3.4 3.5V${a + 0.4}L${a} 21H7q-3.4 0-3.4-3.5v-11Q3.6 3 7 3ZM${a} 21V${a + 3}q0-2.6 2.6-2.6H20.4M8 8h${8 - 4 * p}M8 12h${4.2 - p * 2.25}`
    }
    case 'flow': {
      const x = 14 - 3.6 * p,
        y = 3 + 2 * p
      return (
        box(2.5, y, 7.5, 7.4, 1.7) +
        box(x, 13.6, 7.5, 7.4, 1.7) +
        `M6.2 ${y + 7.4}V14.4q0 3 3 3H${x}M10 ${y + 3.5}h${8 - 3.2 * p}m-2.5-2.4 2.5 2.4-2.5 2.5`
      )
    }
    case 'package':
    case 'cube': {
      // Rotate the top face and project its visible edges without moving the centre.
      const a = PI * 0.235 * (key === 'cube' ? p : pulse(0.05, 0.95))
      const x = 9 * sin(a),
        z = 9 * cos(a),
        scale = 0.84 + 0.16 * (1 - p)
      const pt = (u, v, h = 0) => point(12 + u * scale, 7 + v * 0.53 * scale + h)
      return (
        loop([pt(-x, -z), pt(z, -x), pt(x, z), pt(-z, x)]) +
        'M' +
        pt(-z, x) +
        'L' +
        pt(-z, x, 9.95) +
        'L' +
        pt(x, z, 9.95) +
        'L' +
        pt(z, -x, 9.95) +
        'L' +
        pt(z, -x) +
        'M' +
        pt(x, z) +
        'L' +
        pt(x, z, 9.95) +
        'M' +
        pt((-x - z) / 2, (-z + x) / 2) +
        'L' +
        pt((x + z) / 2, (z - x) / 2) +
        'L' +
        pt((x + z) / 2, (z - x) / 2, 4)
      )
    }
    case 'insights':
      return `M3.3 3.3V18q0 2.6 2.6 2.6H21M7 14.4L11 ${9.3 + 3 * wave(2)}L15 ${12.2 + 3 * wave(3)}L21 ${4.5 + 4 * p}`
    case 'search': {
      const x = 10.5 + 2.9 * scan,
        y = 10.5 - 1.7 * p
      return arc(x, y, 7.1) + line(x + 5, y + 5, 21, 21)
    }
    case 'inspect': {
      const k = 2.3 * p
      return `M${3 + k} 9.2V${5 + k}q0-2 2-2h${4 - k}M15 ${3 + k}h${4 - k}q2 0 2 2V9M${3 + k} 15V${19 - k}q0 2 2 2H9M${9 + 2 * p} ${9 + 2 * p}L21 14l-5 2-2 5Z`
    }
    case 'keyboard': {
      const space = 2.85 * pulse(0.1, 0.91)
      return (
        box(2, 4.8, 20, 14.4, 3) +
        seq(8, i => {
          const column = i % 4,
            press = pulse(
              0.105 * [0, 2, 4, 6, 1, 3, 5, 3][i],
              0.36 + 0.105 * [0, 2, 4, 6, 1, 3, 5, 3][i]
            )
          const x = 5.6 + column * 4.2 + (i >= 4 ? 1 : -1) * 1.1 * p
          const y = 8.55 + Math.floor(i / 4) * 3.45 + press * 1.95
          return line(x - 0.9 * press, y, x + 0.2 + 0.9 * press, y)
        }) +
        line(8.4 - space, 15.55 + 1.1 * p, 15.6 + space, 15.55 + 1.1 * p)
      )
    }
    case 'list':
      return seq(3, i => `M4 ${5 + i * 7}h${0.3 + 1.4 * p}m4.7 0h${11 - (p + wave(i)) * 4.2}`)
    case 'filter':
      return seq(3, i => {
        const w = [9, 6, 3][i] + [-4, 1, 4][i] * p
        return line(12 - w, 5.5 + 6.5 * i, 12 + w, 5.5 + 6.5 * i)
      })
    case 'sort':
      return `M7 20V${4 + 5 * p}m-4 4 4-4 4 4M17 4V${20 - 5 * p}m-4-4 4 4 4-4`
    case 'tune':
      return [12.5 - 5 * p, 8.5 + 7 * p]
        .map(
          (x, i) =>
            line(3, 7 + 10 * i, x - 2.5, 7 + 10 * i) +
            arc(x, 7 + 10 * i, 2.5) +
            line(x + 2.5, 7 + 10 * i, 21, 7 + 10 * i)
        )
        .join('')
    case 'sidebar':
    case 'panel':
      return (
        box(2.8, 3.8, 18.4, 16.4, 2.6) +
        line((key === 'sidebar' ? 9 : 15) - 3.8 * p, 4, (key === 'sidebar' ? 9 : 15) - 3.8 * p, 20)
      )
    case 'clock':
      return (
        arc(12, 12, 9.3) +
        line(12 + 6.25 * sin(turn * 2 * PI), 12 - 6.25 * cos(turn * 2 * PI), 12, 12) +
        'M12 12L' +
        polar(PI * 0.66 + 1.3 * p, 4.6)
      )
    case 'bookmark':
      return `M6 4.8q0-1.5 1.5-1.5h9q1.5 0 1.5 1.5v16l-6 ${-4.3 - 4 * p}L6 20.8Z`
    case 'layers':
      return `M2.5 7.5l9.5-5 9.5 5-9.5 5ZM2.5 ${12 - 3 * p}l9.5 5 9.5-5M2.5 ${16.5 - 6 * p}l9.5 5 9.5-5`
    case 'compare':
      return `M${12 + 7 * scan} 2.3v19.4M8.7 4H5q-2 0-2 2v12q0 2 2 2h3.7m6.6-16H19q2 0 2 2v12q0 2-2 2h-3.7`
    case 'upload':
    case 'transfers': {
      const u = key === 'upload',
        y = u ? 3 + 3.7 * p : 15 + 2.4 * p
      return (
        line(12, u ? 15 + 3 * p : 3 + 4 * p, 12, y) +
        `M7 ${y + (u ? 4.9 : -4.9)}L12 ${y}l5 ${u ? 4.9 : -4.9}M3 ${14 + p}V18q0 3 3 3h12q3 0 3-3V${14 + p}`
      )
    }
    case 'archive':
      return `M3 ${4.3 - p}L21 ${4.3 - 3 * p}v4.1L3 ${8.4 - p}ZM4.5 8.7v9.7q0 1.6 1.6 1.6h11.8q1.6 0 1.6-1.6V8.7M9.7 12.6h4.6`
    case 'undo':
    case 'redo': {
      const dir = key === 'undo' ? 1 : -1,
        x = 12 - 8.4 * dir
      const anchor = 12 + dir * (2 + 1.8 * p)
      return `M${x} 9.7H${anchor}a5.55 5.55 0 0 ${dir > 0 ? 1 : 0} 0 11.1h${dir * (-3.2 + 2.9 * p)}M${x + 5.2 * dir} ${4.5 + p}L${x} 9.7l${5.2 * dir} ${5.2 - p}`
    }

    case 'trash': {
      // The cover hinges at the left edge and settles back onto the can.
      const a = -0.173 * p,
        dx = cos(a),
        dy = sin(a)
      const lid = (x, y) => `${3.5 + x * dx - y * dy} ${6.6 + x * dy + y * dx}`
      return (
        `M${lid(0, 0)}L${lid(17, 0)}M${lid(5.5, 0)}L${lid(5.5, -2.1)}Q${lid(5.5, -3.5)} ${lid(7, -3.5)}L${lid(10, -3.5)}Q${lid(11.5, -3.5)} ${lid(11.5, -2.1)}L${lid(11.5, 0)}` +
        'M5.4 6.6l.9 12.3q.2 2.3 2.4 2.3h6.6q2.2 0 2.4-2.3l.9-12.3M9.7 10.1l.3 7m4.5-7-.3 7'
      )
    }
    case 'thumbtack': {
      const s = 2.65 * p
      return `M${15.3 - s} ${2 + s}l6.7 6.7m-2.1-1.2-5.6 6V${17 + s}l-1.5 1.5-7.3-7.3L${7 - s} ${9.7 + s}h3.5l6-5.6M${9.1 - s} ${14.8 + s}L3 21`
    }
    case 'cut': {
      // Cross two blades around their common pivot. Keep the handles distinct.
      const angle = 0.76 - 0.585 * p
      return seq(2, i => {
        const dir = i ? 1 : -1,
          h = 5.95 - 1.85 * p
        const innerX = 6.1 + 2.95 * cos(angle),
          innerY = 12 + dir * (h - 2.95 * sin(angle))
        return (
          arc(6.1, 12 + dir * h, 2.95) +
          `M${innerX} ${innerY}L12 12L${20.1 + p * 1.6} ${12 - dir * 8.3 * Math.tan(angle)}`
        )
      })
    }
    case 'aperture': {
      const gap = 3.15 - 2.5 * p,
        outer = 9.45
      const blade = Math.atan2(gap, Math.sqrt(outer ** 2 - gap ** 2))
      return (
        arc(12, 12, outer) +
        seq(6, i => {
          const a = (i * PI) / 3 + 0.3 * p
          // End at the intersection of this iris leaf and its neighbour.
          const b = a + PI / 2 + PI / 6,
            inner = gap / cos(PI / 6)
          return line(
            12 + outer * cos(a + blade),
            12 + outer * sin(a + blade),
            12 + inner * cos(b),
            12 + inner * sin(b)
          )
        })
      )
    }
    case 'copy': {
      const k = p * 2.52
      return (
        box(8.5 - k, 8.5 - k, 12.5, 12.5, 2.35) +
        `M${15.5 + k * 0.43} ${5 + k * 0.43}q0-2-2.1-2h-8.3Q${3 + k * 0.43} ${3 + k * 0.43} ${3 + k * 0.43} ${5 + k * 0.43}v8.5q0 2 2 2`
      )
    }
    case 'link': {
      const u = 1.8 * p
      return (
        line(9 + u, 15 - u, 15 - u, 9 + u) +
        `M${10.3 - u} ${6.7 + u}l2.7-2.7a5 5 0 1 1 7 7l-3 3M${7 + u} ${10 - u}l-3 3a5 5 0 1 0 7 7l3-3`
      )
    }
    case 'edit':
    case 'compose': {
      const compact = key === 'compose',
        x = compact ? 9.2 : 3.1,
        y = compact ? 14.8 : 20.9
      const drift = (compact ? 2.5 : 3.05) * p,
        tipX = x + drift,
        tipY = y - 0.85 * p * sin(phase * 2)
      const w = compact ? 2.8 : 4.1
      const note = compact
        ? 'M19.7 12.3v5.6q0 2.6-2.6 2.6H5.9q-2.6 0-2.6-2.6V6.8q0-2.6 2.6-2.6h5.8'
        : ''
      const cap = compact ? 18.12 : 16.6
      const mark = `M${x} ${y}q${drift * 0.4} ${scan * 3} ${drift} ${tipY - y}`
      return (
        note +
        `M${tipX} ${tipY}l${w * 0.23} -${w}L${cap} 3.5q1.4-1.4 2.8 0l${w * 0.3} ${w * 0.3}q1.4 1.4 0 2.8L${tipX + w} ${tipY - w * 0.23}ZM${cap - 2.2} 5.7l${w} ${w}` +
        mark
      )
    }
    case 'speaker':
      return (
        'M3 9h4l5.4-5v16L7 15H3Z' +
        seq(2, i => {
          const extent = 3.4 + i * 2.8 + wave(i) * 2.9,
            x = 15.4 + i * 2.8 - 1.9 * p
          return `M${x} ${12 - extent}q${extent * 0.8} ${extent} 0 ${extent * 2}`
        })
      )
    case 'board': {
      const x = 9 + 3.4 * scan,
        y = 15 - 2.6 * scan
      return box(3.2, 3.4, 17.6, 17.2, 2.5) + line(x, 3.7, x, 20.3) + line(y, 3.7, y, 20.3)
    }
    case 'grid':
      return seq(4, i => {
        const h = 7 + wave(i % 2) * 2.9
        return box(3 + (i % 2) * 11, i < 2 ? 3 : 7 + h, 7, i < 2 ? h : 14 - h, 1.15)
      })
    case 'code':
      return (
        `M${7.2 - 1.6 * p} 6.7l-${5.1 - 2 * p} 5.4 ${5.1 - 2 * p} 5.3M${16.8 + 1.6 * p} 6.7l${5.1 - 2 * p} 5.4 -${5.1 - 2 * p} 5.3` +
        line(13.8 + scan * 1.9, 4.2 + p * 2.5, 10.2 + scan * 1.9, 19.8 - p * 2.5)
      )
    case 'repo': {
      const x = 15.7 + 3 * scan,
        y = 21.3 - 4.7 * p
      return `M6.5 16h${13 - 4 * p}V3.2H6.8q-2.7 0-2.7 2.7v12.8M${8 + 1.5 * p} 6.5v6.1M${x} 16V${y}l-2-1.15-2 1.15V16M4.1 18.5q.2 2.2 2.6 2.2h1.7m11.3 0h-1`
    }
    case 'gap': {
      const x = 8.7 - 3 * p,
        y = 15.3 + 3 * p
      return (
        `M4.5 ${4 - 1.5 * p}h15M4.5 ${20 + 1.5 * p}h15M3.5 9.5h17v5h-17Z` +
        line(x, 9.5, x, 14.5) +
        line(y, 9.5, y, 14.5)
      )
    }
    case 'snap': {
      const l = 4 + 2.3 * p
      return (
        `M3.2 ${l}h5V13a3.8 3.8 0 0 0 7.6 0V${l}h5V13a8.8 8.8 0 0 1-17.6 0ZM3.2 ${l + 3.5}h5m8 0h5` +
        line(3.2, 4 - 0.8 * p, 8.2 + 3.8 * p, 4 - 0.8 * p) +
        line(15.8 - 3.8 * p, 4 - 0.8 * p, 20.8, 4 - 0.8 * p)
      )
    }
    case 'zip': {
      const limit = 14 - 6.25 * p
      return (
        'M4.6 5q0-2 2-2H15l4.5 4.4V19q0 2-2 2H6.6q-2 0-2-2Z' +
        `M10 3v2h2v2h-2V${Math.max(7, limit - 1)}` +
        box(9, limit, 4, 3.5, 0.8) +
        `M9 ${limit + 3}L${9 - 1.6 * p} ${17 + 1.6 * p}M13 ${limit + 3}L${13 + 1.6 * p} ${17 + 1.6 * p}`
      )
    }
    case 'fit':
      return (
        'M3.4 9V5.4q0-2 2-2H9m6 0h3.6q2 0 2 2V9m0 6v3.6q0 2-2 2H15m-6 0H5.4q-2 0-2-2V15' +
        line(9 + 6 * scan, 12 - 3 * p, 15 + 6 * scan, 12 - 3 * p) +
        line(12 + 6 * scan, 9 - 3 * p, 12 + 6 * scan, 15 - 3 * p)
      )
    case 'rotate': {
      const a = (PI / 2) * p,
        ox = 11.8,
        oy = 16.4
      const pt = (x, y) => `${ox + x * cos(a) - y * sin(a)} ${oy + x * sin(a) + y * cos(a)}`
      return (
        'M3.3 8.1V4h4.1M3.6 4.3l4.1 4.1M15 3.5h2.4q3.4 0 3.4 3.4v2.7' +
        `M${pt(-5, -3)}L${pt(5, -3)}L${pt(5, 3)}L${pt(-5, 3)}Z`
      )
    }
    case 'versions': {
      const a = -PI * 2 * turn
      return (
        `M3.1 11A9.15 9.15 0 1 1 ${polar(-2.3 - 1.7 * p, 9.15)}M3 ${4.6 + 2.6 * p}V11h${6 - 2.6 * p}` +
        line(12, 12, 12 + 5 * sin(a), 12 - 5 * cos(a)) +
        line(12, 12, 12 + 3.4 * cos(0.52 - 0.73 * p), 12 + 3.4 * sin(0.52 - 0.73 * p))
      )
    }
    case 'reset': {
      const a = 2.64 - 2.49 * p
      return `M3.6 10A8.6 8.6 0 ${a > 0.234 ? 1 : 0} 1 ${12 + 8.6 * cos(a)} ${12 + 8.6 * sin(a)}M3.6 4v6h5.8`
    }

    // Application drawings also serve as the header controls on narrow screens.
    case 'metro':
      return (
        arc(5.6, 18.3, 2.7) +
        arc(18.4, 5.7, 2.7) +
        `M8.3 18.3H${14 - 3 * p}c6 0 6-6.3 0-6.3H${10 + 3 * p}c-6 0-6-6.3 0-6.3h${5.7 - 3 * p}`
      )
    case 'beats':
      return (
        arc(12, 12, 9.2) +
        arc(12, 12, 2.2) +
        seq(4, i => {
          const a = (i * PI) / 2 + turn * PI * 0.5
          return line(12 + 5.6 * sin(a), 12 - 5.6 * cos(a), 12 + 8.9 * sin(a), 12 - 8.9 * cos(a))
        })
      )
    case 'typecraft': {
      const x = 3 * scan
      return `M${3.3 + x} 9.6V${5 + p * 1.8}Q${12 + x} ${1 - 2.6 * p} ${20.7 + x} ${5 + p * 1.8}V9.6M${12 + x} ${3 + p * 0.6}L${12 - x} 20.5M${8 - x} 20.5h8`
    }
    case 'world':
      return (
        arc(12, 12, 9.35) +
        `M12 2.65C${17.8 + scan * 4} 6.8 ${17.8 + scan * 4} 17.2 12 21.35C${6.2 + scan * 4} 17.2 ${6.2 + scan * 4} 6.8 12 2.65ZM2.75 12Q12 ${12 + p * 5} 21.25 12`
      )
    case 'reader': {
      const x = 21.6 - 19.2 * p
      return `M12 6Q7.5 3 2.4 4.4V19q5.1-1.3 9.6 1 4.5-2.3 9.6-1V4.4Q16.5 3 12 6ZM12 6V20M12 6Q${(12 + x) * 0.5} 3 ${x} ${4.4 - 2.2 * p}v14.6Q${(12 + x) * 0.5} ${17.7 - 1.8 * p} 12 20`
    }
    case 'ledger': {
      return (
        box(3, 3.4, 18, 17.2, 3) +
        seq(3, i => {
          const k = pulse(i * 0.13, 0.73 + i * 0.13)
          const y = 7.7 + i * 4.3 + 1.75 * k
          return line(6.5, y, 11.5 + 4.55 * k, y) + line(15.5 + 1.6 * k, y, 17.5, y)
        })
      )
    }
    case 'trace':
      return seq(4, i => {
        const x = [3, 9, 6, 14][i] + 1.56 * wave(i + 1)
        return box(x, 3.3 + 4.9 * i, [9, 8, 6, 7][i], 2.6, 1.05)
      })
    case 'diff':
      return (
        box(2.6, 3.4, 18.8, 17.2, 2.5) +
        `M${12 + 3.9 * scan} 3.6V20M${5 + 1.95 * scan} ${8.5 + 6.5 * p}h4.5m-2.25-2.2v4.4M${14.4 + 1.95 * scan} ${15 - 6.5 * p}h4.5`
      )
    case 'vector':
      return box(3, 3, 12, 12, 2.4) + arc(14.9 - 4 * p, 14.9 - p * 4, 6.5)
    case 'focus':
      return (
        arc(12, 13.5, 8.3) +
        `M9.2 ${2.1 + 2.25 * pulse(0, 0.48)}H14.8M12 2.1v3M19.8 5.8l-2 2` +
        'M12 13.5L' +
        polar(0.77 + PI * 2 * turn, 6, 12, 13.5)
      )
    case 'cards':
      return (
        box(3.5, 8, 14.5, 12.8, 2.4) +
        `M7 5.3l9.8 ${-2.5 + p * 1.9}q2.4-.6 2.9 1.8l2.4 9q.6 2.4-1.7 3M7.8 14.4H${13.7 - 3 * p}`
      )
    case 'motionlab':
      return (
        `M2.5 18.5H${5.7 + 2 * p}L${11.7 + 2 * p} 5.6H21.6M2.5 5.6H6M17 18.5H21.6` +
        arc(8.6 + 2 * p, 12, 2.2)
      )
    case 'filemap':
      return seq(3, i => {
        const y = 5 + i * 7,
          start = [4.3, 10.7, 7][i] + wave(1 + i) * 3,
          end = start + [7.3, 8.6, 6.3][i]
        return `M2.3 ${y}H${start}M${end} ${y}H21.7` + box(start, y - 1.95, end - start, 3.9, 1.55)
      })
    case 'stratum':
      return `M2.5 12H21.5M2.5 9C7 9 ${9 - p * 4} ${3 + 3 * scan} 12 3S17 9 21.5 9M2.5 15C8 15 ${9 + wave(2) * 4} 21 12 21S16 15 21.5 15`
    case 'tokens': {
      const rad = 3.25 - 1.7 * p,
        mid = 6.4 - p
      return `M3.2 ${mid}a8.8 ${rad} 0 1 0 17.6 0a8.8 ${rad} 0 1 0 -17.6 0ZM3.2 ${mid}V17.4C3.2 22 20.8 22 20.8 17.4V${mid}M3.2 ${12 + p * 1.3}c0 4.55 17.6 4.55 17.6 0`
    }
    case 'ridge': {
      return seq(3, i => {
        const peak = [10, 12.4, 14.4][i] + wave(i) * 3,
          y = 11.4 + 4.55 * i
        const h = [8.1, 6.2, 5.7][i] + wave(2 + i) * 1.5
        return `M2.6 ${y}C${peak - 2.5} ${y} ${peak - 3.8} ${y - h} ${peak} ${y - h}S${peak + 2.6} ${y} 21.4 ${y}`
      })
    }
    case 'alluvial':
      return `M2.8 4.2v6.2m0 3.6v5.8M21.2 4.2v6.2m0 3.6v5.8M5.6 6C${11 + 6 * wave(1)} 6 ${11 + 6 * wave(2)} 15 18.4 15M5.6 9C${11 + 6 * wave(1)} 9 ${11 + 6 * wave(2)} 18 18.4 18M5.6 17C${11 + 6 * wave(1)} 17 ${11 + 6 * wave(2)} 7 18.4 7`
    case 'outliers':
      return (
        seq(6, i => {
          const y = [13.8, 8.4, 16.6, 3.8, 12.5, 7.4][i] + wave(i) * 4,
            x = 3.4 + i * 3.45
          return line(x, y, x, y + (i % 2 ? 3.7 : 2.5))
        }) + 'M3.5 21H20.5'
      )
    case 'matrix':
      return seq(9, i => {
        const x = 5.1 + (i % 3) * 6.9,
          y = 5.1 + Math.floor(i / 3) * 6.9
        const r = 2.15 + wave(i) * 0.8
        return box(x - r, y - r, 2 * r, 2 * r, 0.9)
      })
    case 'daily':
      return seq(4, i => {
        const h = [6, 11.5, 17.8, 10][i] + [10, -7, -10, 6][i] * pulse(i * 0.09, 0.71 + i * 0.09)
        return line(4.2 + i * 5.2, 20.6, 4.2 + i * 5.2, 20.6 - h)
      })
    case 'stream':
      return seq(
        3,
        i =>
          `M2.5 ${6.2 + i * 6}C9 ${6.2 + 6 * i} ${11 + 8 * scan} ${18.7 - i * 6} 21.5 ${16.8 - i * 6}`
      )
    case 'pace':
      return `M3 4V20.4H21M6.3 16.8C11.5 ${15.7 - 6 * p} ${12.1 + 2 * scan} 15 20 4.2M11 15.8l2-1m3-1.5 2-1`
    case 'ring': {
      const a = 1 - 1.92 * p
      const x = 12 + 9.2 * cos(a),
        y = 12 + 9.2 * sin(a)
      return `M${12 + 1.8 * p} ${2.8 - 1.2 * p}A9.2 9.2 0 0 1 ${x + 1.8 * p} ${y - 1.2 * p}L${12 + 1.8 * p} ${12 - 1.2 * p}ZM${x} ${y}A9.2 9.2 0 1 1 12 2.8V12Z`
    }
    case 'proof':
      return (
        box(2.6, 3.8, 18.8, 16.4, 2.3) + `M${10.3 + 4 * p} 4v16M${10.3 + 4 * p} ${11 + 3 * p}H21`
      )
    case 'external': {
      // A link that leaves the app: the arrow lifts out of its frame and settles back.
      const d = 1.5 * p
      return `M10.5 4.8H7.2Q4.8 4.8 4.8 7.2V16.8Q4.8 19.2 7.2 19.2H16.8Q19.2 19.2 19.2 16.8V13.5M${13.6 + d} ${4.8 - d}H${19.2 + d}V${10.4 - d}M${19.2 + d} ${4.8 - d}L${11.2 + d * 0.4} ${12.8 - d * 0.4}`
    }
  }
}
function compactPath(d) {
  return d.replace(/-?\d+\.\d+(?:e[+-]?\d+)?/gi, s => String(+Number(s).toFixed(2)))
}
const glyphNames = [
  'eye',
  'eyeOff',
  'git',
  'branch',
  'repo',
  'merge',
  'rebase',
  'pick',
  'commit',
  'split',
  'files',
  'newFolder',
  'file',
  'codefile',
  'calendar',
  'audio',
  'tasks',
  'photo',
  'mail',
  'inbox',
  'notes',
  'flow',
  'insights',
  'transfers',
  'inspect',
  'code',
  'search',
  'filter',
  'sort',
  'close',
  'check',
  'circled',
  'circle',
  'add',
  'minus',
  'down',
  'up',
  'left',
  'right',
  'arrow',
  'back',
  'enter',
  'copy',
  'undo',
  'redo',
  'reset',
  'fit',
  'expand',
  'shrink',
  'tag',
  'settings',
  'tune',
  'clock',
  'edit',
  'trash',
  'grid',
  'list',
  'square',
  'play',
  'pause',
  'link',
  'upload',
  'star',
  'keyboard',
  'panel',
  'cube',
  'layers',
  'alert',
  'compare',
  'rotate',
  'mirror',
  'aperture',
  'fitWidth',
  'start',
  'repeat',
  'cut',
  'snap',
  'speaker',
  'piano',
  'beat',
  'note',
  'gap',
  'calendarPlus',
  'pin',
  'board',
  'checklist',
  'person',
  'attach',
  'urgent',
  'archive',
  'mailOpen',
  'compose',
  'reply',
  'forward',
  'snooze',
  'sidebar',
  'thumbtack',
  'type',
  'bold',
  'italic',
  'underline',
  'strike',
  'quote',
  'h2',
  'text',
  'versions',
  'bookmark',
  'package',
  'zip',
  'blocks',
  'metro',
  'beats',
  'typecraft',
  'world',
  'reader',
  'ledger',
  'trace',
  'diff',
  'vector',
  'focus',
  'cards',
  'motionlab',
  'proof',
  'filemap',
  'stratum',
  'tokens',
  'ridge',
  'matrix',
  'daily',
  'pace',
  'stream',
  'ring',
  'alluvial',
  'outliers',
  'more',
  'appgrid',
  'grip',
  'glyphs',
  'disk',
  'jsonview',
  'swatches',
  'external',
]
const movingGlyphs = new Set(glyphNames)
for (const name of movingGlyphs) {
  const path = glyphPath(name, 0)
  if (!path) throw Error('Missing icon geometry for ' + name)
  DRAW[name] = compactPath(path)
}
const glyphDuration = key =>
  ({
    audio: 660,
    disk: 710,
    swatches: 657,
    jsonview: 575,
    keyboard: 690,
    ledger: 620,
    focus: 680,
    versions: 625,
    package: 585,
    cube: 570,
    reader: 675,
    calendarPlus: 585,
    glyphs: 680,
    settings: 545,
    appgrid: 525,
    star: 585,
    down: 370,
    up: 370,
    right: 370,
    left: 370,
    check: 430,
    quote: 610,
    text: 640,
    piano: 625,
    pin: 620,
    beat: 580,
    note: 625,
    beats: 560,
    clock: 575,
    merge: 575,
    calendar: 570,
    world: 680,
    git: 610,
    files: 560,
    rebase: 570,
    search: 495,
  })[key] || 490
const glyphJobs = new WeakMap()
const glyphFrame = (key, t) => {
  if (t <= 0 || t >= 1) return DRAW[key]
  // Let the first gesture read immediately. The profile of each drawing
  // eases into its closing pose, including the rotational symmetries.
  const u = 0.33 * t + 0.52 * (1 - (1 - t) ** 1.68) + 0.15 * smooth(t)
  return compactPath(glyphPath(key, u))
}
function stopGlyph(svg) {
  const job = glyphJobs.get(svg)
  if (!job) return
  cancelAnimationFrame(job.frame)
  svg.firstElementChild?.setAttribute('d', DRAW[job.key])
  glyphJobs.delete(svg)
}
function animateGlyph(button) {
  if (!button || button.disabled || motion.still || !motion.pace) return
  const svg = button.matches?.('svg.i') ? button : button.querySelector('svg.i')
  if (!svg || glyphJobs.has(svg) || svg.closest('[data-scrub]')) return
  const key = Array.from(svg.classList)
    .find(s => s.startsWith('i-'))
    ?.slice(2)
  const path = svg.firstElementChild
  if (!movingGlyphs.has(key) || !path?.matches('path') || svg.childElementCount !== 1) return
  const job = { key, start: performance.now(), ms: glyphDuration(key) * motion.pace }
  glyphJobs.set(svg, job)
  function tick(now) {
    const u = (now - job.start) / job.ms
    if (motion.still || u >= 1 || !svg.isConnected) return stopGlyph(svg)
    path.setAttribute('d', glyphFrame(key, u))
    job.frame = requestAnimationFrame(tick)
  }
  job.frame = requestAnimationFrame(tick)
}
document.addEventListener('pointerover', e => {
  if (e.pointerType !== 'mouse' || e.buttons) return
  const button = e.target.closest?.('button')
  if (!button || button.contains(e.relatedTarget) || button.closest('.results,.fl-flight')) return
  animateGlyph(button)
})
document.addEventListener('focusin', e => {
  if (e.target.matches?.('button:focus-visible')) animateGlyph(e.target)
})

export { icon, mark, animateGlyph, stopGlyph, DRAW, movingGlyphs }
