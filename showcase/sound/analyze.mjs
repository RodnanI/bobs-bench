// Measurement for the soundtrack (I can't listen, so the numbers have to).
//   node showcase/sound/analyze.mjs file.wav [--bars] [--peaks] [--bands a,b] [--at t1,t2] [--silence] [--clicks] [--onsets] [--png prefix]
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { readWav, loudness, truePeak, biquad, filter, db } from './dsp.js'
import { arrange } from './arrange.js'
import { demoScore } from './demo-score.js'

const file = process.argv[2]
const has = f => process.argv.includes('--' + f)
const val = f => (process.argv.includes('--' + f) ? process.argv[process.argv.indexOf('--' + f) + 1] : undefined)
const { rate, chs } = readWav(file)
const n = chs[0].length
const rms = (t0, t1, c = chs) => {
  const a = Math.max(0, Math.round(t0 * rate)), b = Math.min(n, Math.round(t1 * rate))
  let s = 0
  for (const ch of c) for (let i = a; i < b; i++) s += ch[i] * ch[i]
  return db(Math.sqrt(s / Math.max(1, (b - a) * c.length)))
}
const peakIn = (t0, t1) => {
  const a = Math.max(0, Math.round(t0 * rate)), b = Math.min(n, Math.round(t1 * rate))
  let m = 0, at = a
  for (const ch of chs) for (let i = a; i < b; i++) if (Math.abs(ch[i]) > m) { m = Math.abs(ch[i]); at = i }
  return { db: db(m), t: at / rate }
}
const L = loudness(chs, rate)
const dc = chs.map(c => c.reduce((a, v) => a + v, 0) / n)
let clip = 0
for (const c of chs) for (let i = 0; i < n; i++) if (Math.abs(c[i]) >= 0.9999) clip++
console.log(`${path.basename(file)}: ${(n / rate).toFixed(3)} s, ${L.integrated.toFixed(2)} LUFS, LRA ${L.lra.toFixed(1)} LU, true peak ${db(truePeak(chs)).toFixed(2)} dBTP, sample peak ${peakIn(0, n / rate).db.toFixed(2)} dBFS, DC ${dc.map(v => v.toExponential(1)).join('/')}, clipped samples ${clip}`)

