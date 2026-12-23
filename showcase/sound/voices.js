// Browser side: the song's instruments. Each voice schedules its own nodes
// for one event and connects them to the rig's buses (rig.out).
import { tanhCurve } from './kit.js'

export const hz = n => 440 * 2 ** ((n - 69) / 12)
const filt = (ctx, type, f, q = 0.707, gain = 0) => {
  const b = ctx.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  b.gain.value = gain
  return b
}
// `phase` (0..1 cycle) starts the oscillator early so stacked voices don't
// all begin at the same point of their waveform (no coherent onset spikes);
// the envelope keeps the pre-roll silent.
const osc = (ctx, type, f, t0, t1, detune = 0, phase = 0) => {
  const o = ctx.createOscillator()
  if (typeof type === 'string') o.type = type
  else o.setPeriodicWave(type)
  o.frequency.value = f
  o.detune.value = detune
  o.start(Math.max(0, t0 - phase / f))
  o.stop(t1)
  return o
}
const sendTo = (ctx, from, to, amount) => {
  if (!to || !amount) return
  const g = ctx.createGain()
  g.gain.value = amount
  from.connect(g)
  g.connect(to)
}
// ADSR-ish envelope with exponential segments; returns the release end time.
function shape(param, t, { peak, attack, hold = 0, tau = null, sustain = 1, dur, release }) {
  param.value = 0
  param.setValueAtTime(0, t)
  param.setTargetAtTime(peak, t, attack / 3)
  if (tau) param.setTargetAtTime(peak * sustain, t + attack + hold, tau)
  param.setTargetAtTime(0, t + dur, release / 4)
  return t + dur + release * 2.2
}

export function drum(rig, e) {
  const { ctx, kit } = rig
  const list = kit[e.kind]
  if (!list) return
  rig.rr[e.kind] = ((rig.rr[e.kind] || 0) + 1) % list.length
  const s = ctx.createBufferSource()
  s.buffer = list[rig.rr[e.kind]]
  const g = ctx.createGain()
  g.gain.value = rig.levels[e.kind] * e.vel ** 1.25
  const p = ctx.createStereoPanner()
  p.pan.value = e.pan || 0
  s.connect(g).connect(p).connect(rig.out.dry)
  if (rig.out.rev && rig.sends[e.kind]) sendTo(ctx, p, rig.out.rev, rig.sends[e.kind])
  s.start(e.t)
}

export function sub(rig, e) {
  const { ctx } = rig
  const g = ctx.createGain()
  const end = shape(g.gain, e.t, { peak: 0.26 * e.vel, attack: e.attack, dur: e.dur, release: e.release })
  osc(ctx, 'sine', hz(e.note), e.t, end).connect(g)
  g.connect(rig.out.dry)
}

export function saw(rig, e) {
  const { ctx } = rig
  const f = hz(e.note)
  const lp = ctx.createBiquadFilter()
  lp.Q.value = 3.2
  lp.frequency.setValueAtTime(e.peak, e.t)
  lp.frequency.setTargetAtTime(e.base, e.t + 0.004, e.decay / 2.5)
  const g = ctx.createGain()
  const end = shape(g.gain, e.t, { peak: 0.14 * e.vel, attack: e.attack || 0.004, tau: 0.25, sustain: 0.75, dur: e.dur, release: e.release || 0.035 })
  const hp = filt(ctx, 'highpass', 75, 0.6)
  osc(ctx, 'sawtooth', f, e.t, end, -6, rig.R()).connect(hp)
  osc(ctx, 'sawtooth', f, e.t, end, 6, rig.R()).connect(hp)
  hp.connect(lp).connect(g).connect(rig.out.dry)
}

