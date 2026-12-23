// The composition: turns a score (bpm, song sections, sfx) into a plan of
// timed note and effect events per bus. Pure data, runs in Node and in the
// browser. Key: C major / A minor. Loop: Am9 - Fmaj9 - C(add9) - G6 (vi-IV-I-V),
// motif E5 D5 E5 G5 A5 (the "bench" motif) in the intro, hero, breakdown and peak.
import { rng } from './rng.js'

export const SFX_TYPES = ['click', 'key', 'whoosh', 'swipe', 'impact', 'riser', 'reverse', 'shimmer', 'tick', 'pop', 'thud']
// UI sounds the music ducks under; the hits are part of the music's own drama.
export const DUCKING_TYPES = new Set(['click', 'key', 'whoosh', 'swipe', 'shimmer', 'tick', 'pop', 'thud'])

const CHORDS = {
  Am: { root: 33, pad: [64, 67, 71, 72], keys: [57, 64, 67, 72], arp: [69, 72, 76, 79], high: [83, 84] },
  F: { root: 29, pad: [64, 67, 69, 72], keys: [57, 60, 64, 67], arp: [69, 72, 76, 77], high: [81, 84] },
  C: { root: 36, pad: [64, 67, 72, 74], keys: [55, 64, 67, 74], arp: [67, 72, 76, 79], high: [84, 86] },
  G: { root: 31, pad: [62, 67, 69, 71], keys: [55, 62, 67, 71], arp: [67, 71, 74, 79], high: [83, 86] },
}
const LOOP = ['Am', 'F', 'C', 'G']
// Motif on a 16th grid: [step, length, note]. Bar 2 of each phrase continues it.
const MOTIF = [[0, 3, 76], [3, 3, 74], [6, 4, 76], [10, 4, 79], [14, 10, 81]]
const ANSWER = [[0, 3, 76], [3, 3, 74], [6, 4, 76], [10, 4, 79], [14, 10, 74]]
const FINAL = [[0, 3, 76], [3, 3, 74], [6, 4, 76], [10, 6, 79], [16, 24, 84]]

function roleOf(name, seen) {
  const s = String(name || '').toLowerCase()
  if (/stop|silence|pause/.test(s)) return 'stop'
  if (/outro|end|final/.test(s)) return 'outro'
  if (/intro|open/.test(s)) return 'intro'
  if (/build|rise/.test(s)) return seen.has('drop') || seen.has('groove') ? 'build2' : 'build'
  if (/drop|hit/.test(s)) return 'drop'
  if (/hero/.test(s)) return 'hero'
  if (/break|calm/.test(s)) return 'breakdown'
  if (/peak|climax|chorus/.test(s)) return 'peak'
  if (/groove2|verse2|2$/.test(s)) return 'groove2'
  return 'groove'
}

export function parseScore(score) {
  const bpm = Number(score.bpm) > 40 ? Number(score.bpm) : 120
  const barLen = 240 / bpm
  const song = (Array.isArray(score.song) && score.song.length ? score.song : [{ bar: 1, section: 'groove' }])
    .map(s => ({ bar: Math.max(1, Math.round(Number(s.bar) || 1)), section: String(s.section || 'groove') }))
    .sort((a, b) => a.bar - b.bar)
  const lastBar = song[song.length - 1].bar
  const duration = Number(score.duration) > 0 ? Number(score.duration) : (lastBar + 3) * barLen
  const sfx = (Array.isArray(score.sfx) ? score.sfx : [])
    .filter(e => SFX_TYPES.includes(e.type) && Number.isFinite(Number(e.t)) && e.t >= 0 && e.t < duration)
    .map((e, i) => ({
      t: Number(e.t),
      type: e.type,
      gain: Math.min(2, Math.max(0, e.gain == null ? 1 : Number(e.gain))),
      pan: Math.min(1, Math.max(-1, Number(e.pan) || 0)),
      dur: e.dur == null ? null : Math.max(0.05, Number(e.dur)),
      dir: Number(e.dir) < 0 ? -1 : 1,
      id: i,
    }))
    .sort((a, b) => a.t - b.t || a.id - b.id)
  return { bpm, barLen, duration, song, sfx }
}

