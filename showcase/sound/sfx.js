// Browser side: designed sound effects. Each one lands its transient (or, for
// risers and reverses, its end) exactly on the event time. Per-event variation
// comes from a seeded stream (rig.rand(e)), so renders are repeatable.
import { tanhCurve } from './kit.js'

const filt = (ctx, type, f, q = 0.707) => {
  const b = ctx.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  return b
}
const send = (ctx, from, to, amount) => {
  if (!to || !amount) return
  const g = ctx.createGain()
  g.gain.value = amount
  from.connect(g).connect(to)
}
const pannerAt = (ctx, pan) => {
  const p = ctx.createStereoPanner()
  p.pan.value = Math.max(-1, Math.min(1, pan || 0))
  return p
}
// Short noise burst with a near-instant attack at t and exponential decay.
function burst(rig, t, dur, chain, peak, tau, attack = 0.0002) {
  const { ctx } = rig
  const s = ctx.createBufferSource()
  s.buffer = rig.nb
  s.loop = true
  s.start(t, rig.R() * 3)
  // Never cut the noise while its envelope is still audible (8 time constants = -70 dB).
  s.stop(t + Math.max(dur, attack + 8 * tau))
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setTargetAtTime(0, t + attack, tau)
  let node = s
  for (const f of chain) node = node.connect(f)
  node.connect(g)
  return g
}
function tone(rig, t, f, peak, tau, { type = 'sine', to = null, glide = 0.02, attack = 0.0004, len = tau * 9 } = {}) {
  const { ctx } = rig
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + glide)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setTargetAtTime(0, t + attack, tau)
  o.connect(g)
  o.start(t)
  o.stop(t + attack + len)
  return g
}
const curve = (n, fn) => Float32Array.from({ length: n }, (_, i) => fn(i / (n - 1)))
const loopNoise = (rig, t, dur) => {
  const s = rig.ctx.createBufferSource()
  s.buffer = rig.nb
  s.loop = true
  s.start(t, rig.R() * 3)
  s.stop(t + dur)
  return s
}

