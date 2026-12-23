// Film kit core: easing, keyframe tracks and the 4x4 matrix math that mirrors
// CSS transforms. Pure functions only; see kit.js for the API documentation.

export const W = 1920
export const H = 1080

/* ---------- Numbers ---------- */
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export const prog = (t, t0, t1) => clamp((t - t0) / (t1 - t0 || 1e-9))
export const smoothstep = (a, b, x) => {
  const k = clamp((x - a) / (b - a || 1e-9))
  return k * k * (3 - 2 * k)
}

/* ---------- Easing (Ply's curves plus a few for motion design) ---------- */
export function cubic(x1, y1, x2, y2) {
  const at = (a, b, u) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u
  return t => {
    if (t <= 0) return 0
    if (t >= 1) return 1
    let lo = 0
    let hi = 1
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < t) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}
export const E = {
  linear: t => t,
  ease: cubic(0.2, 0.74, 0.19, 1),
  inout: cubic(0.54, 0.015, 0.2, 1),
  glide: cubic(0.45, 0, 0.15, 1),
  out: t => 1 - (1 - t) ** 3,
  in: t => t * t * t,
  smooth: t => t * t * (3 - 2 * t),
  expo: cubic(0.16, 1, 0.3, 1),
  whip: cubic(0.72, 0, 0.28, 1),
  dive: cubic(0.6, 0, 0.35, 1),
  back: t => {
    const c = 1.55
    const u = t - 1
    return t <= 0 ? 0 : t >= 1 ? 1 : 1 + (c + 1) * u * u * u + c * u * u
  },
  step: t => (t >= 1 ? 1 : 0),
}
export const easeOf = e => (typeof e === 'function' ? e : E[e] || E.inout)

/* ---------- Keyframe tracks ----------
   keys: [[t, {field: value, ...}, ease?], ...]. Every field interpolates on its
   own, over the keys that mention it, with the ease of the key it moves to.
   Numbers interpolate; other values (strings, arrays) switch at the key. */
function sample(list, t) {
  if (t <= list[0][0]) return list[0][1]
  const n = list.length - 1
  if (t >= list[n][0]) return list[n][1]
  let lo = 0
  let hi = n
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (list[mid][0] <= t) lo = mid
    else hi = mid
  }
  const [t0, v0] = list[lo]
  const [t1, v1, e] = list[hi]
  if (typeof v0 !== 'number' || typeof v1 !== 'number') return v0
  return v0 + (v1 - v0) * e((t - t0) / (t1 - t0 || 1))
}
export function track(spec, defaults = {}, normalize = null) {
  if (typeof spec === 'function') return { at: t => ({ ...defaults, ...spec(t) }), has: () => true, fields: [] }
  if (spec && !Array.isArray(spec)) spec = [[-1e9, spec]]
  const fields = {}
  for (const key of spec || []) {
    const [t, vals = {}, ease] = key
    const v = normalize ? normalize(vals) : vals
    for (const [name, value] of Object.entries(v)) if (value !== undefined) (fields[name] ||= []).push([t, value, easeOf(ease)])
  }
  for (const list of Object.values(fields)) list.sort((a, b) => a[0] - b[0])
  const names = Object.keys(fields)
  return {
    at(t) {
      const out = { ...defaults }
      for (const name of names) out[name] = sample(fields[name], t)
      return out
    },
    has: name => !!fields[name],
    fields: names,
  }
}
// A single number over time: number, [[t, value, ease?], ...] or t => value.
export function scalar(spec, def = 0) {
  if (spec == null) return () => def
  if (typeof spec === 'number') return () => spec
  if (typeof spec === 'function') return spec
  const list = spec.map(([t, v, e]) => [t, v, easeOf(e)]).sort((a, b) => a[0] - b[0])
  if (!list.length) return () => def
  return t => sample(list, t)
}

/* ---------- 4x4 matrices, column-major like CSS matrix3d() ---------- */
export const M = {
  id: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16)
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4]
      const b1 = b[c * 4 + 1]
      const b2 = b[c * 4 + 2]
      const b3 = b[c * 4 + 3]
      o[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3
      o[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3
      o[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3
      o[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3
    }
    return o
  },
  chain: (...ms) => ms.reduce((a, b) => M.mul(a, b)),
  T: (x = 0, y = 0, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1],
  S: (x = 1, y = x, z = 1) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1],
  RX(d) {
    const r = (d * Math.PI) / 180
    const c = Math.cos(r)
    const s = Math.sin(r)
    return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]
  },
  RY(d) {
    const r = (d * Math.PI) / 180
    const c = Math.cos(r)
    const s = Math.sin(r)
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]
  },
  RZ(d) {
    const r = (d * Math.PI) / 180
    const c = Math.cos(r)
    const s = Math.sin(r)
    return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  },
  // CSS perspective(d) seen from (ox, oy): what `perspective` + `perspective-origin` do.
  P: (d, ox, oy) => M.chain(M.T(ox, oy), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -1 / d, 0, 0, 0, 1], M.T(-ox, -oy)),
  // 2D scale by k about screen point (x, y), applied after projection.
  zoomAt: (k, x, y) => [k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1, 0, x * (1 - k), y * (1 - k), 0, 1],
  apply(m, x, y, z = 0) {
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14], m[3] * x + m[7] * y + m[11] * z + m[15]]
  },
  // Screen position of a local point: {x, y, w}; w <= 0 means behind the eye.
  project(m, x, y, z = 0) {
    const p = M.apply(m, x, y, z)
    return { x: p[0] / p[3], y: p[1] / p[3], w: p[3] }
  },
  css(m) {
    let s = 'matrix3d('
    for (let i = 0; i < 16; i++) {
      const v = m[i]
      s += (Math.abs(v) < 1e-12 ? 0 : +v.toPrecision(12)) + (i < 15 ? ',' : ')')
    }
    return s
  },
}

/* ---------- Deterministic noise ---------- */
export const hash = (i, s) => {
  const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453
  return x - Math.floor(x)
}
export const noise1 = (x, s) => {
  const i = Math.floor(x)
  const f = x - i
  const k = f * f * (3 - 2 * f)
  return mix(hash(i, s), hash(i + 1, s), k)
}
export function rng(seed = 1) {
  let s = seed % 2147483647 || 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

/* ---------- Small DOM helpers ---------- */
export const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html != null) e.innerHTML = html
  if (parent) parent.append(e)
  return e
}
export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
// Set a style property only when it changes (cheap per-frame writes).
export function css(node, prop, value) {
  const k = '_' + prop
  if (node[k] === value) return
  node[k] = value
  node.style[prop] = value
}
export const px = v => (Math.abs(v) < 1e-4 ? '0' : v.toFixed(3)) + 'px'
export const show = (node, on) => css(node, 'display', on ? '' : 'none')
