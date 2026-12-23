// Stage 3: the soundtrack for the v2 film, music and sound design.
//   node showcase/music.mjs                 score from .cache/score.json (or the demo score if missing)
//   node showcase/music.mjs --demo          force the built-in demo score
//   node showcase/music.mjs --out file.wav  master somewhere else (stems still go to .cache/stems/)
//   options: --score <file>, --stems <dir>, --no-stems, --bus-stems <dir> (also write the four buses),
//            --only pad,keys,... (render only some event lists, for level checks)
// Output: 48 kHz stereo 24-bit PCM, -14 LUFS integrated, true peak below -1 dBTP.
// How: showcase/sound/arrange.js composes the score into timed events (Node),
// showcase/sound/engine.js synthesises four buses with Web Audio in headless
// Chrome (OfflineAudioContext, seeded RNG; repeat renders agree to within -100 dBFS,
// the residue is Chrome's float rounding), showcase/sound/master.js
// ducks, glues, normalises and limits them in Node.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { arrange } from './sound/arrange.js'
import { demoScore } from './sound/demo-score.js'
import { mixAndMaster, MIX } from './sound/master.js'
import { writeWav } from './sound/dsp.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SOUND = path.join(here, 'sound')
const CACHE = path.join(here, '.cache')
const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback
}
const flag = name => process.argv.includes('--' + name)
const OUT = path.resolve(arg('out', path.join(CACHE, 'music.wav')))
const STEMS = flag('no-stems') ? null : path.resolve(arg('stems', path.join(CACHE, 'stems')))
const BUS_STEMS = arg('bus-stems', null)
const RATE = 48000

/* ---------- Score ---------- */
const scoreFile = path.join(CACHE, 'score.json')
let score = demoScore
let source = 'built-in demo score'
const wanted = arg('score', null) ? path.resolve(arg('score')) : scoreFile
if (!flag('demo') && fs.existsSync(wanted)) {
  score = JSON.parse(fs.readFileSync(wanted, 'utf8'))
  source = path.relative(process.cwd(), wanted)
} else if (arg('score', null)) throw new Error('score file not found: ' + wanted)
const started = Date.now()
const plan = arrange(score, { rate: RATE })
// Debug: --only pad,keys renders just those event lists (drums, sub, saw, pad, keys, bell, arp, lead, fx, sfx).
const ONLY = arg('only', null)
if (ONLY) {
  const keep = new Set(ONLY.split(','))
  for (const k of Object.keys(plan.events)) if (!keep.has(k)) plan.events[k] = []
  if (!keep.has('sfx')) plan.sfx = []
}
console.log(`music: ${source}, ${plan.duration.toFixed(1)} s at ${plan.bpm} BPM, ${plan.sfx.length} sfx events`)
console.log('  ' + plan.sections.map(s => `${s.name}@${s.bar}`).join(' '))