export const SFX = {
  click(rig, e, R) {
    const { ctx } = rig
    const v = e.gain
    const out = ctx.createGain()
    const p = pannerAt(ctx, e.pan)
    out.connect(filt(ctx, 'highpass', 700)).connect(filt(ctx, 'lowpass', 10000)).connect(p).connect(rig.out.dry)
    send(ctx, p, rig.out.plate, 0.05)
    burst(rig, e.t, 0.004, [filt(ctx, 'bandpass', 4800 * (1 + R.bi(0.08)), 1.3)], 0.9 * v, 0.0007).connect(out)
    tone(rig, e.t, 2600 * (1 + R.bi(0.06)), 0.07 * v, 0.004).connect(out)
    burst(rig, e.t + R.range(0.004, 0.007), 0.003, [filt(ctx, 'bandpass', 2300, 1)], 0.5 * v, 0.0009).connect(out)
    burst(rig, e.t + R.range(0.07, 0.1), 0.003, [filt(ctx, 'bandpass', 5500, 1.2)], 0.2 * v, 0.0006).connect(out)
  },
  key(rig, e, R) {
    const { ctx } = rig
    const big = R.chance(0.12)
    const v = e.gain * R.range(0.72, 1.12)
    const f0 = 1900 * R.range(0.8, 1.25) * (big ? 0.62 : 1)
    const out = ctx.createGain()
    const p = pannerAt(ctx, e.pan + R.bi(0.08))
    out.connect(filt(ctx, 'highpass', 150)).connect(filt(ctx, 'lowpass', 9000)).connect(p).connect(rig.out.dry)
    send(ctx, p, rig.out.plate, 0.04)
    burst(rig, e.t, 0.03, [filt(ctx, 'bandpass', f0, 0.9)], 0.75 * v, 0.0045).connect(out)
    tone(rig, e.t, 230 * R.range(0.85, 1.2), 0.09 * v, big ? 0.014 : 0.008, { to: 190, glide: 0.015 }).connect(out)
    burst(rig, e.t + R.range(0.01, 0.022), 0.003, [filt(ctx, 'highpass', 3000)], 0.18 * v, 0.0008).connect(out)
  },
  tick(rig, e, R) {
    const { ctx } = rig
    const v = e.gain
    const out = ctx.createGain()
    out.connect(filt(ctx, 'highpass', 600)).connect(pannerAt(ctx, e.pan)).connect(rig.out.dry)
    const k = 1 + R.bi(0.02)
    tone(rig, e.t, 3900 * k, 0.16 * v, 0.003).connect(out)
    tone(rig, e.t, 5650 * k, 0.07 * v, 0.0018).connect(out)
    tone(rig, e.t, 1350 * k, 0.06 * v, 0.005).connect(out)
    burst(rig, e.t, 0.002, [filt(ctx, 'highpass', 2500)], 0.35 * v, 0.0004).connect(out)
  },
  pop(rig, e, R) {
    const { ctx } = rig
    const v = e.gain
    const out = ctx.createGain()
    const p = pannerAt(ctx, e.pan)
    out.connect(filt(ctx, 'lowpass', 3500)).connect(p).connect(rig.out.dry)
    send(ctx, p, rig.out.plate, 0.1)
    const f = 430 * (1 + R.bi(0.04))
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(f, e.t)
    o.frequency.exponentialRampToValueAtTime(f * 2, e.t + 0.03)
    o.frequency.exponentialRampToValueAtTime(f * 2.12, e.t + 0.09)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, e.t)
    g.gain.linearRampToValueAtTime(0.3 * v, e.t + 0.0015)
    g.gain.setValueAtTime(0.3 * v, e.t + 0.012)
    g.gain.setTargetAtTime(0, e.t + 0.012, 0.032)
    o.connect(g).connect(out)
    const h = ctx.createGain()
    h.gain.value = 0.18
    o.connect(h).connect(g)
    o.start(e.t)
    o.stop(e.t + 0.35)
    burst(rig, e.t, 0.006, [filt(ctx, 'lowpass', 2000)], 0.08 * v, 0.0015).connect(out)
  },
  thud(rig, e, R) {
    const { ctx } = rig
    const v = e.gain
    const out = ctx.createGain()
    const p = pannerAt(ctx, e.pan)
    out.connect(p).connect(rig.out.dry)
    send(ctx, p, rig.out.plate, 0.07)
    tone(rig, e.t, 125, 0.55 * v, 0.075, { to: 52, glide: 0.09, attack: 0.0015 }).connect(out)
    burst(rig, e.t, 0.15, [filt(ctx, 'lowpass', 650)], 0.6 * v, 0.03, 0.001).connect(out)
    burst(rig, e.t, 0.08, [filt(ctx, 'bandpass', 480, 1.2)], 0.35 * v, 0.018, 0.001).connect(out)
    burst(rig, e.t, 0.01, [filt(ctx, 'bandpass', 2000, 1)], 0.05 * v, 0.001).connect(out)
  },
  whoosh(rig, e, R) {
    sweep(rig, e, R, { dur: e.dur || 0.6, peakAt: 0.55, f: [350, 2400, 520], q: 1.6, air: 0.35, travel: 0.8, level: 0.55, plate: 0.25, body: (e.dur || 0.6) >= 0.5 })
  },
  swipe(rig, e, R) {
    sweep(rig, e, R, { dur: e.dur || 0.3, peakAt: 0.4, f: [900, 5200, 2500], q: 1.2, air: 0.6, travel: 0.35, level: 0.42, plate: 0.18, body: false })
  },
  shimmer(rig, e, R) {
    const { ctx } = rig
    const v = e.gain
    const pool = [88, 91, 93, 96, 98, 100, 103]
    let at = e.t
    let idx = Math.floor(R() * 2)
    for (let k = 0; k < 5; k++) {
      const f = 440 * 2 ** ((pool[idx] - 69) / 12)
      const p = pannerAt(ctx, e.pan + R.bi(0.5))
      const g = ctx.createGain()
      tone(rig, at, f, 0.05 * v, R.range(0.28, 0.45), { attack: 0.002 }).connect(g)
      tone(rig, at, f * 2.76, 0.009 * v, 0.12, { attack: 0.002 }).connect(g)
      g.connect(p).connect(rig.out.dry)
      send(ctx, p, rig.out.del, 0.4)
      send(ctx, p, rig.out.plate, 0.35)
      at += R.range(0.028, 0.045)
      idx = Math.min(pool.length - 1, idx + 1 + Math.floor(R() * 2))
    }
    const air = ctx.createGain()
    air.gain.setValueAtTime(0, e.t)
    air.gain.linearRampToValueAtTime(0.05 * v, e.t + 0.04)
    air.gain.setTargetAtTime(0, e.t + 0.04, 0.22)
    loopNoise(rig, e.t, 1.6).connect(filt(ctx, 'highpass', 7500)).connect(air).connect(pannerAt(ctx, e.pan)).connect(rig.out.dry)
  },
  impact: (rig, e, R) => impact(rig, e, R),
  riser: (rig, e, R) => riser(rig, e, R),
  reverse: (rig, e, R) => reverse(rig, e, R),
}
// Whoosh and swipe: band-passed noise with a Doppler-like centre-frequency
// arc (rises while approaching, falls after passing), an air layer, optional
// low body, and stereo travel from one side to the other along `dir`.
function sweep(rig, e, R, o) {
  const { ctx } = rig
  const v = e.gain
  const d = o.dur
  const p = o.peakAt
  const amp = curve(96, x => (x < p ? (x / p) ** 2.2 : ((1 - x) / (1 - p)) ** 1.7))
  const [f0, f1, f2] = o.f
  const fc = curve(96, x => (x < p ? f0 * (f1 / f0) ** ((x / p) ** 1.4) : f1 * (f2 / f1) ** (((x - p) / (1 - p)) ** 0.8)))
  const dir = e.dir || 1
  const c = Math.max(-0.2, Math.min(0.2, e.pan || 0))
  const panC = curve(96, x => Math.max(-1, Math.min(1, c + dir * o.travel * (x * x * (3 - 2 * x) * 2 - 1))))
  const g = ctx.createGain()
  g.gain.setValueCurveAtTime(amp.map(a => a * o.level * v), e.t, d)
  const pan = ctx.createStereoPanner()
  pan.pan.setValueCurveAtTime(panC, e.t, d)
  g.connect(pan).connect(rig.out.dry)
  send(ctx, pan, rig.out.plate, o.plate)
  for (const [k, detune] of [[0, 1], [1, 1.12]]) {
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = o.q
    bp.frequency.setValueCurveAtTime(fc.map(f => f * detune), e.t, d)
    const side = pannerAt(ctx, k ? 0.5 : -0.5)
    loopNoise(rig, e.t, d + 0.02).connect(bp).connect(side).connect(g)
  }
  const air = ctx.createGain()
  air.gain.value = o.air
  loopNoise(rig, e.t, d + 0.02).connect(filt(ctx, 'highpass', 5000)).connect(air).connect(g)
  if (o.body) {
    const b = ctx.createOscillator()
    b.type = 'triangle'
    b.frequency.setValueCurveAtTime(curve(32, x => 110 * (1 + 0.2 * Math.cos(Math.PI * x)) * 0.8), e.t, d)
    const bg = ctx.createGain()
    bg.gain.value = 0.25
    b.connect(filt(ctx, 'lowpass', 300)).connect(bg).connect(g)
    b.start(e.t)
    b.stop(e.t + d + 0.02)
  }
}

