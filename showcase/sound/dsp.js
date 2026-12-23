// Node side DSP for mixing, mastering and measurement: biquads, BS.1770-4
// loudness, 4x true-peak estimation, a true-peak lookahead limiter, a glue
// compressor and 24-bit WAV I/O. Signals are Float32Array channels.
import fs from 'node:fs'
import { rng } from './rng.js'

export const db = x => 20 * Math.log10(Math.max(1e-12, x))
export const undb = d => 10 ** (d / 20)

/* ---------- Biquads (RBJ cookbook), run in double precision ---------- */
export function biquad(type, f, rate, q = 0.7071, gainDb = 0) {
  const w = (2 * Math.PI * f) / rate
  const cs = Math.cos(w)
  const sn = Math.sin(w)
  const alpha = sn / (2 * q)
  const A = 10 ** (gainDb / 40)
  let b0, b1, b2, a0, a1, a2
  switch (type) {
    case 'lowpass': b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break
    case 'highpass': b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break
    case 'bandpass': b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha; break
    case 'peaking': b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A; break
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha
      b0 = A * (A + 1 - (A - 1) * cs + s); b1 = 2 * A * (A - 1 - (A + 1) * cs); b2 = A * (A + 1 - (A - 1) * cs - s)
      a0 = A + 1 + (A - 1) * cs + s; a1 = -2 * (A - 1 + (A + 1) * cs); a2 = A + 1 + (A - 1) * cs - s
      break
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha
      b0 = A * (A + 1 + (A - 1) * cs + s); b1 = -2 * A * (A - 1 + (A + 1) * cs); b2 = A * (A + 1 + (A - 1) * cs - s)
      a0 = A + 1 - (A - 1) * cs + s; a1 = 2 * (A - 1 - (A + 1) * cs); a2 = A + 1 - (A - 1) * cs - s
      break
    }
    default: throw new Error('biquad type ' + type)
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}
export function filter(x, [b0, b1, b2, a1, a2], out = new Float32Array(x.length)) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x0; y2 = y1; y1 = y0
    out[i] = y0
  }
  return out
}
export const filterAll = (chs, coeffs) => chs.map(c => filter(c, coeffs))

/* ---------- Loudness (ITU-R BS.1770-4 / EBU R128) ---------- */
const K1 = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]
const K2 = [1.0, -2.0, 1.0, -1.99004745483398, 0.99007225036621]
export function loudness(chs, rate) {
  if (rate !== 48000) throw new Error('K-weighting coefficients are for 48 kHz')
  const k = chs.map(c => filter(filter(c, K1), K2))
  const n = k[0].length
  const cum = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) {
    let s = 0
    for (const c of k) s += c[i] * c[i]
    cum[i + 1] = cum[i] + s
  }
  const lufs = z => -0.691 + 10 * Math.log10(Math.max(1e-20, z))
  const win = (len, hop) => {
    const L = Math.round(len * rate)
    const H = Math.round(hop * rate)
    const out = []
    for (let s = 0; s + L <= n; s += H) out.push({ t: (s + L) / rate, z: (cum[s + L] - cum[s]) / L })
    return out
  }
  const blocks = win(0.4, 0.1)
  const abs = blocks.filter(b => lufs(b.z) > -70)
  const mean = list => list.reduce((a, b) => a + b.z, 0) / Math.max(1, list.length)
  const rel = lufs(mean(abs)) - 10
  const gated = abs.filter(b => lufs(b.z) > rel)
  const integrated = lufs(mean(gated))
  const short = win(3, 0.1).map(b => ({ t: b.t, lufs: lufs(b.z) }))
  // Loudness range (EBU Tech 3342): 10th to 95th percentile of gated short-term.
  const st = short.map(s => s.lufs).filter(v => v > -70)
  const stRel = 10 * Math.log10(st.reduce((a, v) => a + 10 ** (v / 10), 0) / Math.max(1, st.length)) - 20
  const sorted = st.filter(v => v > stRel).sort((a, b) => a - b)
  const pct = p => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))]
  return { integrated, lra: sorted.length ? pct(0.95) - pct(0.1) : 0, momentary: blocks.map(b => ({ t: b.t, lufs: lufs(b.z) })), short }
}