export function arrange(score, { rate = 48000 } = {}) {
  const { bpm, barLen, duration, song, sfx } = parseScore(score)
  const beat = barLen / 4
  const sx = beat / 4
  const T = n => (n - 1) * barLen // bar n (1-based) start time
  const totalBars = Math.ceil(duration / barLen - 1e-6)

  // Sections with roles and time spans.
  const seen = new Set()
  const sections = song.map((s, k) => {
    const role = roleOf(s.section, seen)
    seen.add(role === 'build2' ? 'build' : role)
    const end = k + 1 < song.length ? song[k + 1].bar : totalBars + 1
    return { name: s.section, role, bar: s.bar, bars: Math.max(1, end - s.bar), t0: T(s.bar), t1: Math.min(duration, T(end)) }
  })
  if (sections[0].bar > 1) sections.unshift({ name: 'pre', role: 'intro', bar: 1, bars: sections[0].bar - 1, t0: 0, t1: sections[0].t0 })
  const stop = sections.find(s => s.role === 'stop')
  const stopAt = stop ? stop.t0 : null

  // Bars with role, chord and position.
  const bars = []
  let family = null
  let familyStart = 0
  for (const [k, sec] of sections.entries()) {
    const fam = sec.role === 'groove' || sec.role === 'groove2' ? 'groove' : sec.role
    if (fam !== family) { family = fam; familyStart = sec.bar }
    for (let i = 0; i < sec.bars; i++) {
      const n = sec.bar + i
      if (T(n) >= duration) break
      bars.push({ n, t: T(n), role: sec.role, i, len: sec.bars, sec: k, chord: chordFor(sec, i, n - familyStart), next: sections[k + 1]?.role || null, prev: sections[k - 1]?.role || null })
    }
  }

  const plan = { rate, bpm, beat, barLen, sx, duration, sections, bars, stopAt, sfx, chords: CHORDS }
  const ev = { drums: [], sub: [], saw: [], pad: [], keys: [], bell: [], arp: [], lead: [], fx: [] }
  plan.events = ev
  plan.automation = { lp: [] }
  compose(plan, ev)
  // Every event belongs to the song before the stop ("pre", may be tape-stopped)
  // or to the ending ("post").
  for (const list of Object.values(ev)) for (const e of list) e.post = stopAt != null && e.t >= stopAt - 1e-6
  for (const list of Object.values(ev)) list.sort((a, b) => a.t - b.t)
  plan.kicks = ev.drums.filter(e => e.kind.startsWith('kick') && !e.post).map(e => ({ t: e.t, vel: e.vel, big: e.kind === 'kickBig' }))
  plan.tapeStop = stop ? { t0: stopAt - Math.min(0.75, beat * 1.5), t1: stopAt } : null
  return plan
}

