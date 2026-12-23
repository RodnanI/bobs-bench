// Browser side: shared sample material. White noise, synthetic reverb impulse
// responses and the drum kit, each drum pre-rendered once (with round-robin
// variants) in its own small OfflineAudioContext so the song graph stays light.
import { rng } from './rng.js'

export function buffer(rate, channels, seconds) {
  return new AudioBuffer({ numberOfChannels: channels, length: Math.max(1, Math.ceil(seconds * rate)), sampleRate: rate })
}

export function noiseBuffer(rate, seconds, seed) {
  const R = rng(seed)
  const b = buffer(rate, 2, seconds)
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1
  }
  return b
}

// Diffuse tail with frequency-dependent decay (highs die first), a low cut so
// the reverb never adds mud, sparse early reflections and a soft onset.
export function impulse(rate, seed, { seconds, rt60, pre = 0.02, bright = 9000, dark = 1800, lowCut = 160, er = 8, erLevel = 0.5, width = 0.3 }) {
  const R = rng(seed)
  const b = buffer(rate, 2, seconds)
  const n = b.length
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    let lp = 0
    let hpIn = 0
    let hpOut = 0
    const hpA = Math.exp((-2 * Math.PI * lowCut) / rate)
    const start = Math.floor(pre * rate)
    for (let i = start; i < n; i++) {
      const t = (i - start) / rate
      const fc = dark + (bright - dark) * Math.exp(-t / (rt60 * 0.28))
      const a = Math.exp((-2 * Math.PI * fc) / rate)
      lp = (1 - a) * (R() * 2 - 1) + a * lp
      hpOut = hpA * (hpOut + lp - hpIn)
      hpIn = lp
      const env = 10 ** ((-3 * t) / rt60) * Math.min(1, t / 0.025)
      const fadeOut = Math.min(1, (n - i) / (rate * 0.05))
      d[i] = hpOut * env * fadeOut
    }
    for (let k = 0; k < er; k++) {
      const at = start + Math.floor(R.range(0.002, 0.055) * rate)
      d[at] += R.bi(1) * erLevel * (1 - k / er) * 0.3
    }
  }
  // Partly correlate the two sides (width < 100%) so the tail folds down to mono well.
  const [l, r] = [b.getChannelData(0), b.getChannelData(1)]
  for (let i = 0; i < n; i++) {
    const a = l[i]
    l[i] = a + width * r[i]
    r[i] = r[i] + width * a
  }
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c)
    let e = 0
    for (let i = 0; i < n; i++) e += d[i] * d[i]
    const g = 1 / Math.sqrt(e || 1)
    for (let i = 0; i < n; i++) d[i] *= g
  }
  return b
}

const tanhCurve = (drive, size = 2048) => {
  const c = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1
    c[i] = Math.tanh(drive * x) / Math.tanh(drive)
  }
  return c
}
export { tanhCurve }

