// Stage 2: render the film page frame by frame, then encode it with the music.
// Usage:
//   node render.mjs                         full film -> bobs-bench-launch.mp4 (1080p60)
//   node render.mjs --scale 2               same layout rendered at 3840x2160, lanczos-downscaled to 1080p
//   node render.mjs --deliver 2160          also writes a 4K master (<out>-2160.mp4); implies --scale 2
//   node render.mjs --timeline demo --out .cache/kit-demo.mp4
//   node render.mjs --range 26,41 --fps 30 --out preview.mp4
//   node render.mjs --stills 2,9.7,30       PNG stills -> checks/ (at --scale)
//   node render.mjs --sheet 24              contact sheet of 24 evenly spaced frames -> checks/
//   node render.mjs --score                 only write the sound events (.cache/score.json)
//   node render.mjs --serve                 serve the film page for scrubbing: http://127.0.0.1:4330/?debug
// Options: --workers N (parallel browsers, default cores-4 clamped to 2..6), --no-encode, --keep (keep the JPEG frames),
//   --no-music, --music file.wav, --no-score, --debug (draw the debug overlay), --dir folder (stills
//   and sheets), --quality Q (JPEG intermediates), --no-proxies, --port N.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')
const CACHE = path.join(here, '.cache')
const FRAMES = path.join(CACHE, 'film')
const SHOTS = path.join(CACHE, 'frames')
const PROXY = path.join(CACHE, 'proxy')
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name)
  return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : fallback
}
const flag = name => process.argv.includes('--' + name)
const PORT = Number(arg('port', 4330))
const TIMELINE = arg('timeline', 'film').replace(/[^\w-]/g, '')
const DELIVER = Number(arg('deliver', 1080))
const SCALE = Number(arg('scale', DELIVER >= 2160 ? 2 : 1))
const STILLS = arg('stills', '').split(',').filter(Boolean).map(Number)
const SHEET = Number(arg('sheet', 0))
const WORKERS = Number(arg('workers', Math.max(2, Math.min(6, os.cpus().length - 4))))
const QUALITY = Number(arg('quality', SCALE > 1 ? 92 : 95))
const DIR = path.resolve(here, arg('dir', 'checks'))
const MUSIC = path.resolve(here, arg('music', path.join('.cache', 'music.wav')))
const SCORE = path.resolve(here, arg('score-out', path.join('.cache', TIMELINE === 'film' ? 'score.json' : `score-${TIMELINE}.json`)))
const QUERY = `?timeline=${TIMELINE}&render${flag('debug') ? '&debug' + (arg('debug', '') ? '=' + encodeURIComponent(arg('debug')) : '') : ''}`
if (DELIVER >= 2160 && SCALE < 2) console.log('  note: a 2160 master from --scale 1 frames is an upscale')

/* ---------- Static server for the film page and its media ---------- */
function listShots() {
  const shots = fs.existsSync(SHOTS) ? fs.readdirSync(SHOTS).filter(n => fs.existsSync(path.join(SHOTS, n, 'shot.json'))) : []
  const proxies = {}
  if (!flag('no-proxies') && fs.existsSync(PROXY))
    for (const n of fs.readdirSync(PROXY)) {
      const levels = fs
        .readdirSync(path.join(PROXY, n))
        .filter(l => fs.existsSync(path.join(PROXY, n, l, '.done')))
        .map(Number)
      if (levels.length) proxies[n] = levels
    }
  return { shots, proxies }
}
const routes = [
  ['/fonts/', path.join(root, 'public', 'fonts')],
  ['/frames/', SHOTS],
  ['/proxy/', PROXY],
  ['/', path.join(here, 'film')],
]
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://film').pathname)
  if (url === '/frames/index.json') {
    res.writeHead(200, { 'content-type': types['.json'], 'cache-control': 'no-store' })
    return res.end(JSON.stringify(listShots()))
  }
  const route = routes.find(([prefix]) => url.startsWith(prefix))
  if (!route) return res.writeHead(404).end()
  const [prefix, dir] = route
  const file = path.resolve(dir, url.slice(prefix.length) || 'index.html')
  if (!file.startsWith(dir + path.sep)) return res.writeHead(403).end()
  fs.readFile(file, (err, buf) => {
    if (err) return res.writeHead(404).end()
    const media = prefix !== '/'
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': media ? 'max-age=86400' : 'no-store' })
    res.end(buf)
  })
})
await new Promise(r => server.listen(PORT, '127.0.0.1', r))