/* ---------- Synthesis in headless Chrome ---------- */
const uploads = {}
const page = `<!doctype html><meta charset="utf-8"><title>bench sound</title><script type="module">
import { render } from '/sound/engine.js'
window.renderPlan = plan => render(plan, async (name, buf) => {
  const body = new Blob([buf.getChannelData(0), buf.getChannelData(1)])
  const r = await fetch('/up/' + name, { method: 'POST', body })
  if (!r.ok) throw new Error('upload ' + name + ' failed')
})
window.ready = true
</script>`
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://sound').pathname
  if (req.method === 'POST' && url.startsWith('/up/')) {
    const parts = []
    req.on('data', c => parts.push(c))
    req.on('end', () => {
      const b = Buffer.concat(parts)
      const all = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length))
      const n = all.length / 2
      uploads[url.slice(4)] = [all.slice(0, n), all.slice(n)]
      res.writeHead(200).end('ok')
    })
    return
  }
  if (url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page)
  const file = path.join(SOUND, path.basename(url))
  if (url.startsWith('/sound/') && file.endsWith('.js') && fs.existsSync(file)) return res.writeHead(200, { 'content-type': 'text/javascript' }).end(fs.readFileSync(file))
  res.writeHead(404).end()
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  protocolTimeout: 600000,
  args: ['--disable-gpu', '--mute-audio'],
})
let timing
try {
  const tab = await browser.newPage()
  tab.on('pageerror', e => console.log('  [page error]', e.message))
  tab.on('console', m => m.type() === 'error' && console.log('  [console]', m.text()))
  await tab.goto(`http://127.0.0.1:${server.address().port}/`)
  await tab.waitForFunction('window.ready === true', { timeout: 30000 })
  timing = await tab.evaluate(p => window.renderPlan(p), plan)
} finally {
  await browser.close()
  server.close()
}
const synthSeconds = (Date.now() - started) / 1000
console.log(`  synthesis ${synthSeconds.toFixed(1)} s (kit ${timing.prepMs} ms, buses ${timing.renderMs} ms in parallel: ${Object.entries(timing.stats).map(([k, v]) => `${k} ${v.events} ev ${v.ms} ms`).join(', ')})`)

/* ---------- Mix, master, write ---------- */
const { master, stems, report } = mixAndMaster(uploads, plan)
fs.mkdirSync(path.dirname(OUT), { recursive: true })
const w = writeWav(OUT, master, RATE)
if (STEMS) {
  fs.mkdirSync(STEMS, { recursive: true })
  const a = writeWav(path.join(STEMS, 'music.wav'), stems.music, RATE)
  const b = writeWav(path.join(STEMS, 'sfx.wav'), stems.sfx, RATE)
  if (a.clipped || b.clipped) console.log(`  WARNING: stems clipped (${a.clipped} music, ${b.clipped} sfx samples)`)
  // How the master was made from the stems, so a rebalanced mix can be mastered the same way.
  fs.writeFileSync(path.join(STEMS, 'stems.json'), JSON.stringify({ source, rate: RATE, master: 'limiter(softclip(gain * (music + sfx)))', gainDb: +report.gainDb.toFixed(3), clip: { kneeDbTP: +(MIX.ceilingDb - 2).toFixed(2), ceilingDbTP: +(MIX.ceilingDb + 1).toFixed(2) }, limiter: { ceilingDbTP: MIX.ceilingDb, lookaheadMs: 1.5, releaseMs: 90 }, fades: { inMs: 5, outMs: 1200 }, lufs: +report.lufs.toFixed(2), truePeakDb: +report.truePeakDb.toFixed(2) }, null, 2))
}
if (BUS_STEMS) {
  fs.mkdirSync(BUS_STEMS, { recursive: true })
  for (const [name, chs] of Object.entries(uploads)) writeWav(path.join(BUS_STEMS, `bus-${name}.wav`), chs, RATE, { bits: 32 })
}
const total = (Date.now() - started) / 1000
console.log(`  master gain ${report.gainDb.toFixed(2)} dB, ${report.lufs.toFixed(2)} LUFS, true peak ${report.truePeakDb.toFixed(2)} dBTP, clipper max ${report.clipper.maxCut.toFixed(2)} dB (${report.clipper.ms.toFixed(0)} ms), limiter max ${report.limiter.maxGr.toFixed(2)} dB (active ${report.limiter.activeSeconds.toFixed(2)} s), glue max ${report.glue.maxGr.toFixed(2)} dB mean ${report.glue.meanGr.toFixed(2)} dB, sfx duck max ${report.duckMaxDb.toFixed(2)} dB${w.clipped ? `, CLIPPED ${w.clipped}` : ''}`)
console.log(`  wrote ${path.relative(process.cwd(), OUT)}${STEMS ? ` and stems in ${path.relative(process.cwd(), STEMS)}` : ''} in ${total.toFixed(1)} s`)
