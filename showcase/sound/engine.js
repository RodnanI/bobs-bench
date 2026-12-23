// Browser side: renders the plan into four stereo buses (drums, bass, music,
// sfx), each in its own OfflineAudioContext so Chrome renders them on
// parallel threads. Notes are created just in time (suspend/resume every
// half second), which keeps the live graph small and the render fast.
import { rng } from './rng.js'
import { noiseBuffer, impulse, renderKit, buffer } from './kit.js'
import * as V from './voices.js'
import { SFX, impact, riser, reverse, down } from './sfx.js'

const DRUM_LEVEL = { kick: 0.62, kickBig: 0.8, snare: 0.5, snap: 1.2, hat: 0.24, hatOpen: 0.19, tick: 1.5, tock: 1.3, shaker: 0.15, rim: 0.2, tomHi: 0.42, tomMid: 0.45, tomLow: 0.5, crash: 0.3 }

// Level of each sound-design type at gain 1, set by measurement against the music.
const SFX_TRIM = { click: 0.67, key: 0.56, tick: 0.56, pop: 0.63, thud: 0.46, whoosh: 0.5, swipe: 0.33, shimmer: 1.6, riser: 0.77, reverse: 0.67, impact: 0.42 }

export async function render(plan, post) {
  const started = performance.now()
  const { rate } = plan
  const nb = noiseBuffer(rate, 4, 'bench-noise')
  const irs = {
    hall: impulse(rate, 'bench-hall', { seconds: 4.6, rt60: 3.3, pre: 0.028, bright: 8000, dark: 1600, lowCut: 170 }),
    room: impulse(rate, 'bench-room', { seconds: 0.7, rt60: 0.42, pre: 0.004, bright: 11000, dark: 4000, lowCut: 260, erLevel: 1 }),
    plate: impulse(rate, 'bench-plate', { seconds: 2.4, rt60: 1.7, pre: 0.012, bright: 12000, dark: 3200, lowCut: 320 }),
  }
  const kit = await renderKit(rate, nb, irs)
  const revCrash = reversed(kit.crash[0])
  const shared = { plan, nb, irs, kit, revCrash }
  const t0 = performance.now()
  const names = ['drums', 'bass', 'music', 'sfx']
  const builders = { drums: buildDrums, bass: buildBass, music: buildMusic, sfx: buildSfx }
  const stats = {}
  const outs = await Promise.all(
    names.map(async name => {
      const ctx = new OfflineAudioContext(2, Math.round(plan.duration * rate), rate)
      const items = builders[name](ctx, shared)
      stats[name] = { events: items.length }
      jit(ctx, items)
      const s = performance.now()
      const buf = await ctx.startRendering()
      stats[name].ms = Math.round(performance.now() - s)
      return buf
    })
  )
  const t1 = performance.now()
  for (const [k, name] of names.entries()) await post(name, outs[k])
  return { prepMs: Math.round(t0 - started), renderMs: Math.round(t1 - t0), uploadMs: Math.round(performance.now() - t1), stats }
}

function reversed(b) {
  const r = buffer(b.sampleRate, b.numberOfChannels, b.duration)
  for (let c = 0; c < b.numberOfChannels; c++) r.getChannelData(c).set(b.getChannelData(c).slice().reverse())
  return r
}

// Play each item shortly before its time: items are { t, play } sorted by t.
function jit(ctx, items, step = 0.5, ahead = 1.0) {
  items.sort((a, b) => a.t - b.t)
  let k = 0
  const flush = until => {
    while (k < items.length && items[k].t < until) items[k++].play()
  }
  flush(ahead)
  const dur = ctx.length / ctx.sampleRate
  for (let s = step; s < dur - 0.05; s += step) {
    const at = s
    ctx.suspend(at).then(() => {
      flush(at + ahead)
      ctx.resume()
    })
  }
}