// Deep hit: sub boom with a falling pitch, mid boom, noise body and crack,
// a darkening air tail and a long hall send.
export function impact(rig, e, R) {
  const { ctx } = rig
  const v = 0.7 * (e.gain != null ? e.gain : e.vel)
  const t = e.t
  const out = ctx.createGain()
  out.connect(rig.out.dry)
  const subG = ctx.createGain()
  const ws = ctx.createWaveShaper()
  ws.curve = tanhCurve(1.6)
  ws.oversample = '4x'
  const so = ctx.createOscillator()
  so.frequency.setValueAtTime(80, t)
  so.frequency.exponentialRampToValueAtTime(43, t + 0.18)
  so.frequency.exponentialRampToValueAtTime(30, t + 1.8)
  subG.gain.setValueAtTime(0, t)
  subG.gain.linearRampToValueAtTime(0.6 * v, t + 0.003)
  subG.gain.setTargetAtTime(0, t + 0.06, 0.5)
  so.connect(subG).connect(ws).connect(filt(ctx, 'lowpass', 1500)).connect(out)
  so.start(t)
  so.stop(t + 4.2)
  tone(rig, t, 150, 0.3 * v, 0.09, { to: 70, glide: 0.25, attack: 0.002 }).connect(out)
  const hit = ctx.createGain()
  hit.connect(out)
  send(ctx, hit, rig.out.rev, 0.55)
  burst(rig, t, 0.8, [filt(ctx, 'lowpass', 1100)], 0.5 * v, 0.11, 0.0015).connect(hit)
  burst(rig, t, 0.08, [filt(ctx, 'highpass', 2500)], 0.32 * v, 0.012, 0.0005).connect(hit)
  const lp = ctx.createBiquadFilter()
  lp.frequency.setValueAtTime(7000, t)
  lp.frequency.exponentialRampToValueAtTime(300, t + 1.8)
  const air = ctx.createGain()
  air.gain.setValueAtTime(0, t)
  air.gain.linearRampToValueAtTime(0.12 * v, t + 0.004)
  air.gain.setTargetAtTime(0, t + 0.004, 0.6)
  loopNoise(rig, t, 3.5).connect(lp).connect(air).connect(hit)
}