function chordFor(sec, i, famIndex) {
  switch (sec.role) {
    case 'intro': return i < Math.ceil(sec.bars / 2) ? 'Am' : 'F'
    case 'build': return 'G'
    case 'drop': return 'C'
    case 'hero': return (sec.bars - 1 - i) % 2 === 0 ? 'G' : 'F'
    case 'build2': return i < sec.bars - 1 || sec.bars === 1 ? (sec.bars === 1 ? 'G' : 'F') : 'G'
    case 'outro': return 'C'
    case 'stop': return 'G'
    default: return LOOP[famIndex % 4]
  }
}
function compose(plan, ev) {
  const { sx, beat, barLen, bars, sfx } = plan
  const R = rng('bench-drums-v2')
  const swing = s => (s % 2 ? sx * 0.12 : 0)
  const at = (b, s, jitter = 0) => b.t + s * sx + swing(s) + R.bi(jitter)
  const hum = (v, amt = 0.1) => Math.max(0.02, v * (1 + R.bi(amt)))
  const hit = (kind, t, vel, pan = 0) => ev.drums.push({ t: Math.max(0, t), kind, vel, pan })
  const near = (type, t, tol = 0.08) => sfx.some(e => e.type === type && Math.abs(e.t - t) < tol)
  const endsNear = (type, t, tol = 0.1) => sfx.some(e => e.type === type && Math.abs(e.t + (e.dur || 0) - t) < tol)
  const overlaps = (type, t0, t1) => sfx.some(e => e.type === type && e.t < t1 && e.t + (e.dur || 0) > t0)
  const fx = (kind, t, o = {}) => ev.fx.push({ kind, t, ...o })
  const lp = plan.automation.lp

  for (const b of bars) {
    const C = plan.chords[b.chord]
    const prog = b.len > 1 ? b.i / (b.len - 1) : 1
    const first = b.i === 0
    const last = b.i === b.len - 1
    const phrase = b.i % 4
    const S = s => at(b, s, 0.0015)
    const H = s => at(b, s, 0.003)

    /* ---------- Drums ---------- */
    switch (b.role) {
      case 'intro': {
        // A stopwatch: tick on the beat, tock on the off-beat, ghost 16ths as tension grows.
        const lift = 0.55 + 0.45 * prog
        for (let s = 0; s < 16; s += 2) hit(s % 4 ? 'tock' : 'tick', at(b, s, 0.0008), hum((s % 4 ? 0.42 : 0.6) * lift, 0.05), s % 4 ? 0.12 : -0.08)
        if (b.i >= b.len - 2) for (let s = 1; s < 16; s += 2) if (b.i === b.len - 1 || s > 8) hit('tock', H(s), hum(0.16 * lift), 0.2)
        break
      }
      case 'build': {
        for (let s = 0; s < 16; s++) hit(s % 4 ? 'tock' : 'tick', at(b, s, 0.0008), hum(0.35 + 0.2 * (s / 16), 0.05), 0.1)
        if (first) hit('kick', S(0), 0.7)
        snareRoll(b, hit, hum, sx)
        break
      }
      case 'drop':
        if (first) { hit('kickBig', b.t, near('impact', b.t) ? 0.42 : 1); hit('crash', b.t, 0.9) }
        if (last) for (const [s, v] of [[13, 0.3], [14, 0.42], [15, 0.55]]) hit('snare', S(s), v)
        break
      case 'hero': {
        const sw = 0.6 + 0.4 * prog
        hit('kick', S(0), first ? 0.95 : 0.85)
        if (!first) hit('kick', S(10), 0.55)
        hit('snare', S(8), 0.8 * sw)
        for (let s = 0; s < 16; s += 2) hit('hat', H(s), hum((s % 4 ? 0.42 : 0.3) * sw))
        for (let s = 1; s < 16; s += 2) hit('shaker', H(s), hum(0.14 * sw), 0.35)
        if (last) {
          for (const [s, v] of [[12, 0.35], [13, 0.45], [14, 0.6], [15, 0.75]]) hit('snare', S(s), v)
          hit('hatOpen', H(14), 0.4)
        }
        break
      }
      case 'groove':
      case 'groove2':
      case 'peak': {
        const peak = b.role === 'peak'
        const g2 = b.role !== 'groove'
        if (first) hit('crash', b.t, b.prev === 'build' || b.prev === 'build2' ? 0.85 : 0.6)
        // Kick: broken pop beat in the groove, four on the floor at the peak.
        const kicks = peak ? [[0, 1], [4, 0.92], [8, 0.96], [12, 0.92]] : [[0, 1], [6, 0.72], [8, 0.92]]
        if (!peak && phrase === 3) kicks.push([14, 0.62])
        if (g2 && !peak && phrase % 2 === 1) kicks.push([11, 0.5])
        // Under a picture impact on the downbeat the kick steps back.
        for (const [s, v] of kicks) hit('kick', S(s), hum(s === 0 && first && near('impact', b.t) ? v * 0.5 : v, 0.03))
        const fill = last && !(peak && b.next === 'stop')
        hit('snare', S(4), hum(peak ? 1 : 0.86, 0.04))
        if (!fill) hit('snare', S(12), hum(peak ? 1 : 0.92, 0.04))
        if (!peak && (phrase === 1 || phrase === 3)) hit('snare', H(15), hum(0.16))
        // Hats: 16ths with accents on the off-beat 8ths; open hats lift groove2 and the peak.
        for (let s = 0; s < 16; s++) {
          if (fill && s >= 12) break
          const open = (g2 && s % 4 === 2) || (!g2 && s === 14 && phrase % 2 === 1)
          if (open) hit('hatOpen', H(s), hum(peak ? 0.4 : 0.32), 0.15)
          else hit('hat', H(s), hum((s % 4 === 2 ? 0.55 : s % 2 ? 0.2 : 0.36) * (peak ? 1.15 : 1)), 0.1)
        }
        if (b.role !== 'groove' || b.i >= 4) for (let s = 0; s < 16; s++) hit('shaker', H(s), hum(s % 2 ? 0.13 : 0.2), 0.4)
        if (phrase === 1 || phrase === 3 || peak) hit('rim', H(peak ? 7 : 11), hum(0.32), -0.35)
        if (peak) hit('rim', H(15), hum(0.22), -0.35)
        if (fill) fillBar(b, b.n, hit, S, sx)
        break
      }
      case 'breakdown': {
        hit('snap', at(b, 8, 0.001), hum(0.5, 0.05), 0.08)
        if (b.i >= 1) for (let s = 2; s < 16; s += 4) hit('shaker', H(s), hum(0.12), 0.4)
        if (last) for (let s = 12; s < 16; s++) hit('shaker', H(s), 0.1 + (s - 12) * 0.03, 0.4)
        break
      }
      case 'build2': {
        for (let s = 0; s < 16; s += 4) hit('kick', S(s), 0.72 + 0.22 * prog)
        for (let s = 0; s < 16; s++) hit('hat', H(s), hum(0.16 + 0.24 * prog * (s % 2 ? 0.7 : 1)), 0.1)
        snareRoll(b, hit, hum, sx)
        break
      }
      case 'outro':
        if (first) { hit('kickBig', b.t, near('impact', b.t) ? 0.42 : 1); hit('crash', b.t, 0.8) }
        break
    }
    /* ---------- Bass ---------- */
    const root = C.root
    const sub = (t, dur, vel, o = {}) => ev.sub.push({ t, dur, note: root, vel, attack: 0.012, release: 0.06, ...o })
    const saw = (t, dur, vel, o = {}) => ev.saw.push({ t, dur, note: root + 12, vel, peak: 900, base: 220, decay: 0.12, ...o })
    switch (b.role) {
      case 'intro':
        if (b.i >= Math.floor(b.len / 2)) sub(b.t, barLen, 0.32 + 0.12 * prog, { attack: 0.6, release: 0.3 })
        break
      case 'build':
        sub(b.t, barLen - sx, 0.55, { attack: 0.05, release: 0.03 })
        for (let s = 0; s < 14; s += 2) saw(b.t + s * sx, sx * 1.4, 0.35 + 0.3 * (s / 16), { peak: 500 + 1400 * ((b.i + s / 16) / b.len), base: 260 })
        break
      case 'drop':
        if (first) {
          const soft = near('impact', b.t) ? 0.06 : 0.004
          sub(b.t, barLen * b.len - 0.1, 0.95, { attack: soft, release: 0.35 })
          saw(b.t, barLen * 0.9, 0.55, { peak: 1600, base: 200, decay: 0.6, attack: soft })
        }
        break
      case 'hero':
        sub(b.t, barLen - 0.02, 0.8, { attack: 0.02, release: 0.05 })
        saw(b.t, barLen * 0.5, 0.45, { peak: 700 + 300 * prog, base: 260, decay: 0.5 })
        saw(b.t + beat * 2.5, beat * 1.4, 0.4, { peak: 800 + 400 * prog, base: 260, decay: 0.3 })
        break
      case 'groove':
      case 'groove2':
      case 'peak': {
        const bright = b.role === 'groove' ? 900 : b.role === 'groove2' ? 1250 : 1550
        sub(b.t, barLen - 0.01, 0.9)
        for (let s = 0; s < 16; s += 2) {
          const pop = s === 14 && phrase === 3
          saw(b.t + s * sx, sx * 1.55, s % 4 ? 0.78 : 0.52, { note: root + (pop ? 24 : 12), peak: bright * (s % 4 ? 1 : 0.8), base: 230 })
        }
        if (b.role !== 'groove' && phrase % 2 === 1) saw(b.t + 15 * sx, sx * 0.8, 0.45, { note: root + 24, peak: bright, base: 260 })
        break
      }
      case 'breakdown':
        sub(b.t, barLen - 0.02, 0.6, { attack: 0.25, release: 0.08 })
        break
      case 'build2': {
        sub(b.t, barLen - (last ? sx * 2 : 0.01), 0.75, { release: 0.03 })
        const div = last ? 1 : 2
        for (let s = 0; s < (last ? 14 : 16); s += div) {
          const p = (b.i + s / 16) / b.len
          saw(b.t + s * sx, sx * div * 0.8, 0.4 + 0.35 * p, { peak: 450 + 2200 * p * p, base: 240 })
        }
        break
      }
      case 'outro':
        if (first) {
          sub(b.t, 2.6, 1, { attack: near('impact', b.t) ? 0.06 : 0.004, release: 2.4 })
          saw(b.t, 2.0, 0.5, { peak: 1300, base: 160, decay: 1.2, release: 1.5 })
        }
        break
    }

    /* ---------- Pad, keys, bell, arp, lead ---------- */
    const pad = (t, dur, vel, o = {}) => ev.pad.push({ t, dur, notes: C.pad, vel, attack: 0.08, release: 0.9, ...o })
    const high = (t, dur, vel, o = {}) => ev.pad.push({ t, dur, notes: C.high, vel, attack: 0.4, release: 1.4, layer: 'high', ...o })
    const keys = (t, dur, notes, vel) => notes.forEach((n, k) => ev.keys.push({ t: t + k * 0.006, dur, note: n, vel: vel * (k === notes.length - 1 ? 1 : 0.8) }))
    const playMotif = (list, t0, speed, vel, { bell = 0, lead = 0, keysVel = 1 } = {}) => {
      for (const [s, l, n] of list) {
        const t = t0 + s * sx * speed
        const d = l * sx * speed
        if (keysVel) ev.keys.push({ t, dur: d, note: n, vel: vel * keysVel, motif: true })
        if (bell) ev.bell.push({ t, dur: d, note: n + 12, vel: vel * bell })
        if (lead) ev.lead.push({ t, dur: d, note: n, vel: vel * lead })
      }
    }
    switch (b.role) {
      case 'intro':
        if (first || b.i === Math.ceil(b.len / 2)) pad(b.t, barLen * Math.ceil(b.len / 2) - 0.05, 0.38 + 0.15 * prog, { attack: first ? 2.2 : 0.8, release: 1.2 })
        if (first) {
          playMotif(MOTIF, b.t + beat, 2, 0.7, { bell: 0.6 })
          keys(b.t, barLen * 2, [45, 52], 0.3)
        }
        if (b.i === Math.ceil(b.len / 2)) keys(b.t, barLen * 2, [41, 48], 0.3)
        if (last && b.len >= 3) for (const [s, n, v] of [[4, 79, 0.42], [10, 76, 0.38], [12, 74, 0.32]]) ev.keys.push({ t: b.t + s * sx, dur: sx * 4, note: n, vel: v, motif: true })
        if (b.i === 0) lp.push([b.t, 420, 'set'])
        if (last) lp.push([b.t + barLen, 1500, 'exp'])
        break
      case 'build':
        if (first) pad(b.t, barLen * b.len - 0.02, 0.7, { attack: 0.3, release: 0.05 })
        if (last) lp.push([b.t + barLen - 0.02, 7000, 'exp'])
        break
      case 'drop':
        if (first) {
          lp.push([b.t, 20000, 'set'])
          pad(b.t, barLen * b.len - 0.2, 0.8, { attack: 0.025, release: 1.6 })
          high(b.t, barLen * b.len - 0.2, 0.55, { attack: 0.04, release: 1.8 })
          keys(b.t, barLen * b.len, [48, 55, 64, 67, 74], 0.55)
          ev.bell.push({ t: b.t, dur: 1.5, note: 88, vel: 0.5 })
        }
        break
      case 'hero':
        pad(b.t, barLen - 0.03, 0.62, { attack: first ? 0.9 : 0.2, release: 0.6 })
        if (first) playMotif(MOTIF, b.t, 1, 0.68, { bell: 0.75 })
        break
      case 'groove':
      case 'groove2':
      case 'peak': {
        const peak = b.role === 'peak'
        pad(b.t, barLen - 0.03, peak ? 0.72 : 0.62)
        if (b.role !== 'groove') high(b.t, barLen - 0.03, peak ? 0.5 : 0.32)
        keys(b.t, barLen * 0.7, C.keys, peak ? 0.8 : 0.72)
        keys(b.t + 10 * sx, barLen * 0.3, C.keys.slice(1), peak ? 0.6 : 0.55)
        if (b.role !== 'groove') arpBar(ev, b, C, sx, peak ? 1 : 0.95, peak ? 1 : 0.75, R)
        if (b.role === 'groove2' && phrase === 0 && b.i + 1 < b.len) playMotif(MOTIF.slice(0, 4), b.t, 1, 0.42, { keysVel: 0, bell: 0.8, lead: 0.7 })
        if (peak && b.i % 2 === 0 && b.i + 1 < b.len) playMotif(b.i % 4 === 0 ? MOTIF : ANSWER, b.t, 1, 0.75, { bell: 0.6, lead: 1, keysVel: 0.6 })
        break
      }
      case 'breakdown':
        pad(b.t, barLen - 0.03, 0.48, { attack: first ? 0.4 : 0.5, release: 1 })
        keys(b.t, barLen, [C.root + 24], 0.35)
        if (b.i % 2 === 0 && b.i + 1 < b.len) playMotif(b.i % 4 === 0 ? MOTIF : ANSWER, b.t, 1, 0.6, { bell: 0.4 })
        if (first) lp.push([b.t, 20000, 'set'], [b.t + 0.6, 3200, 'exp'])
        break
      case 'build2':
        pad(b.t, barLen - 0.02, 0.65 + 0.25 * prog, { attack: 0.15, release: last ? 0.05 : 0.4 })
        arpBar(ev, b, C, sx, 0.6 + 0.4 * prog, 0.35 + 0.6 * prog, R, last)
        if (first) lp.push([b.t, 650, 'set'])
        if (last) lp.push([b.t + barLen - 0.03, 18000, 'exp'], [b.t + barLen, 20000, 'set'])
        break
      case 'outro':
        if (first) {
          // Hold the final chord so its natural decay ends with the film.
          const hold = Math.max(3.2, plan.duration - b.t - 5)
          pad(b.t, hold, 0.62, { attack: 0.025, release: 4.2 })
          high(b.t, hold - 0.6, 0.55, { attack: 0.04, release: 4.4 })
          keys(b.t, 5, [48, 55, 64, 67, 74], 0.55)
          playMotif(FINAL, b.t + beat * 2, 1.25, 0.7, { bell: 0.45 })
        }
        break
    }
  }
  /* ---------- Transitions: risers, reverses, impacts, downlifters ----------
     The picture's own sfx win: when the score already has a riser over a build,
     a reverse ending on a downbeat or an impact on it, the music leaves that
     sound out instead of doubling it. */
  for (const [k, sec] of plan.sections.entries()) {
    const nextSec = plan.sections[k + 1]
    if (sec.role === 'build' || sec.role === 'build2') {
      if (!overlaps('riser', sec.t0 + 0.1, sec.t1 - 0.1)) fx('riser', sec.t0, { dur: sec.t1 - sec.t0 - 0.02, vel: sec.role === 'build2' ? 0.8 : 0.65 })
      if (!endsNear('reverse', sec.t1)) fx('reverse', sec.t1 - 1, { dur: 1, vel: 0.5 })
    }
    if (sec.role === 'drop' || sec.role === 'peak' || sec.role === 'outro') if (!near('impact', sec.t0)) fx('impact', sec.t0, { vel: sec.role === 'peak' ? 0.75 : 1 })
    if (sec.role === 'hero' && nextSec && !endsNear('reverse', sec.t1)) fx('reverse', sec.t1 - 1, { dur: 1, vel: 0.4 })
    if (sec.role === 'breakdown') fx('down', sec.t0 + 0.05, { dur: 2.2, vel: 0.5 })
    if (sec.role === 'stop' && nextSec && !endsNear('reverse', sec.t1)) fx('reverse', sec.t1 - 0.6, { dur: 0.6, vel: 0.35, post: true })
  }
}