/* ---------- Bus plumbing ---------- */
function gain(ctx, v = 1) {
  const g = ctx.createGain()
  g.gain.value = v
  return g
}
function filt(ctx, type, f, q = 0.707, g = 0) {
  const b = ctx.createBiquadFilter()
  b.type = type
  b.frequency.value = f
  b.Q.value = q
  b.gain.value = g
  return b
}
function reverb(ctx, ir, out, ret = 1) {
  const c = ctx.createConvolver()
  c.normalize = false
  c.buffer = ir
  c.connect(gain(ctx, ret)).connect(out)
  return c
}
function pingPong(ctx, time, fb, out, wet = 1) {
  const input = gain(ctx)
  input.channelCount = 1
  input.channelCountMode = 'explicit'
  const tone = filt(ctx, 'lowpass', 4200)
  const hp = filt(ctx, 'highpass', 350)
  const dl = ctx.createDelay(2)
  const dr = ctx.createDelay(2)
  dl.delayTime.value = time
  dr.delayTime.value = time
  const merge = ctx.createChannelMerger(2)
  const back = gain(ctx, fb)
  input.connect(hp).connect(tone).connect(dl)
  dl.connect(merge, 0, 0)
  dl.connect(dr)
  dr.connect(merge, 0, 1)
  dr.connect(back).connect(tone)
  merge.connect(gain(ctx, wet)).connect(out)
  return input
}
function chorus(ctx, input, out, mix = 0.5) {
  input.connect(out)
  const split = ctx.createChannelSplitter(2)
  input.connect(split)
  const merge = ctx.createChannelMerger(2)
  for (const [ch, base, rate, depth] of [[0, 0.011, 0.31, 0.0022], [1, 0.0145, 0.37, -0.0022]]) {
    const d = ctx.createDelay(0.05)
    d.delayTime.value = base
    const lfo = ctx.createOscillator()
    lfo.frequency.value = rate
    lfo.connect(gain(ctx, depth)).connect(d.delayTime)
    lfo.start(0)
    split.connect(d, ch)
    d.connect(merge, 0, ch)
  }
  merge.connect(gain(ctx, mix)).connect(out)
}
// Pre-stop path: kick ducking, the song filter, then the tape stop that
// brakes everything into the stop bar.
function prePath(ctx, plan, input, out, { duck = null, lp = false } = {}) {
  let node = input
  if (duck) {
    const g = gain(ctx, 0)
    const src = ctx.createBufferSource()
    src.buffer = duck
    src.connect(g.gain)
    src.start(0)
    node = node.connect(g)
  }
  if (lp && plan.automation.lp.length) {
    const f = filt(ctx, 'lowpass', 20000, 0.6)
    for (const [t, hz, kind] of plan.automation.lp) {
      if (kind === 'exp') f.frequency.exponentialRampToValueAtTime(hz, t)
      else f.frequency.setValueAtTime(hz, t)
    }
    node = node.connect(f)
  }
  if (plan.tapeStop) {
    const { t0, t1 } = plan.tapeStop
    const D = t1 - t0
    const n = 512
    const dl = ctx.createDelay(Math.max(1, D))
    dl.delayTime.setValueCurveAtTime(Float32Array.from({ length: n }, (_, i) => ((i / (n - 1)) * D) ** 2 / (2 * D)), t0, D)
    const g = gain(ctx)
    g.gain.setValueCurveAtTime(Float32Array.from({ length: n }, (_, i) => (1 - i / (n - 1)) ** 0.7), t0, D)
    node = node.connect(dl).connect(g)
  }
  node.connect(out)
}
// Sidechain shape for every kick: a fast dip, a short hold, an S-curve back up.
function duckBuffer(plan, depth, { attack = 0.004, hold = 0.015, release = 0.17, pre = 0.002 } = {}) {
  const { rate } = plan
  const b = buffer(rate, 1, plan.duration)
  const d = b.getChannelData(0)
  d.fill(1)
  const a = Math.round(attack * rate)
  const h = Math.round(hold * rate)
  const r = Math.round(release * rate)
  for (const k of plan.kicks) {
    const amt = depth * Math.min(1, 0.45 + 0.6 * k.vel)
    const s0 = Math.round((k.t - pre) * rate)
    for (let i = 0; i < a + h + r; i++) {
      const idx = s0 + i
      if (idx < 0 || idx >= d.length) continue
      const v = i < a ? 1 - amt * (i / a) : i < a + h ? 1 - amt : 1 - (amt * (1 + Math.cos((Math.PI * (i - a - h)) / r))) / 2
      if (v < d[idx]) d[idx] = v
    }
  }
  return b
}

function split(ctx, plan, opts, out = ctx.destination) {
  const pre = gain(ctx)
  const post = gain(ctx)
  prePath(ctx, plan, pre, out, opts)
  post.connect(out)
  return { pre, post }
}