// Riser: noise through a rising band-pass plus a two-octave pitch sweep of
// detuned saws; swells exponentially and stops dead at t + dur.
export function riser(rig, e, R) {
  const { ctx } = rig
  const v = e.gain != null ? e.gain : e.vel
  const d = e.dur || 2
  const t = e.t
  const end = t + d
  const g = ctx.createGain()
  g.gain.setValueCurveAtTime(curve(128, x => 0.26 * v * x ** 2.4), t, d - 0.006)
  g.gain.linearRampToValueAtTime(0, end)
  g.connect(rig.out.dry)
  send(ctx, g, rig.out.plate, 0.22)
  for (const side of [-0.6, 0.6]) {
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2.2
    bp.frequency.setValueAtTime(300, t)
    bp.frequency.exponentialRampToValueAtTime(side < 0 ? 6500 : 7200, end)
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.setValueAtTime(120, t)
    hp.frequency.exponentialRampToValueAtTime(1200, end)
    const ng = ctx.createGain()
    ng.gain.value = 0.42
    loopNoise(rig, t, d + 0.01).connect(bp).connect(hp).connect(ng).connect(pannerAt(ctx, side)).connect(g)
  }
  const lp = ctx.createBiquadFilter()
  lp.frequency.setValueAtTime(700, t)
  lp.frequency.exponentialRampToValueAtTime(9000, end)
  const tg = ctx.createGain()
  tg.gain.value = 0.045
  lp.connect(tg).connect(g)
  for (const [cents, pan] of [[-14, -0.5], [0, 0], [14, 0.5]]) {
    const o = ctx.createOscillator()
    o.type = 'sawtooth'
    o.detune.value = cents
    o.frequency.setValueAtTime(196, t)
    o.frequency.exponentialRampToValueAtTime(784, end)
    o.connect(pannerAt(ctx, pan)).connect(lp)
    o.start(t)
    o.stop(end + 0.01)
  }
}

// Reverse cymbal: the kit crash played backwards so it swells into t + dur and
// ends there, with a noise swell on top for size.
export function reverse(rig, e, R) {
  const { ctx } = rig
  const v = e.gain != null ? e.gain : e.vel
  const d = e.dur || 1
  const end = e.t + d
  const src = ctx.createBufferSource()
  src.buffer = rig.revCrash
  const len = rig.revCrash.duration
  const g = ctx.createGain()
  g.gain.setValueCurveAtTime(curve(64, x => v * 0.3 * Math.min(1, x / 0.35) ** 2), e.t, d)
  src.connect(g).connect(rig.out.dry)
  send(ctx, g, rig.out.plate, 0.2)
  src.start(e.t, Math.max(0, len - d))
  const sw = ctx.createGain()
  sw.gain.setValueCurveAtTime(curve(64, x => v * 0.05 * Math.exp(5 * (x - 1)) * Math.min(1, (1 - x) * 200)), e.t, d)
  loopNoise(rig, e.t, d).connect(filt(ctx, 'highpass', 5000)).connect(sw).connect(rig.out.dry)
}

// Downlifter: noise closing from bright to dark with a falling sine.
export function down(rig, e, R) {
  const { ctx } = rig
  const v = e.vel
  const d = e.dur || 2
  const g = ctx.createGain()
  g.gain.setValueCurveAtTime(curve(64, x => v * Math.min(1, x / 0.02) * (1 - x) ** 2.2), e.t, d)
  g.connect(rig.out.dry)
  send(ctx, g, rig.out.rev, 0.35)
  const lp = ctx.createBiquadFilter()
  lp.frequency.setValueAtTime(9000, e.t)
  lp.frequency.exponentialRampToValueAtTime(250, e.t + d)
  const ng = ctx.createGain()
  ng.gain.value = 0.22
  loopNoise(rig, e.t, d).connect(lp).connect(ng).connect(g)
  const o = ctx.createOscillator()
  o.frequency.setValueAtTime(900, e.t)
  o.frequency.exponentialRampToValueAtTime(60, e.t + d)
  const og = ctx.createGain()
  og.gain.value = 0.035
  o.connect(og).connect(g)
  o.start(e.t)
  o.stop(e.t + d)
}