const plan = arrange(fs.existsSync(val('score') || '') ? JSON.parse(fs.readFileSync(val('score'), 'utf8')) : demoScore)
if (has('bars')) {
  // Per bar: short-term loudness at bar end, max momentary, peak.
  const rows = []
  for (const b of plan.bars) {
    const mom = L.momentary.filter(m => m.t > b.t + 0.4 && m.t <= b.t + plan.barLen + 1e-6)
    const mmax = Math.max(...mom.map(m => m.lufs))
    rows.push(`${String(b.n).padStart(2)} ${b.role.padEnd(9)} ${b.chord.padEnd(2)} rms ${rms(b.t, b.t + plan.barLen).toFixed(1).padStart(6)}  Mmax ${mmax.toFixed(1).padStart(6)}  pk ${peakIn(b.t, b.t + plan.barLen).db.toFixed(1).padStart(6)}`)
  }
  console.log(rows.join('\n'))
}
if (has('peaks')) {
  const win = Math.round(0.05 * rate)
  const list = []
  for (let s = 0; s < n; s += win) list.push(peakIn(s / rate, (s + win) / rate))
  console.log('loudest 50 ms windows:', list.sort((a, b) => b.db - a.db).slice(0, 12).map(p => `${p.t.toFixed(3)}s ${p.db.toFixed(1)}`).join(', '))
}
if (has('at')) for (const t of val('at').split(',').map(Number)) console.log(`around ${t}s: rms before [-0.5,0) ${rms(t - 0.5, t).toFixed(1)} dB, after [0,0.5) ${rms(t, t + 0.5).toFixed(1)} dB, peak ${JSON.stringify(peakIn(t - 0.05, t + 0.3))}`)
if (has('bands')) {
  // Octave-band energy (dB) over a time range via a bank of band-passes.
  const [t0, t1] = val('bands').split(',').map(Number)
  const a = Math.round(t0 * rate), b = Math.round(t1 * rate)
  const seg = chs.map(c => c.slice(a, b))
  const centres = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
  const total = rms(t0, t1)
  const out = centres.map(f => {
    let e = 0
    for (const c of seg) {
      const y = filter(filter(c, biquad('bandpass', f, rate, 1.41)), biquad('bandpass', f, rate, 1.41))
      for (const v of y) e += v * v
    }
    return `${f >= 1000 ? f / 1000 + 'k' : f}:${(10 * Math.log10(e / (seg[0].length * 2)) - total).toFixed(1)}`
  })
  console.log(`bands ${t0}-${t1}s (dB re total rms ${total.toFixed(1)}): ${out.join(' ')}`)
}
if (has('silence')) {
  // Stretches of 250 ms or more below -60 dBFS RMS (10 ms windows).
  const w = Math.round(0.01 * rate)
  const runs = []
  let start = null
  for (let s = 0; s + w <= n; s += w) {
    const quiet = rms(s / rate, (s + w) / rate) < -60
    if (quiet && start == null) start = s
    if ((!quiet || s + 2 * w > n) && start != null) {
      if ((s - start) / rate >= 0.25) runs.push(`${(start / rate).toFixed(2)}-${(s / rate).toFixed(2)}`)
      start = null
    }
  }
  console.log('silences >= 250 ms below -60 dBFS:', runs.join(', ') || 'none')
}
if (has('clicks')) {
  // Sample-to-sample jumps far above the local high-frequency level.
  const d = chs.map(c => { const o = new Float32Array(n); for (let i = 2; i < n; i++) o[i] = c[i] - 2 * c[i - 1] + c[i - 2]; return o })
  const hits = []
  const W = Math.round(0.02 * rate)
  for (const c of d) {
    let acc = 0
    for (let i = 0; i < n; i++) {
      acc += c[i] * c[i] - (i >= W ? c[i - W] * c[i - W] : 0)
      const local = Math.sqrt(Math.max(acc, 0) / W)
      if (i > W && Math.abs(c[i]) > 12 * local + 2e-3) hits.push(i / rate)
    }
  }
  // Ignore jumps from 3 ms before to 20 ms after a scheduled note, hit or sound
  // effect (events inside the tape stop are mapped through its time warp).
  const raw = [...Object.values(plan.events).flat().map(e => e.t), ...plan.sfx.map(e => e.t), ...plan.sfx.filter(e => e.dur).map(e => e.t + e.dur)]
  const ts = plan.tapeStop
  const warp = t => { const D = ts.t1 - ts.t0, x = t - ts.t0; return x >= 0 && x <= D / 2 ? ts.t0 + D - Math.sqrt(D * D - 2 * D * x) : null }
  const starts = [...raw, ...(ts ? raw.map(warp).filter(v => v != null) : [])].sort((a, b) => a - b)
  const nearEvent = t => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (starts[m] < t) lo = m + 1; else hi = m } return [starts[lo], starts[lo - 1], starts[lo - 2]].some(s => s != null && t - s > -0.003 && t - s < 0.02) }
  const uniq = [...new Set(hits.filter(t => !nearEvent(t)).map(t => t.toFixed(3)))]
  console.log(`unexplained click candidates (${uniq.length}):`, uniq.slice(0, 30).join(', ') || 'none')
}
if (has('png')) {
  const prefix = val('png')
  const ff = (args) => execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', file, ...args])
  ff(['-lavfi', 'showspectrumpic=s=1800x900:mode=combined:color=intensity:scale=log:fscale=log:legend=1:drange=100', prefix + '-spectrogram.png'])
  ff(['-filter_complex', 'color=c=0x101010:s=1800x500[bg];[0:a]aformat=channel_layouts=stereo,showwavespic=s=1800x500:split_channels=1:scale=lin:draw=full:filter=peak:colors=0x7fd0ff|0xffc070[w];[bg][w]overlay=format=auto', '-frames:v', '1', prefix + '-waveform.png'])
  console.log('images:', prefix + '-spectrogram.png', prefix + '-waveform.png')
}