export function pad(rig, e) {
  const { ctx, R } = rig
  const g = ctx.createGain()
  const level = (e.layer === 'high' ? 0.05 : 0.075) * e.vel
  const end = shape(g.gain, e.t, { peak: level, attack: e.attack, dur: e.dur, release: e.release })
  // Slow filter: each chord opens from dark to bright over its attack and breathes after.
  const lp = ctx.createBiquadFilter()
  lp.Q.value = 0.5
  const open = e.layer === 'high' ? 9000 : 6000
  lp.frequency.value = open * 0.3
  lp.frequency.setValueAtTime(open * 0.3, e.t)
  lp.frequency.setTargetAtTime(open, e.t, Math.max(0.15, e.attack * 0.8))
  lp.frequency.setTargetAtTime(open * 0.7, e.t + Math.max(0.5, e.attack * 2), 1.2)
  const L = ctx.createStereoPanner()
  L.pan.value = -0.7
  const Rt = ctx.createStereoPanner()
  Rt.pan.value = 0.7
  for (const n of e.notes) {
    const f = hz(n)
    osc(ctx, 'sawtooth', f, e.t, end, -11 + R.bi(3), R()).connect(L)
    osc(ctx, 'sawtooth', f, e.t, end, 12 + R.bi(3), R()).connect(Rt)
    osc(ctx, 'sawtooth', f, e.t, end, R.bi(2), R()).connect(lp)
  }
  L.connect(lp)
  Rt.connect(lp)
  lp.connect(g)
  g.connect(rig.out.pad)
}

// Felt piano: a sine fundamental with a long decay, upper partials through a
// closing lowpass (brightness fades faster than level), and a soft felt thump.
export function keys(rig, e) {
  const { ctx } = rig
  const f = hz(e.note)
  const v = e.vel ** 1.5
  const tau = Math.min(2.4, Math.max(0.35, 1.1 * (440 / f) ** 0.4))
  const dur = Math.max(e.dur, 0.08)
  const rel = 0.28
  const out = ctx.createGain()
  const pan = ctx.createStereoPanner()
  pan.pan.value = Math.max(-0.4, Math.min(0.4, (e.note - 64) / 36))
  out.connect(pan)
  const g1 = ctx.createGain()
  const end = shape(g1.gain, e.t, { peak: 0.2 * v, attack: 0.005, tau, sustain: 0, dur, release: rel })
  const ph = rig.R()
  osc(ctx, 'sine', f, e.t, end, 0, ph).connect(g1)
  g1.connect(out)
  const g2 = ctx.createGain()
  shape(g2.gain, e.t, { peak: 0.2 * v, attack: 0.004, tau: tau * 0.4, sustain: 0, dur, release: rel })
  const lp = ctx.createBiquadFilter()
  lp.Q.value = 0.4
  lp.frequency.setValueAtTime(1400 + 3200 * e.vel, e.t)
  lp.frequency.setTargetAtTime(Math.max(500, f * 1.5), e.t + 0.01, 0.22)
  osc(ctx, rig.waves.piano, f, e.t, end, 3, ph).connect(lp)
  lp.connect(g2).connect(out)
  const s = ctx.createBufferSource()
  s.buffer = rig.nb
  const th = ctx.createGain()
  th.gain.setValueAtTime(0, e.t)
  th.gain.linearRampToValueAtTime(0.045 * v, e.t + 0.002)
  th.gain.setTargetAtTime(0, e.t + 0.002, 0.008)
  s.connect(filt(ctx, 'lowpass', 900)).connect(th).connect(out)
  s.start(e.t, rig.R() * 3)
  s.stop(e.t + 0.06)
  pan.connect(rig.out.keys)
  sendTo(ctx, pan, rig.out.rev, e.motif ? 0.42 : 0.3)
  if (e.motif) sendTo(ctx, pan, rig.out.del, 0.16)
}

