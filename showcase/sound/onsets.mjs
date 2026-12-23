// Per-event check of the sound-design stem: peak level, and timing against
// the score. Transients: first sample above 25% of the event's peak, relative
// to t. Whoosh/swipe: time of the energy maximum relative to its design point.
// Riser/reverse: where the sound ends (last sample above 25% of its peak)
// relative to t + dur.
//   node showcase/sound/onsets.mjs sfx.wav [score.json] [--quiet]
import fs from 'node:fs'
import { readWav, db } from './dsp.js'
import { parseScore } from './arrange.js'
import { demoScore } from './demo-score.js'

const [file, scoreFile] = process.argv.slice(2).filter(a => !a.startsWith('--'))
const quiet = process.argv.includes('--quiet')
const { rate, chs } = readWav(file)
const score = parseScore(scoreFile && fs.existsSync(scoreFile) ? JSON.parse(fs.readFileSync(scoreFile, 'utf8')) : demoScore)
const n = chs[0].length
const env = new Float32Array(n)
for (const c of chs) for (let i = 0; i < n; i++) env[i] = Math.max(env[i], Math.abs(c[i]))
const S = t => Math.max(0, Math.min(n - 1, Math.round(t * rate)))
const max = (a, b) => { let m = 0, at = a; for (let i = a; i < b; i++) if (env[i] > m) { m = env[i]; at = i } return { m, at } }
const PEAK_AT = { whoosh: 0.55, swipe: 0.4 }
const rows = []
const errs = {}
for (const e of score.sfx) {
  let err, peak
  if (e.type === 'riser' || e.type === 'reverse') {
    const end = e.t + e.dur
    const p = max(S(end - Math.min(0.3, e.dur / 2)), S(end))
    peak = p.m
    let last = S(end) + Math.round(0.08 * rate)
    while (last > p.at && env[last] < 0.25 * p.m) last--
    err = (last / rate - end) * 1000
  } else if (PEAK_AT[e.type]) {
    const dur = e.dur || (e.type === 'whoosh' ? 0.6 : 0.3)
    const w = Math.round(0.01 * rate)
    let best = -1, at = 0
    for (let s = S(e.t); s + w < S(e.t + dur); s += w / 2) {
      let acc = 0
      for (let i = s; i < s + w; i++) acc += env[i] * env[i]
      if (acc > best) { best = acc; at = s + w / 2 }
    }
    peak = max(S(e.t), S(e.t + dur)).m
    err = (at / rate - (e.t + PEAK_AT[e.type] * dur)) * 1000
  } else {
    const p = max(S(e.t), S(e.t + 0.06))
    peak = p.m
    let i = S(e.t - 0.03)
    while (i < p.at && env[i] < 0.25 * p.m) i++
    err = (i / rate - e.t) * 1000
  }
  ;(errs[e.type] ||= []).push(err)
  rows.push(`${e.t.toFixed(3).padStart(7)} ${e.type.padEnd(8)} gain ${e.gain.toFixed(2)} peak ${db(peak).toFixed(1).padStart(6)} dBFS  timing ${err >= 0 ? '+' : ''}${err.toFixed(2)} ms`)
}
if (!quiet) console.log(rows.join('\n'))
console.log('timing by type (ms, min..max):', Object.entries(errs).map(([k, v]) => `${k} ${Math.min(...v).toFixed(2)}..${Math.max(...v).toFixed(2)}`).join(', '))