function arpBar(ev, b, C, sx, vel, bright, R, airAtEnd = false) {
  const shape = [0, 2, 1, 3, 2, 0, 3, 1]
  for (let s = 0; s < 16; s++) {
    if (airAtEnd && s >= 14) break
    const lift = b.role === 'peak' && s % 8 === 7 ? 12 : 0
    ev.arp.push({
      t: b.t + s * sx + (s % 2 ? sx * 0.12 : 0) + R.bi(0.002),
      note: C.arp[shape[s % 8]] + lift,
      vel: vel * (s % 4 === 0 ? 1 : s % 2 ? 0.62 : 0.8) * (1 + R.bi(0.08)),
      pan: s % 2 ? 0.38 : -0.38,
      bright,
    })
  }
}

// Snare roll over a build: quarters, 8ths, 16ths, then 32nds, crescendo, with
// an 8th of air before the downbeat.
function snareRoll(b, hit, hum, sx) {
  const total = b.len
  for (let s = 0; s < 16; s++) {
    const p = (b.i + s / 16) / total // 0..1 across the whole build
    const div = p < 0.25 ? 4 : p < 0.5 ? 2 : p < 0.8 ? 1 : 0.5
    if (b.i === total - 1 && s >= 14) break
    const subs = div >= 1 ? (s % div === 0 ? [0] : []) : [0, 0.5]
    for (const o of subs) hit('snare', b.t + (s + o) * sx, hum(0.22 + 0.62 * p ** 1.3, 0.04), 0)
  }
}

// Section-end fills: alternate tom runs and snare runs on the last beat.
function fillBar(b, n, hit, S, sx) {
  if (n % 8 < 4) {
    for (const [s, k, v] of [[12, 'tomHi', 0.55], [13, 'tomHi', 0.45], [14, 'tomMid', 0.6], [15, 'tomLow', 0.7]]) hit(k, S(s), v, k === 'tomHi' ? -0.25 : k === 'tomLow' ? 0.25 : 0)
  } else {
    for (const [s, v] of [[12, 0.45], [13, 0.5], [14, 0.62], [14.5, 0.5], [15, 0.72], [15.5, 0.8]]) hit('snare', S(Math.floor(s)) + (s % 1) * sx, v)
  }
  hit('kick', S(12), 0.8)
}