/* ---------- Drum voices, rendered once ---------- */
function env(ctx, t, peak, tau, attack = 0.0005) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setTargetAtTime(0, t + attack, tau)
  return g
}
function noise(ctx, nb, t, dur, offset = 0) {
  const s = ctx.createBufferSource()
  s.buffer = nb
  s.loop = true
  s.start(t, offset)
  s.stop(t + dur)
  return s
}
function filt(ctx, type, f, q = 0.707, gain = 0) {
  const b = ctx.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  b.gain.value = gain
  return b
}
const chain = (...nodes) => {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1])
  return nodes[nodes.length - 1]
}
const DRUMS = {
  kick(ctx, out, nb, R, { f0 = 230, f1 = 64, f2 = 48, decay = 0.36, drive = 1.8, click = 0.2, len = 0.7 } = {}) {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(f0, 0)
    o.frequency.exponentialRampToValueAtTime(f1, 0.03)
    o.frequency.exponentialRampToValueAtTime(f2, 0.26)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, 0)
    g.gain.linearRampToValueAtTime(1, 0.0012)
    g.gain.setValueAtTime(1, 0.025)
    g.gain.setTargetAtTime(0, 0.025, decay / 5)
    const ws = ctx.createWaveShaper()
    ws.curve = tanhCurve(drive)
    ws.oversample = '4x'
    const lp = filt(ctx, 'lowpass', 9000)
    chain(o, g, ws, lp, out)
    o.start(0)
    o.stop(len)
    // Beater click: a short pitched tick plus band-limited noise.
    const b = ctx.createOscillator()
    b.frequency.setValueAtTime(1700, 0)
    b.frequency.exponentialRampToValueAtTime(380, 0.006)
    chain(b, env(ctx, 0, click * 0.6, 0.0025), out)
    b.start(0)
    b.stop(0.03)
    chain(noise(ctx, nb, 0, 0.012, R() * 3), filt(ctx, 'bandpass', 4200, 0.7), env(ctx, 0, click, 0.0016), out)
  },
  snare(ctx, out, nb, R, { room, tune = 1 } = {}) {
    const bus = ctx.createGain()
    const body = ctx.createOscillator()
    body.type = 'triangle'
    body.frequency.setValueAtTime(205 * tune, 0)
    body.frequency.exponentialRampToValueAtTime(178 * tune, 0.03)
    chain(body, env(ctx, 0, 0.55, 0.028, 0.001), bus)
    body.start(0)
    body.stop(0.3)
    const m2 = ctx.createOscillator()
    m2.frequency.value = 335 * tune
    chain(m2, env(ctx, 0, 0.22, 0.016, 0.001), bus)
    m2.start(0)
    m2.stop(0.2)
    chain(noise(ctx, nb, 0, 0.45, R() * 3), filt(ctx, 'highpass', 1300), filt(ctx, 'peaking', 3600, 1, -3), filt(ctx, 'lowpass', 9500), env(ctx, 0, 0.5, 0.06), bus)
    // Clap layer: three quick bursts and a short tail, slightly different per side.
    for (const [ch, off] of [[0, 0], [1, 0.0011]]) {
      const pan = ctx.createStereoPanner()
      pan.pan.value = ch ? 0.45 : -0.45
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, 0)
      for (const [d, v] of [[0, 0.8], [0.0085, 0.65], [0.0175, 0.85]]) {
        g.gain.setValueAtTime(v * 0.42, d + off)
        g.gain.setTargetAtTime(0.02, d + off + 0.0005, 0.0032)
      }
      g.gain.setValueAtTime(0.3, 0.027 + off)
      g.gain.setTargetAtTime(0, 0.027 + off, 0.05)
      chain(noise(ctx, nb, 0, 0.42, R() * 3), filt(ctx, 'bandpass', 1450, 1.1), g, pan, bus)
    }
    bus.connect(out)
    const send = ctx.createGain()
    send.gain.value = 0.22
    const cv = ctx.createConvolver()
    cv.normalize = false
    cv.buffer = room
    chain(bus, send, cv, out)
  },
  snap(ctx, out, nb, R, { plate } = {}) {
    const bus = ctx.createGain()
    chain(noise(ctx, nb, 0, 0.06, R() * 3), filt(ctx, 'bandpass', 2300, 1.6), env(ctx, 0, 1.1, 0.007), bus)
    const o = ctx.createOscillator()
    o.frequency.value = 1150
    chain(o, env(ctx, 0, 0.3, 0.006), bus)
    o.start(0)
    o.stop(0.05)
    const hp = filt(ctx, 'highpass', 500)
    chain(bus, hp, out)
    const send = ctx.createGain()
    send.gain.value = 0.32
    const cv = ctx.createConvolver()
    cv.normalize = false
    cv.buffer = plate
    chain(hp, send, cv, out)
  },
  hat(ctx, out, nb, R, { tau = 0.012, len = 0.12, metal = 1 } = {}) {
    const mix = ctx.createGain()
    mix.gain.value = 0.16
    for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) {
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.value = f * metal * (1 + R.bi(0.004))
      o.connect(mix)
      o.start(0)
      o.stop(len)
    }
    const bus = ctx.createGain()
    chain(mix, filt(ctx, 'bandpass', 10000, 0.9), bus)
    const nz = ctx.createGain()
    nz.gain.value = 0.55
    chain(noise(ctx, nb, 0, len, R() * 3), filt(ctx, 'highpass', 8500), nz, bus)
    const g = env(ctx, 0, 1, tau, 0.0003)
    g.gain.setValueAtTime(0, len - 0.004)
    chain(bus, filt(ctx, 'highpass', 6500), filt(ctx, 'peaking', 4000, 1, -4), g, out)
  },
  tick(ctx, out, nb, R, { f = 4200, q = 9 } = {}) {
    const n = noise(ctx, nb, 0, 0.0007, R() * 3)
    const bus = ctx.createGain()
    chain(n, filt(ctx, 'bandpass', f, q), bus)
    const low = ctx.createGain()
    low.gain.value = 0.35
    chain(n, filt(ctx, 'bandpass', f * 0.38, 4), low, bus)
    const g = ctx.createGain()
    g.gain.value = 6
    chain(bus, filt(ctx, 'highpass', 700), g, out)
  },
  shaker(ctx, out, nb, R) {
    chain(noise(ctx, nb, 0, 0.11, R() * 3), filt(ctx, 'bandpass', 6800 * (1 + R.bi(0.06)), 0.6), filt(ctx, 'highpass', 3800), env(ctx, 0, 0.9, 0.02, 0.006), out)
  },
  rim(ctx, out, nb, R) {
    const bus = ctx.createGain()
    for (const [type, f, v, tau] of [['sine', 1720, 0.4, 0.012], ['triangle', 830, 0.55, 0.018]]) {
      const o = ctx.createOscillator()
      o.type = type
      o.frequency.value = f
      chain(o, env(ctx, 0, v, tau, 0.0004), bus)
      o.start(0)
      o.stop(0.14)
    }
    chain(noise(ctx, nb, 0, 0.01, R() * 3), filt(ctx, 'bandpass', 3000, 1), env(ctx, 0, 0.5, 0.002), bus)
    chain(bus, filt(ctx, 'highpass', 300), out)
  },
  tom(ctx, out, nb, R, { f = 120 } = {}) {
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(f * 1.35, 0)
    o.frequency.exponentialRampToValueAtTime(f, 0.03)
    o.frequency.exponentialRampToValueAtTime(f * 0.82, 0.4)
    chain(o, env(ctx, 0, 0.9, 0.13, 0.001), out)
    o.start(0)
    o.stop(0.6)
    chain(noise(ctx, nb, 0, 0.05, R() * 3), filt(ctx, 'lowpass', 1600), env(ctx, 0, 0.25, 0.012), out)
  },
  crash(ctx, out, nb, R, { len = 3.6 } = {}) {
    const bus = ctx.createGain()
    const metal = ctx.createGain()
    metal.gain.value = 0.08
    for (const f of [312, 451, 587, 733, 919, 1103, 1381]) {
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.value = f * 2.31
      o.connect(metal)
      o.start(0)
      o.stop(len)
    }
    chain(metal, filt(ctx, 'bandpass', 6500, 0.6), bus)
    chain(noise(ctx, nb, 0, len, R() * 3), filt(ctx, 'highpass', 3200), filt(ctx, 'peaking', 8000, 0.8, 3), bus)
    const lp = ctx.createBiquadFilter()
    lp.frequency.setValueAtTime(15000, 0)
    lp.frequency.exponentialRampToValueAtTime(5500, 2.2)
    const g = env(ctx, 0, 0.7, 0.62, 0.001)
    g.gain.setValueAtTime(0.7 * Math.exp(-(len - 0.251) / 0.62), len - 0.25)
    g.gain.linearRampToValueAtTime(0, len - 0.01)
    chain(bus, lp, g, out)
  },
}

