// Arena (https://arena.ai, formerly LMArena). Arena publishes every
// leaderboard snapshot as the CC BY 4.0 dataset lmarena-ai/leaderboard-dataset.
// Hugging Face's datasets-server answers filtered queries over it as JSON.
import { parseName, releaseKey, organizationName } from './names.js'

const SERVER = 'https://datasets-server.huggingface.co'
const DATASET = 'lmarena-ai/leaderboard-dataset'

export const BOARDS = {
  text: { config: 'text_style_control', category: 'overall', label: 'Text', url: 'https://arena.ai/leaderboard/text' },
  webdev: { config: 'webdev', category: 'overall', label: 'Code', url: 'https://arena.ai/leaderboard/webdev' },
  html: { config: 'webdev', category: 'webdev-html', label: 'HTML', url: 'https://arena.ai/leaderboard/webdev' },
  vision: { config: 'vision_style_control', category: 'overall', label: 'Vision', url: 'https://arena.ai/leaderboard/vision' },
}

const sql = s => `'${String(s).replace(/'/g, "''")}'`

async function query(params, timeout = 25000) {
  const url = `${SERVER}/filter?${new URLSearchParams({ dataset: DATASET, ...params })}`
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } })
    if (!res.ok) throw new Error(`Hugging Face returned HTTP ${res.status} for the Arena dataset.`)
    const body = await res.json()
    if (body.error) throw new Error(body.error)
    return body
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('Timed out reading the Arena dataset.')
    throw err
  } finally {
    clearTimeout(timer)
  }
}

// At most four requests in flight across all boards, so a full check stays
// polite to Hugging Face.
let active = 0
const waiting = []
async function limited(fn) {
  while (active >= 4) await new Promise(resolve => waiting.push(resolve))
  active++
  try {
    return await fn()
  } finally {
    active--
    waiting.shift()?.()
  }
}

// One more try when Hugging Face is slow or busy (a timeout, HTTP 429 or 5xx).
// A slow first answer is often ready on the second ask, so the first try gets
// a shorter timeout. Network errors fail at once so an offline check ends quickly.
async function attempt(params) {
  try {
    return await limited(() => query(params, 15000))
  } catch (err) {
    if (!/HTTP (429|5\d\d)|Timed out/.test(err.message)) throw err
    await new Promise(resolve => setTimeout(resolve, 1200))
    return limited(() => query(params, 25000))
  }
}

/* Every row for a query: the first page says how many there are, the rest
   load side by side. */
async function all(params, cap = 2000) {
  const page = offset => attempt({ ...params, offset: String(offset), length: '100' })
  const first = await page(0)
  const rows = (first.rows || []).map(r => r.row)
  const total = Math.min(cap, first.num_rows_total ?? rows.length)
  if (!first.rows?.length || rows.length >= total) return rows
  const offsets = []
  for (let offset = 100; offset < total; offset += 100) offsets.push(offset)
  for (const body of await Promise.all(offsets.map(page))) rows.push(...(body.rows || []).map(r => r.row))
  return rows
}

function entry(board, row) {
  const { base, effort } = parseName(row.model_name)
  return {
    board,
    name: row.model_name,
    releaseKey: releaseKey(base),
    base,
    effort,
    organization: organizationName(row.organization),
    license: row.license || null,
    rating: Number.isFinite(row.rating) ? row.rating : null,
    ratingLower: Number.isFinite(row.rating_lower) ? row.rating_lower : null,
    ratingUpper: Number.isFinite(row.rating_upper) ? row.rating_upper : null,
    votes: Number.isFinite(row.vote_count) ? Math.round(row.vote_count) : null,
    rank: Number.isFinite(row.rank) ? Math.round(row.rank) : null,
    published: row.leaderboard_publish_date || null,
  }
}

/* Every board at once (about 7 s instead of 30 s one after another). onBoard
   hears about each board as it lands, so the caller can save and publish it. */
export async function fetchArena({ onBoard } = {}) {
  const names = Object.keys(BOARDS)
  const out = []
  const errors = new Map()
  let done = 0
  await Promise.all(
    names.map(async board => {
      const spec = BOARDS[board]
      let entries = []
      let error = null
      try {
        const rows = await all({
          config: spec.config,
          split: 'latest',
          where: `"category"=${sql(spec.category)}`,
        })
        entries = rows.map(r => entry(board, r))
        out.push(...entries)
      } catch (err) {
        error = `${spec.label}: ${err.message}`
        errors.set(board, error)
      }
      done++
      try {
        onBoard?.({ board, label: spec.label, entries, error, done, total: names.length })
      } catch (err) {
        console.error('  Arena board handler failed:', err.message)
      }
    })
  )
  const problems = names.filter(b => errors.has(b)).map(b => errors.get(b))
  if (!out.length && problems.length) throw new Error(problems.join(' · '))
  return { entries: out, errors: problems }
}

/* Every published score for one model on one board, oldest first. */
export async function fetchArenaHistory(board, name) {
  const spec = BOARDS[board]
  if (!spec) throw new Error('Unknown Arena board.')
  const rows = await all(
    {
      config: spec.config,
      split: 'full',
      where: `"category"=${sql(spec.category)} AND "model_name"=${sql(name)}`,
    },
    1500
  )
  return rows
    .map(r => ({
      day: r.leaderboard_publish_date,
      rating: Number.isFinite(r.rating) ? r.rating : null,
      rank: Number.isFinite(r.rank) ? Math.round(r.rank) : null,
      votes: Number.isFinite(r.vote_count) ? Math.round(r.vote_count) : null,
    }))
    .filter(r => r.day && r.rating != null)
    .sort((a, b) => a.day.localeCompare(b.day))
}