// Glassy FM bell an octave above the motif.
export function bell(rig, e) {
  const { ctx } = rig
  const f = hz(e.note)
  const tau = Math.min(1.2, Math.max(0.3, 0.8 * (880 / f) ** 0.5))
  const g = ctx.createGain()
  const end = shape(g.gain, e.t, { peak: 0.24 * e.vel, attack: 0.002, tau, sustain: 0, dur: Math.max(e.dur, 0.3), release: 0.4 })
  const car = osc(ctx, 'sine', f, e.t, end)
  const mod = osc(ctx, 'sine', f * 3.5, e.t, end)
  const idx = ctx.createGain()
  idx.gain.setValueAtTime(f * 1.4, e.t)
  idx.gain.setTargetAtTime(f * 0.25, e.t, 0.12)
  mod.connect(idx).connect(car.frequency)
  const p = ctx.createStereoPanner()
  p.pan.value = 0.25
  car.connect(g).connect(filt(ctx, 'highpass', 500)).connect(p).connect(rig.out.keys)
  sendTo(ctx, p, rig.out.rev, 0.5)
  sendTo(ctx, p, rig.out.del, 0.3)
}

export function arp(rig, e) {
  const { ctx } = rig
  const f = hz(e.note)
  const lp = ctx.createBiquadFilter()
  lp.Q.value = 2.2
  lp.frequency.setValueAtTime(900 + 3800 * e.bright, e.t)
  lp.frequency.setTargetAtTime(420, e.t + 0.003, 0.055)
  const g = ctx.createGain()
  const end = shape(g.gain, e.t, { peak: 0.16 * e.vel, attack: 0.003, tau: 0.08, sustain: 0, dur: 0.2, release: 0.08 })
  osc(ctx, 'sawtooth', f, e.t, end, 0, rig.R()).connect(lp)
  osc(ctx, 'square', f, e.t, end, 7, rig.R()).connect(lp)
  const p = ctx.createStereoPanner()
  p.pan.value = e.pan
  lp.connect(g).connect(filt(ctx, 'highpass', 250)).connect(p).connect(rig.out.keys)
  sendTo(ctx, p, rig.out.del, 0.32)
  sendTo(ctx, p, rig.out.rev, 0.16)
}

// Soft lead for the motif on top: detuned saws, an octave-down triangle,
// delayed vibrato.
export function lead(rig, e) {
  const { ctx } = rig
  const f = hz(e.note)
  const dur = Math.max(e.dur * 0.92, 0.1)
  const g = ctx.createGain()
  const end = shape(g.gain, e.t, { peak: 0.32 * e.vel, attack: 0.018, tau: 0.4, sustain: 0.8, dur, release: 0.16 })
  const lp = ctx.createBiquadFilter()
  lp.Q.value = 0.7
  lp.frequency.setValueAtTime(4200, e.t)
  lp.frequency.setTargetAtTime(2300, e.t + 0.02, 0.15)
  const vib = osc(ctx, 'sine', 5.2, e.t, end)
  const depth = ctx.createGain()
  depth.gain.setValueAtTime(0, e.t)
  depth.gain.setTargetAtTime(7, e.t + 0.25, 0.15)
  vib.connect(depth)
  for (const [type, m, det, lvl] of [['sawtooth', 1, -6, 0.5], ['sawtooth', 1, 6, 0.5], ['triangle', 0.5, 0, 0.35]]) {
    const o = osc(ctx, type, f * m, e.t, end, det, rig.R())
    depth.connect(o.detune)
    const og = ctx.createGain()
    og.gain.value = lvl
    o.connect(og).connect(lp)
  }
  lp.connect(g).connect(filt(ctx, 'highpass', 300)).connect(rig.out.keys)
  sendTo(ctx, g, rig.out.del, 0.28)
  sendTo(ctx, g, rig.out.rev, 0.3)
}

export function pianoWave(ctx) {
  const real = new Float32Array(10)
  const imag = new Float32Array([0, 0, 0.5, 0.26, 0.17, 0.09, 0.055, 0.035, 0.02, 0.012])
  return ctx.createPeriodicWave(real, imag, { disableNormalization: true })
}
export { tanhCurve }