// Soft clipper for the drum bus: linear below `knee`, tanh into `ceiling`.
// Shaves 1-3 dB off kick transients so the master has headroom for the hits.
function softClip(ctx, ceiling = 0.5, knee = 0.3) {
  const n = 4096
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    const a = Math.abs(x)
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)))
  }
  const ws = ctx.createWaveShaper()
  ws.curve = curve
  ws.oversample = '4x'
  return ws
}

function buildDrums(ctx, S) {
  const { plan, kit } = S
  const clip = softClip(ctx)
  clip.connect(ctx.destination)
  const { pre, post } = split(ctx, plan, {}, clip)
  const rr = {}
  const rig = dry => ({ ctx, kit, rr, levels: DRUM_LEVEL, sends: {}, out: { dry } })
  const rp = rig(pre)
  const rq = rig(post)
  return plan.events.drums.map(e => ({ t: e.t, play: () => V.drum(e.post ? rq : rp, e) }))
}

function buildBass(ctx, S) {
  const { plan } = S
  const { pre, post } = split(ctx, plan, { duck: duckBuffer(plan, 0.82, { release: 0.15 }), lp: true })
  const rig = dry => ({ ctx, R: rng('bench-bass'), out: { dry } })
  const rp = rig(pre)
  const rq = rig(post)
  return [
    ...plan.events.sub.map(e => ({ t: e.t, play: () => V.sub(e.post ? rq : rp, e) })),
    ...plan.events.saw.map(e => ({ t: e.t, play: () => V.saw(e.post ? rq : rp, e) })),
  ]
}

function musicRig(ctx, S, out, R) {
  const { plan } = S
  const dry = gain(ctx)
  dry.connect(out)
  const rev = reverb(ctx, S.irs.hall, dry, 1)
  const del = pingPong(ctx, plan.beat * 0.75, 0.36, dry, 0.8)
  const keys = gain(ctx)
  keys.connect(filt(ctx, 'highpass', 90)).connect(dry)
  const pad = gain(ctx)
  const tone = pad.connect(filt(ctx, 'highpass', 190, 0.6)).connect(filt(ctx, 'peaking', 330, 1, -2.5)).connect(filt(ctx, 'lowpass', 6500, 0.5))
  chorus(ctx, tone, dry, 0.55)
  tone.connect(gain(ctx, 0.42)).connect(rev)
  return { ctx, R, nb: S.nb, revCrash: S.revCrash, waves: { piano: V.pianoWave(ctx) }, out: { dry, rev, del, keys, pad, plate: rev } }
}

function buildMusic(ctx, S) {
  const { plan } = S
  const { pre, post } = split(ctx, plan, { duck: duckBuffer(plan, 0.3, { release: 0.22, hold: 0.01 }), lp: true })
  const R = rng('bench-music')
  const rp = musicRig(ctx, S, pre, R)
  const rq = musicRig(ctx, S, post, R)
  const FX = { impact, riser, reverse, down }
  const items = []
  const add = (list, fn) => list.forEach(e => items.push({ t: e.t, play: () => fn(e.post ? rq : rp, e) }))
  add(plan.events.pad, V.pad)
  add(plan.events.keys, V.keys)
  add(plan.events.bell, V.bell)
  add(plan.events.arp, V.arp)
  add(plan.events.lead, V.lead)
  add(plan.events.fx, (rig, e) => FX[e.kind](rig, e, rng(`music-fx:${e.kind}:${e.t}`)))
  return items
}

function buildSfx(ctx, S) {
  const { plan } = S
  const dry = gain(ctx)
  dry.connect(ctx.destination)
  const plate = reverb(ctx, S.irs.plate, dry, 1)
  const rev = reverb(ctx, S.irs.hall, dry, 1)
  const del = pingPong(ctx, plan.beat * 0.375, 0.34, dry, 0.7)
  const rig = { ctx, nb: S.nb, R: rng('bench-sfx'), revCrash: S.revCrash, out: { dry, plate, rev, del } }
  return plan.sfx.map(e => ({ t: e.t, play: () => SFX[e.type](rig, { ...e, gain: e.gain * SFX_TRIM[e.type] }, rng(`sfx:${e.type}:${e.t}`)) }))
}