/* ---------- True peak: 4x windowed-sinc interpolation ---------- */
const TAPS = 24
const bessel0 = x => {
  let s = 1, t = 1
  for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t }
  return s
}
const PHASES = [0.25, 0.5, 0.75].map(frac => {
  const h = new Float64Array(TAPS)
  let sum = 0
  for (let j = 0; j < TAPS; j++) {
    const x = j - (TAPS / 2 - 1) - frac // tap at input offset j-(TAPS/2-1) relative to n, evaluated at n+frac
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)
    const r = x / (TAPS / 2)
    const w = Math.abs(r) <= 1 ? bessel0(8 * Math.sqrt(1 - r * r)) / bessel0(8) : 0
    h[j] = sinc * w
    sum += h[j]
  }
  for (let j = 0; j < TAPS; j++) h[j] /= sum
  return h
})
// Per-sample peak of the reconstructed signal between n and n+1, max over channels.
export function truePeaks(chs) {
  const n = chs[0].length
  const out = new Float32Array(n)
  const off = TAPS / 2 - 1
  for (const c of chs) {
    for (let i = 0; i < n; i++) {
      let m = Math.abs(c[i])
      if (i >= off && i + TAPS - off < n) {
        for (const h of PHASES) {
          let y = 0
          for (let j = 0; j < TAPS; j++) y += h[j] * c[i - off + j]
          const a = Math.abs(y)
          if (a > m) m = a
        }
      }
      if (m > out[i]) out[i] = m
    }
  }
  return out
}
export const truePeak = chs => truePeaks(chs).reduce((a, v) => (v > a ? v : a), 0)

/* ---------- Oversampled soft clipper (residual form) ----------
   Upsample 4x, clip softly (linear below `knee`, tanh into `ceiling`), and
   add back only the decimated clipping residual, so everything below the
   knee passes bit-exact and only the rare coincident peaks are shaped. */
const DEC_TAPS = 127
const DECIM = (() => {
  const h = new Float64Array(DEC_TAPS)
  const fc = 20500 / 192000
  let sum = 0
  for (let j = 0; j < DEC_TAPS; j++) {
    const x = j - (DEC_TAPS - 1) / 2
    const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x)
    const r = x / ((DEC_TAPS - 1) / 2)
    h[j] = sinc * (bessel0(8 * Math.sqrt(Math.max(0, 1 - r * r))) / bessel0(8))
    sum += h[j]
  }
  for (let j = 0; j < DEC_TAPS; j++) h[j] /= sum
  return h
})()
export function softClip(chs, { knee, ceiling }) {
  const n = chs[0].length
  const off = TAPS / 2 - 1
  const curve = a => (a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)))
  let maxCut = 0
  let samples = 0
  const out = chs.map(c => {
    const y = Float32Array.from(c)
    // Residual at 4x: index 4*i + p is the point i + p/4.
    const res = new Map()
    for (let i = off; i < n - TAPS; i++) {
      for (let p = 0; p < 4; p++) {
        let v
        if (p === 0) v = c[i]
        else {
          const h = PHASES[p - 1]
          v = 0
          for (let j = 0; j < TAPS; j++) v += h[j] * c[i - off + j]
        }
        const a = Math.abs(v)
        if (a > knee) {
          const r = Math.sign(v) * (curve(a) - a)
          res.set(4 * i + p, r)
          if (-db(curve(a) / a) > maxCut) maxCut = -db(curve(a) / a)
        }
      }
    }
    samples += res.size / 4
    if (!res.size) return y
    // Decimate the residual (a dense 4x signal): y[i] += sum_j h[j] * r[4i + j - centre].
    const center = (DEC_TAPS - 1) / 2
    const touched = new Set()
    for (const k of res.keys()) {
      const lo = Math.ceil((k - DEC_TAPS + 1 + center) / 4)
      const hi = Math.floor((k + center) / 4)
      for (let i = lo; i <= hi; i++) touched.add(i)
    }
    for (const i of touched) {
      if (i < 0 || i >= n) continue
      let acc = 0
      for (let j = 0; j < DEC_TAPS; j++) {
        const r = res.get(4 * i + j - center)
        if (r) acc += DECIM[j] * r
      }
      y[i] += acc
    }
    return y
  })
  return { out, maxCut, clippedMs: (samples / 48000) * 1000 }
}
/* ---------- Lookahead true-peak limiter ----------
   Required gain per sample from the true-peak estimate, a sliding minimum over
   the lookahead, an exponential release, then a moving average as long as the
   lookahead. Because every sample of the averaged window is <= the requirement
   at the peak, the output never exceeds the ceiling (up to interpolation error). */