/* ---------- A browser with the film loaded ---------- */
async function openFilm(scale = SCALE) {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    // Software rendering: GPU readback in headless Chrome is slow on this machine.
    args: ['--hide-scrollbars', '--disable-gpu', '--disable-lcd-text', '--force-color-profile=srgb', '--mute-audio'],
  })
  const page = await browser.newPage()
  page.on('pageerror', e => console.log('  [page error]', e.message))
  page.on('console', m => {
    const where = m.location()?.url ?? ''
    if ((m.type() === 'error' || m.type() === 'warning') && !where.includes('favicon')) console.log('  [console]', m.text(), where)
  })
  await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: scale })
  await page.goto(`http://127.0.0.1:${PORT}/${QUERY}`, { waitUntil: 'load' })
  await page.waitForFunction('window.film && (window.film.ready || window.film.error)', { timeout: 120000 })
  const err = await page.evaluate(() => window.film.error)
  if (err) throw new Error('film failed to load: ' + err)
  const cdp = await page.createCDPSession()
  const info = await page.evaluate(() => ({ duration: film.duration, fps: film.fps, marks: film.marks, audioFade: film.audioFade, name: film.name }))
  async function frame(t, format = 'jpeg', quality = QUALITY) {
    await page.evaluate(t => window.film.render(t), t)
    const { data } = await cdp.send('Page.captureScreenshot', {
      format,
      ...(format === 'jpeg' ? { quality } : {}),
      optimizeForSpeed: format === 'jpeg',
      clip: { x: 0, y: 0, width: 1920, height: 1080, scale },
    })
    return Buffer.from(data, 'base64')
  }
  return { browser, page, frame, info }
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] })
    p.on('error', reject)
    p.on('close', code => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`))))
  })
}
const secs = ms => (ms / 1000).toFixed(1) + ' s'
async function writeScore(film) {
  const score = await film.page.evaluate(() => window.film.score())
  fs.mkdirSync(path.dirname(SCORE), { recursive: true })
  fs.writeFileSync(SCORE, JSON.stringify(score, null, 1))
  const counts = {}
  for (const e of score.sfx) counts[e.type] = (counts[e.type] || 0) + 1
  console.log(`  wrote ${path.relative(root, SCORE)}: ${score.sfx.length} sfx ${JSON.stringify(counts)}`)
}

/* ---------- Proxies: downscaled copies of shots for small windows ----------
   A wall of 16 windows would otherwise decode 16 full 2880x1800 JPEGs per frame.
   Proxies live in .cache/proxy/<shot>/<width>/ (a cache of the recorded frames,
   rebuilt when the shot is re-recorded; delete the folder any time). */
const PROXY_WIDTHS = [720, 1440]
function proxySig(shot) {
  const j = path.join(SHOTS, shot, 'shot.json')
  const st = fs.statSync(j)
  return `${st.size}-${Math.round(st.mtimeMs)}`
}
async function ensureProxies(film) {
  if (flag('no-proxies')) return
  const [from, to] = (arg('range', '') || `0,${film.info.duration}`).split(',').map(Number)
  const use = await film.page.evaluate((w, dpr, a, b) => window.film.plan(w, dpr, a, b), PROXY_WIDTHS, SCALE, from, to)
  if (flag('verbose')) console.log('  proxy plan', JSON.stringify(use))
  const jobs = []
  for (const [shot, levels] of Object.entries(use)) {
    const want = Object.entries(levels)
      .filter(([, frames]) => frames >= 8)
      .map(([w]) => Number(w))
    if (!want.length || !fs.existsSync(path.join(SHOTS, shot, 'shot.json'))) continue
    const sig = proxySig(shot)
    const missing = want.filter(w => {
      const done = path.join(PROXY, shot, String(w), '.done')
      return !fs.existsSync(done) || fs.readFileSync(done, 'utf8') !== sig
    })
    if (missing.length) jobs.push({ shot, widths: missing, sig })
  }
  if (!jobs.length) return
  const started = Date.now()
  // A few shots at a time; ffmpeg threads the decode itself.
  const queue = [...jobs]
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let job; (job = queue.shift()); ) {
        const { shot, widths, sig } = job
        const outs = widths.map(w => path.join(PROXY, shot, String(w)))
        for (const o of outs) {
          fs.rmSync(o, { recursive: true, force: true })
          fs.mkdirSync(o, { recursive: true })
        }
        const split = widths.length > 1 ? `split=${widths.length}${widths.map((_, i) => `[s${i}]`).join('')};` : ''
        const graph = `[0:v]${split}${widths.map((w, i) => `${widths.length > 1 ? `[s${i}]` : ''}scale=${w}:-2:flags=lanczos[o${i}]`).join(';')}`
        const args = ['-y', '-hide_banner', '-loglevel', 'error', '-start_number', '0', '-i', path.join(SHOTS, shot, '%05d.jpg'), '-filter_complex', graph]
        widths.forEach((w, i) => args.push('-map', `[o${i}]`, '-q:v', '2', '-start_number', '0', path.join(outs[i], '%05d.jpg')))
        await run('ffmpeg', args)
        for (const o of outs) fs.writeFileSync(path.join(o, '.done'), sig)
        console.log(`    proxy ${shot} ${widths.join(', ')} px`)
      }
    })
  )
  console.log(`  made proxies in ${secs(Date.now() - started)}`)
}

/* ---------- Render ---------- */
async function renderFrames(from, to, fps, duration) {
  const first = Math.round(from * fps)
  const count = Math.round((Math.min(to, duration) - from) * fps)
  fs.rmSync(FRAMES, { recursive: true, force: true })
  fs.mkdirSync(FRAMES, { recursive: true })
  console.log(`  rendering ${count} frames (${(count / fps).toFixed(2)} s at ${fps} fps, ${1920 * SCALE}x${1080 * SCALE}) with ${WORKERS} browsers`)
  const started = Date.now()
  let done = 0
  let shotMs = 0
  // Each browser takes an interleaved block of frames so all finish together.
  const BLOCK = 30
  await Promise.all(
    Array.from({ length: WORKERS }, async (_, w) => {
      const film = await openFilm()
      for (let b = w * BLOCK; b < count; b += WORKERS * BLOCK) {
        for (let i = b; i < Math.min(count, b + BLOCK); i++) {
          const a = Date.now()
          const jpg = await film.frame((first + i) / fps)
          shotMs += Date.now() - a
          fs.writeFileSync(path.join(FRAMES, String(i).padStart(5, '0') + '.jpg'), jpg)
          done++
          if (done % 240 === 0) {
            const each = (Date.now() - started) / done
            console.log(`    ${done}/${count} frames, ${each.toFixed(1)} ms each, ~${(((count - done) * each) / 60000).toFixed(1)} min left`)
          }
        }
      }
      await film.browser.close()
    })
  )
  const ms = Date.now() - started
  console.log(`  rendered in ${secs(ms)}: ${(ms / count).toFixed(1)} ms per frame overall, ${(shotMs / count).toFixed(0)} ms per frame in each browser`)
  return { count, ms }
}

async function encode({ from, to, fps, count, duration, audioFade }) {
  const out = path.resolve(here, arg('out', TIMELINE === 'film' ? 'bobs-bench-launch.mp4' : path.join('.cache', `${TIMELINE}.mp4`)))
  const master = DELIVER >= 2160 ? out.replace(/(\.\w+)$/, '-2160$1') : null
  const length = count / fps
  const music = !flag('no-music') && fs.existsSync(MUSIC)
  if (!flag('no-music') && !music) console.log('  no music at ' + path.relative(root, MUSIC) + ', encoding silent')
  const full = from <= 0.001 && Math.min(to, duration) >= duration - 0.001
  const fades = []
  if (full && audioFade > 0) fades.push(`afade=t=out:st=${Math.max(0, length - audioFade).toFixed(3)}:d=${audioFade}`)
  if (!full) fades.push('afade=t=in:d=0.03', `afade=t=out:st=${Math.max(0, length - 0.03).toFixed(3)}:d=0.03`)
  // Chrome's JPEGs are full-range BT.601; deliver limited-range BT.709 like any HD video.
  const conv = 'out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int'
  // ffmpeg 7+ takes the encoder's color tags from the frames, so tag the frames, not just the stream.
  const tag = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709'
  const v1080 = SCALE === 1 ? `format=rgb24,scale=${conv},format=yuv420p,${tag}` : `format=rgb24,scale=w=1920:h=1080:${conv},format=yuv420p,${tag}`
  const graph = master ? `[0:v]split=2[a][b];[a]${v1080}[v1];[b]format=rgb24,scale=${conv},format=yuv420p,${tag}[v2]` : `[0:v]${v1080}[v1]`
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
  const audio = music ? ['-map', '1:a', ...(fades.length ? ['-af', fades.join(',')] : []), '-c:a', 'aac', '-b:a', '256k', '-ar', '48000'] : ['-an']
  const args = ['-y', '-hide_banner', '-loglevel', 'warning', '-stats', '-framerate', String(fps), '-i', path.join(FRAMES, '%05d.jpg')]
  if (music) args.push('-ss', String(from), '-i', MUSIC)
  args.push('-filter_complex', graph)
  args.push('-map', '[v1]', ...audio, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-x264-params', 'aq-mode=3', '-g', String(fps * 2), ...tags, '-t', length.toFixed(3), '-movflags', '+faststart', out)
  if (master) args.push('-map', '[v2]', ...audio, '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-x264-params', 'aq-mode=3', '-g', String(fps * 2), ...tags, '-t', length.toFixed(3), '-movflags', '+faststart', master)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const started = Date.now()
  await run('ffmpeg', args)
  console.log(`  encoded in ${secs(Date.now() - started)}`)
  // The JPEG frames are only an intermediate; the encode is the product.
  if (!flag('keep')) fs.rmSync(FRAMES, { recursive: true, force: true })
  console.log('  wrote ' + path.relative(root, out) + (master ? ' and ' + path.relative(root, master) : ''))
}

async function sheet(film, n) {
  const { duration } = film.info
  const shots = []
  for (let i = 0; i < n; i++) {
    const t = Math.round(((i + 0.5) * duration * film.info.fps) / n) / film.info.fps
    const jpg = await film.frame(t, 'jpeg', 85)
    shots.push({ t, src: 'data:image/jpeg;base64,' + jpg.toString('base64') })
  }
  const cols = n <= 12 ? 4 : n <= 30 ? 6 : 8
  const tw = 480
  const th = 270
  const rows = Math.ceil(n / cols)
  const page = await film.browser.newPage()
  await page.setViewport({ width: cols * tw + (cols + 1) * 8, height: rows * (th + 26) + (rows + 1) * 8 + 40, deviceScaleFactor: 1 })
  const bpmInfo = await film.page.evaluate(() => ({ bpm: window.film.bpm }))
  const bar = t => {
    const barLen = (60 / bpmInfo.bpm) * 4
    const b = Math.floor(t / barLen + 1e-9)
    const beat = Math.floor((t - b * barLen) / (barLen / 4) + 1e-9)
    return `${b + 1}.${beat + 1}`
  }
  await page.setContent(
    `<body style="margin:0;background:#1b1b1b;font:13px ui-monospace,monospace;color:#bbb"><div style="padding:12px 10px 4px">${TIMELINE} \u00b7 ${n} frames \u00b7 ${duration.toFixed(2)} s</div><div style="display:grid;grid-template-columns:repeat(${cols},${tw}px);gap:8px;padding:8px">${shots
      .map(s => `<div><img src="${s.src}" style="width:${tw}px;height:${th}px;display:block"><div style="padding:4px 2px">${s.t.toFixed(2)} s \u00b7 bar ${bar(s.t)}</div></div>`)
      .join('')}</div></body>`,
    { waitUntil: 'load' }
  )
  const file = path.join(DIR, `sheet-${TIMELINE}.png`)
  fs.mkdirSync(DIR, { recursive: true })
  await page.screenshot({ path: file, fullPage: true })
  console.log('  ' + path.relative(root, file))
}

try {
  if (flag('serve')) {
    console.log(`  serving http://127.0.0.1:${PORT}/?timeline=${TIMELINE}&debug  (Ctrl+C to stop)`)
    await new Promise(() => {})
  }
  if (STILLS.length || SHEET) {
    fs.mkdirSync(DIR, { recursive: true })
    const film = await openFilm(STILLS.length ? SCALE : 1)
    if (Object.keys(film.info.marks || {}).length) console.log('  marks', JSON.stringify(film.info.marks))
    for (const t of STILLS) {
      const png = await film.frame(t, 'png')
      const name = TIMELINE === 'film' ? `still-${t.toFixed(2).padStart(5, '0')}` : `still-${TIMELINE}-${t.toFixed(2).padStart(5, '0')}`
      const file = path.join(DIR, `${name}${SCALE > 1 ? '@' + SCALE + 'x' : ''}.png`)
      fs.writeFileSync(file, png)
      console.log('  ' + path.relative(root, file))
    }
    if (SHEET) {
      if (STILLS.length && SCALE !== 1) {
        await film.browser.close()
        const f1 = await openFilm(1)
        await sheet(f1, SHEET)
        await f1.browser.close()
      } else await sheet(film, SHEET)
    }
    await film.browser.close().catch(() => {})
  } else {
    const probe = await openFilm(1)
    const { duration, audioFade } = probe.info
    const fps = Number(arg('fps', probe.info.fps))
    const [from, to] = (arg('range', '') || `0,${duration}`).split(',').map(Number)
    const writeIt = flag('score') || (!flag('no-score') && !flag('no-encode') && !arg('range', ''))
    if (writeIt) await writeScore(probe)
    if (!flag('score')) await ensureProxies(probe)
    await probe.browser.close()
    if (!flag('score')) {
      const { count } = await renderFrames(from, to, fps, duration)
      if (!flag('no-encode')) await encode({ from, to, fps, count, duration, audioFade })
    }
  }
} finally {
  server.close()
}
process.exit(0)