// Each kind renders a few variants (round robin) so repeated hits differ.
export async function renderKit(rate, nb, irs) {
  const R = rng('bench-kit')
  const jobs = {
    kick: [[0.7, 1, {}], [0.7, 1, { f1: 66, decay: 0.33 }]],
    kickBig: [[1.4, 1, { f0: 260, f2: 44, decay: 0.95, drive: 2.4, click: 0.26, len: 1.4 }]],
    snare: [[0.6, 2, { room: irs.room }], [0.6, 2, { room: irs.room, tune: 1.03 }], [0.6, 2, { room: irs.room, tune: 0.98 }]],
    snap: [[1.4, 2, { plate: irs.plate }]],
    hat: [0, 1, 2, 3].map(k => [0.12, 2, { tau: 0.011 + k * 0.0012, metal: 1 + k * 0.01 }]),
    hatOpen: [[0.6, 2, { tau: 0.085, len: 0.6 }], [0.6, 2, { tau: 0.09, len: 0.6, metal: 1.01 }]],
    tick: [[0.05, 1, { f: 4200, q: 9 }], [0.05, 1, { f: 4300, q: 9 }]],
    tock: [[0.05, 1, { f: 3300, q: 7 }], [0.05, 1, { f: 3380, q: 7 }]],
    shaker: [[0.12, 2, {}], [0.12, 2, {}], [0.12, 2, {}]],
    rim: [[0.15, 1, {}], [0.15, 1, {}]],
    tomHi: [[0.6, 1, { f: 165 }]],
    tomMid: [[0.6, 1, { f: 124 }]],
    tomLow: [[0.6, 1, { f: 94 }]],
    crash: [[3.6, 2, {}]],
  }
  const voice = { kickBig: 'kick', hatOpen: 'hat', tock: 'tick', tomHi: 'tom', tomMid: 'tom', tomLow: 'tom' }
  const kit = {}
  await Promise.all(
    Object.entries(jobs).map(async ([kind, list]) => {
      kit[kind] = await Promise.all(
        list.map(([seconds, channels, opts]) => {
          const ctx = new OfflineAudioContext(channels, Math.ceil(seconds * rate), rate)
          DRUMS[voice[kind] || kind](ctx, ctx.destination, nb, rng(R() * 4294967296), opts)
          return ctx.startRendering()
        })
      )
    })
  )
  return kit
}
