// Bob's Bench server: the app, its JSON API and the uploaded outputs.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { db, now } from './db.js'
import { handleApi } from './api.js'
import { artifactPath, thumbPath, validId } from './artifacts.js'
import { initThumbs } from './thumbs.js'
import { broadcast } from './events.js'
import { onCatalogEvent } from './catalog/index.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PUBLIC = path.join(ROOT, 'public')
const PORT = Number(process.env.PORT || 4310)
const HOST = process.env.HOST || '127.0.0.1'
const PASSWORD = process.env.BENCH_PASSWORD || ''

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

// Outputs from models run in an opaque origin: scripts work, but the page
// cannot read this app's storage or call its API with its credentials.
const ARTIFACT_CSP = 'sandbox allow-scripts allow-modals allow-popups allow-forms allow-pointer-lock allow-downloads'

function authorised(req) {
  if (!PASSWORD) return true
  const header = String(req.headers.authorization || '')
  if (!header.startsWith('Basic ')) return false
  const [, pass = ''] = Buffer.from(header.slice(6), 'base64').toString('utf8').split(/:(.*)/s)
  const a = Buffer.from(pass)
  const b = Buffer.from(PASSWORD)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function serveFile(req, res, file, headers = {}) {
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Not found')
      return
    }
    const etag = `"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag, ...headers })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Length': stat.size, ETag: etag, ...headers })
    if (req.method === 'HEAD') return res.end()
    fs.createReadStream(file).pipe(res)
  })
}

function serveArtifact(req, res, id, download) {
  if (!validId(id)) return notFound(res)
  const a = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id)
  if (!a) return notFound(res)
  const safe = /^(text\/html|image\/(png|jpeg|webp|gif|svg\+xml|avif)|video\/(mp4|webm)|text\/plain|text\/markdown|application\/json)$/.test(a.mime)
  const type = a.mime.startsWith('text/') || a.mime === 'application/json' ? a.mime + '; charset=utf-8' : a.mime
  const name = encodeURIComponent(a.filename)
  serveFile(req, res, artifactPath(id), {
    'Content-Type': safe ? type : 'application/octet-stream',
    'Content-Security-Policy': ARTIFACT_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Disposition': `${download || !safe ? 'attachment' : 'inline'}; filename*=UTF-8''${name}`,
  })
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end('Not found')
}

const server = http.createServer((req, res) => {
  let url
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  if (!authorised(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Bob\'s Bench", charset="UTF-8"' })
    return res.end('Authentication required')
  }
  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  if (pathname.startsWith('/api/')) return handleApi(req, res, pathname)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    return res.end()
  }
  if (pathname.startsWith('/a/')) return serveArtifact(req, res, pathname.slice(3), url.searchParams.has('download'))
  if (pathname.startsWith('/t/')) {
    const id = pathname.slice(3)
    if (!validId(id)) return notFound(res)
    return serveFile(req, res, thumbPath(id), {
      'Content-Type': 'image/webp',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
  }
  // Static assets, then the single page for every other route.
  const file = path.normalize(path.join(PUBLIC, pathname))
  const inside = file.startsWith(PUBLIC + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
  const target = inside ? file : path.join(PUBLIC, 'index.html')
  const ext = path.extname(target)
  serveFile(req, res, target, {
    'Content-Type': types[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.woff2' ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...(ext === '.html' ? { 'Content-Security-Policy': APP_CSP, 'X-Frame-Options': 'DENY' } : {}),
  })
})

/* Soft-deleted items can be undone for a week, then they are removed. */
function purge() {
  const before = new Date(Date.now() - 7 * 86400000).toISOString()
  const runs = db
    .prepare(
      `SELECT r.id FROM runs r JOIN prompts p ON p.id = r.prompt_id JOIN models m ON m.id = r.model_id
       WHERE r.deleted_at < ? OR p.deleted_at < ? OR m.deleted_at < ?`
    )
    .all(before, before, before)
  for (const { id } of runs) {
    for (const a of db.prepare('SELECT id FROM artifacts WHERE run_id = ?').all(id)) {
      fs.rmSync(artifactPath(a.id), { force: true })
      fs.rmSync(thumbPath(a.id), { force: true })
    }
    db.prepare('DELETE FROM artifacts WHERE run_id = ?').run(id)
    db.prepare('DELETE FROM runs WHERE id = ?').run(id)
  }
  for (const table of ['prompts', 'models']) {
    const ids = db.prepare(`SELECT id FROM ${table} WHERE deleted_at < ?`).all(before)
    for (const { id } of ids) {
      const column = table === 'prompts' ? 'prompt_id' : 'model_id'
      if (!db.prepare(`SELECT 1 FROM runs WHERE ${column} = ? LIMIT 1`).get(id)) db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id)
    }
  }
}

purge()
onCatalogEvent((type, data) => broadcast(type, data))

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Start with PORT=<number> npm start to use another one.`)
    process.exit(1)
  }
  throw err
})

server.listen(PORT, HOST, async () => {
  const shown = HOST === '0.0.0.0' || HOST === '::' ? 'localhost' : HOST
  const origin = `http://${shown}:${PORT}`
  const local = HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST
  const thumbs = await initThumbs(`http://${local}:${PORT}`, info => broadcast('thumb', info))
  console.log(`\n  Bob's Bench is running at ${origin}\n`)
  console.log(`  Data folder: ${path.relative(process.cwd(), path.resolve(process.env.BENCH_DATA || 'data')) || '.'}`)
  console.log(`  Thumbnails: ${thumbs ? 'rendered with your local Chrome' : 'live previews (install Chrome or Edge for rendered thumbnails)'}`)
  if (PASSWORD) console.log('  Password protection: on')
  else if (HOST !== '127.0.0.1' && HOST !== 'localhost') console.log('  Warning: listening beyond localhost without BENCH_PASSWORD.')
  console.log(`  Started ${now()}\n`)
  if (process.env.BENCH_DEMO) {
    const { seedDemo } = await import('./demo.js')
    seedDemo().catch(err => console.error('  Demo data failed:', err.message))
  }
})