export function limit(chs, rate, { ceiling, lookahead = 0.0015, release = 0.09 }) {
  const n = chs[0].length
  const tp = truePeaks(chs)
  const la = Math.max(1, Math.round(lookahead * rate))
  const req = new Float32Array(n)
  for (let i = 0; i < n; i++) req[i] = tp[i] > ceiling ? ceiling / tp[i] : 1
  // Sliding minimum over [i, i + la] with a monotonic deque.
  const hold = new Float32Array(n)
  const dq = new Int32Array(n + la + 1)
  let head = 0, tail = 0
  for (let j = 0; j < n + la; j++) {
    if (j < n) {
      while (tail > head && req[dq[tail - 1]] >= req[j]) tail--
      dq[tail++] = j
    }
    const i = j - la
    if (i >= 0) {
      while (dq[head] < i) head++
      hold[i] = req[dq[head]]
    }
  }
  const rel = Math.exp(-1 / (release * rate))
  let g = 1
  for (let i = 0; i < n; i++) {
    g = Math.min(hold[i], 1 - (1 - g) * rel)
    hold[i] = g
  }
  const gainCurve = new Float32Array(n)
  let acc = la + 1 // window [i - la, i]; indices before 0 count as unity gain
  for (let i = 0; i < n; i++) {
    acc += hold[i] - (i - la - 1 >= 0 ? hold[i - la - 1] : 1)
    gainCurve[i] = Math.min(1, acc / (la + 1))
  }
  let maxGr = 0, sumGr = 0, count = 0
  const out = chs.map(c => {
    const o = new Float32Array(n)
    for (let i = 0; i < n; i++) o[i] = c[i] * gainCurve[i]
    return o
  })
  for (let i = 0; i < n; i++) {
    const gr = -db(gainCurve[i])
    if (gr > maxGr) maxGr = gr
    if (gr > 0.05) { sumGr += gr; count++ }
  }
  return { out, maxGr, activeSeconds: count / rate, meanGr: count ? sumGr / count : 0 }
}

/* ---------- Glue compressor: stereo-linked, soft knee, log-domain smoothing ---------- */
export function compress(chs, rate, { threshold = -18, ratio = 2, knee = 6, attack = 0.02, release = 0.16, makeup = 0, detector = 0.005 }) {
  const n = chs[0].length
  const aA = Math.exp(-1 / (attack * rate))
  const aR = Math.exp(-1 / (release * rate))
  const aD = Math.exp(-1 / (detector * rate))
  let env = 0, ms = 0, maxGr = 0, sumGr = 0
  const g = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let p = 0
    for (const c of chs) p = Math.max(p, c[i] * c[i])
    ms = aD * ms + (1 - aD) * p
    const x = 10 * Math.log10(ms + 1e-20)
    const over = x - threshold
    let gr = 0
    if (2 * over > knee) gr = over * (1 / ratio - 1)
    else if (2 * over > -knee) gr = ((1 / ratio - 1) * (over + knee / 2) ** 2) / (2 * knee)
    env = gr < env ? aA * env + (1 - aA) * gr : aR * env + (1 - aR) * gr
    g[i] = undb(env + makeup)
    if (-env > maxGr) maxGr = -env
    sumGr -= env
  }
  return { out: chs.map(c => c.map((v, i) => v * g[i])), maxGr, meanGr: sumGr / n }
}

/* ---------- WAV I/O ---------- */
export function writeWav(file, chs, rate, { bits = 24, dither = true } = {}) {
  const n = chs[0].length
  const nc = chs.length
  const bps = bits / 8
  const buf = Buffer.alloc(44 + n * nc * bps)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + n * nc * bps, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(bits === 32 ? 3 : 1, 20)
  buf.writeUInt16LE(nc, 22)
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * nc * bps, 28)
  buf.writeUInt16LE(nc * bps, 32)
  buf.writeUInt16LE(bits, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(n * nc * bps, 40)
  const R = rng('bench-dither')
  let clipped = 0
  let o = 44
  const full = 2 ** (bits - 1)
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      if (bits === 32) { buf.writeFloatLE(chs[c][i], o); o += 4; continue }
      let v = chs[c][i] * (full - 1) + (dither ? R() - R() : 0)
      v = Math.round(v)
      if (v > full - 1) { v = full - 1; clipped++ }
      if (v < -full) { v = -full; clipped++ }
      if (bits === 24) buf.writeIntLE(v, o, 3)
      else buf.writeInt16LE(v, o)
      o += bps
    }
  }
  fs.writeFileSync(file, buf)
  return { clipped }
}

export function readWav(file) {
  const b = fs.readFileSync(file)
  let p = 12
  let fmt = null
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4)
    const size = b.readUInt32LE(p + 4)
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(p + 8), nc: b.readUInt16LE(p + 10), rate: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) }
    if (id === 'data') {
      const bps = fmt.bits / 8
      const n = Math.floor(size / (bps * fmt.nc))
      const chs = Array.from({ length: fmt.nc }, () => new Float32Array(n))
      let o = p + 8
      for (let i = 0; i < n; i++)
        for (let c = 0; c < fmt.nc; c++) {
          chs[c][i] = fmt.bits === 32 ? b.readFloatLE(o) : fmt.bits === 24 ? b.readIntLE(o, 3) / 8388608 : b.readInt16LE(o) / 32768
          o += bps
        }
      return { rate: fmt.rate, bits: fmt.bits, chs }
    }
    p += 8 + size + (size % 2)
  }
  throw new Error('no data chunk in ' + file)
}
