// The model catalog: Artificial Analysis variants and Arena leaderboard
// entries, grouped into releases. Synced on demand (when someone searches and
// the data is stale, or when asked), never on page load.
import { db, tx, now, getSetting, setSetting } from '../db.js'
import { fetchArtificialAnalysis, aaModelUrl } from './aa.js'
import { fetchArena, fetchArenaHistory, BOARDS } from './arena.js'
import { EFFORTS, parseName, releaseKey } from './names.js'

let emit = () => {}
export function onCatalogEvent(fn) {
  emit = fn
}

const json = v => (v == null ? null : JSON.stringify(v))
const parse = v => {
  if (!v) return null
  try {
    return JSON.parse(v)
  } catch {
    return null
  }
}
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10)

/* ---------- Writing ---------- */

const upsertAA = db.prepare(`
  INSERT INTO aa_models (id, name, short_name, base_name, release_key, release_slug, effort, creator, creator_color,
    release_date, reasoning, open_weights, deprecated, context_window, parameters, intelligence, cost_per_task,
    time_per_task, price_in, price_out, price_cache, price_blended, speed, ttft, ttfat, capabilities, scores, source,
    first_seen, last_seen)
  VALUES ($id, $name, $short, $base, $key, $slug, $effort, $creator, $color, $date, $reasoning, $open, $deprecated,
    $context, $params, $intel, $cost, $time, $pin, $pout, $pcache, $pblend, $speed, $ttft, $ttfat, $caps, $scores,
    $source, $now, $now)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, short_name = excluded.short_name, base_name = excluded.base_name,
    release_key = excluded.release_key, release_slug = COALESCE(excluded.release_slug, release_slug),
    effort = excluded.effort, creator = excluded.creator, creator_color = COALESCE(excluded.creator_color, creator_color),
    release_date = COALESCE(excluded.release_date, release_date),
    reasoning = COALESCE(excluded.reasoning, reasoning), open_weights = COALESCE(excluded.open_weights, open_weights),
    deprecated = excluded.deprecated, context_window = COALESCE(excluded.context_window, context_window),
    parameters = COALESCE(excluded.parameters, parameters), intelligence = excluded.intelligence,
    cost_per_task = excluded.cost_per_task, time_per_task = COALESCE(excluded.time_per_task, time_per_task),
    price_in = excluded.price_in, price_out = excluded.price_out, price_cache = excluded.price_cache,
    price_blended = COALESCE(excluded.price_blended, price_blended), speed = excluded.speed, ttft = excluded.ttft,
    ttfat = excluded.ttfat, capabilities = COALESCE(excluded.capabilities, capabilities),
    scores = COALESCE(excluded.scores, scores), source = excluded.source, last_seen = excluded.last_seen
`)

const upsertArena = db.prepare(`
  INSERT INTO arena_entries (board, name, release_key, effort, organization, license, rating, rating_lower,
    rating_upper, votes, rank, published, first_seen, last_seen)
  VALUES ($board, $name, $key, $effort, $org, $license, $rating, $lower, $upper, $votes, $rank, $published, $now, $now)
  ON CONFLICT(board, name) DO UPDATE SET
    release_key = excluded.release_key, effort = excluded.effort, organization = excluded.organization,
    license = excluded.license, rating = excluded.rating, rating_lower = excluded.rating_lower,
    rating_upper = excluded.rating_upper, votes = excluded.votes, rank = excluded.rank,
    published = excluded.published, last_seen = excluded.last_seen
`)

const recordMetric = db.prepare(
  'INSERT INTO metric_history (subject, metric, day, value) VALUES (?, ?, ?, ?) ON CONFLICT(subject, metric, day) DO UPDATE SET value = excluded.value'
)

function saveAA(models, mode, at) {
  const known = new Set(db.prepare('SELECT id FROM aa_models').all().map(r => r.id))
  const added = []
  const today = day()
  tx(() => {
    for (const m of models) {
      if (!m.id || !m.name) continue
      if (!known.has(m.id)) added.push(m.name)
      upsertAA.run({
        $id: m.id,
        $name: m.name,
        $short: m.shortName,
        $base: m.base,
        $key: m.releaseKey,
        $slug: m.releaseSlug,
        $effort: m.effort || '',
        $creator: m.creator || '',
        $color: m.creatorColor,
        $date: m.releaseDate,
        $reasoning: m.reasoning,
        $open: m.openWeights,
        $deprecated: m.deprecated || 0,
        $context: m.contextWindow,
        $params: m.parameters,
        $intel: m.intelligence,
        $cost: m.costPerTask,
        $time: m.timePerTask,
        $pin: m.priceIn,
        $pout: m.priceOut,
        $pcache: m.priceCache,
        $pblend: m.priceBlended,
        $speed: m.speed,
        $ttft: m.ttft,
        $ttfat: m.ttfat,
        $caps: json(m.capabilities),
        $scores: json(m.scores),
        $source: mode,
        $now: at,
      })
      const subject = 'aa:' + m.id
      for (const [metric, value] of [
        ['intelligence', m.intelligence],
        ['cost_per_task', m.costPerTask],
        ['price_blended', m.priceBlended],
        ['speed', m.speed],
      ])
        if (value != null) recordMetric.run(subject, metric, today, value)
    }
  })
  return added
}

function saveArena(entries, at) {
  const known = new Set(db.prepare("SELECT board || '|' || name AS k FROM arena_entries").all().map(r => r.k))
  const added = []
  const today = day()
  tx(() => {
    for (const e of entries) {
      if (!known.has(e.board + '|' + e.name) && (e.board === 'text' || e.board === 'webdev')) added.push(e.name)
      upsertArena.run({
        $board: e.board,
        $name: e.name,
        $key: e.releaseKey,
        $effort: e.effort || '',
        $org: e.organization,
        $license: e.license,
        $rating: e.rating,
        $lower: e.ratingLower,
        $upper: e.ratingUpper,
        $votes: e.votes,
        $rank: e.rank,
        $published: e.published,
        $now: at,
      })
      if (e.rating != null) recordMetric.run(`arena:${e.board}:${e.name}`, 'rating', today, e.rating)
    }
  })
  return added
}

/* ---------- Reading ---------- */

let cache = null
const effortRank = e => (e ? EFFORTS.indexOf(e) : -1)

function variantOut(v) {
  return {
    id: v.id,
    name: v.name,
    shortName: v.short_name,
    effort: v.effort,
    reasoning: v.reasoning,
    releaseDate: v.release_date,
    intelligence: v.intelligence,
    costPerTask: v.cost_per_task,
    timePerTask: v.time_per_task,
    priceIn: v.price_in,
    priceOut: v.price_out,
    priceCache: v.price_cache,
    priceBlended: v.price_blended,
    speed: v.speed,
    ttft: v.ttft,
    ttfat: v.ttfat,
    contextWindow: v.context_window,
    parameters: v.parameters,
    capabilities: parse(v.capabilities),
    deprecated: !!v.deprecated,
    firstSeen: v.first_seen,
  }
}

function entryOut(e) {
  return {
    name: e.name,
    effort: e.effort,
    rating: e.rating,
    lower: e.rating_lower,
    upper: e.rating_upper,
    votes: e.votes,
    rank: e.rank,
    published: e.published,
    firstSeen: e.first_seen,
  }
}

function buildCatalog() {
  const releases = new Map()
  const start = (key, base) => {
    let r = releases.get(key)
    if (!r) {
      r = {
        key,
        name: base,
        creator: '',
        creatorColor: null,
        releaseDate: null,
        aaSlug: null,
        reasoning: false,
        openWeights: null,
        variants: [],
        arena: {},
        firstSeen: null,
      }
      releases.set(key, r)
    }
    return r
  }
  const earliest = (a, b) => (!a ? b : !b ? a : a < b ? a : b)
  for (const v of db.prepare('SELECT * FROM aa_models').all()) {
    const r = start(v.release_key, v.base_name)
    r.name = v.base_name
    r.creator ||= v.creator
    r.creatorColor ||= v.creator_color
    r.aaSlug ||= v.release_slug
    r.releaseDate = earliest(r.releaseDate, v.release_date)
    r.reasoning ||= v.reasoning === 1
    if (v.open_weights != null) r.openWeights = !!v.open_weights
    r.firstSeen = earliest(r.firstSeen, v.first_seen)
    r.variants.push(variantOut(v))
  }
  // Arena spells a few names differently: a creator prefix ("Hy4" for
  // "Tencent Hy4") or a full date suffix ("…-20261214" for "… 1214").
  const aliases = new Map()
  for (const r of releases.values()) {
    const creator = releaseKey(r.creator)
    if (creator && r.key.startsWith(creator) && r.key.length > creator.length + 1)
      aliases.set(r.key.slice(creator.length), r.key)
  }
  const resolve = key => {
    if (releases.has(key)) return key
    if (aliases.has(key)) return aliases.get(key)
    const dated = key.match(/^(.*?)(20\d{2})(\d{4})$/)
    if (dated) {
      for (const k of [dated[1] + dated[3], dated[1]]) {
        if (releases.get(k)?.variants.length) return k
        if (aliases.has(k)) return aliases.get(k)
      }
    }
    return key
  }
  for (const e of db.prepare('SELECT * FROM arena_entries').all()) {
    const r = start(resolve(e.release_key), parseName(e.name).base)
    r.creator ||= e.organization || ''
    if (r.openWeights == null && e.license) r.openWeights = !/proprietary/i.test(e.license)
    if (!r.variants.length) r.firstSeen = earliest(r.firstSeen, e.first_seen)
    ;(r.arena[e.board] ||= []).push(entryOut(e))
  }
  const tracked = new Map(
    db
      .prepare('SELECT id, release_key FROM models WHERE deleted_at IS NULL AND release_key IS NOT NULL')
      .all()
      .map(m => [m.release_key, m.id])
  )
  const since = getSetting('catalog.initialized_at')
  const fresh = Date.now() - 14 * 86400000
  const list = []
  for (const r of releases.values()) {
    r.variants.sort((a, b) => effortRank(b.effort) - effortRank(a.effort) || (b.intelligence ?? -1) - (a.intelligence ?? -1))
    for (const board of Object.keys(r.arena)) r.arena[board].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    const scored = r.variants.filter(v => v.intelligence != null)
    const best = scored.sort((a, b) => b.intelligence - a.intelligence)[0] || r.variants[0] || null
    const top = board => r.arena[board]?.[0] || null
    const pick = k => r.variants.find(v => v[k] != null)?.[k] ?? null
    r.summary = {
      bestVariant: best?.id || null,
      effort: best?.effort || '',
      intelligence: best?.intelligence ?? null,
      costPerTask: best?.costPerTask ?? null,
      timePerTask: best?.timePerTask ?? null,
      speed: best?.speed ?? pick('speed'),
      priceIn: pick('priceIn'),
      priceOut: pick('priceOut'),
      priceBlended: pick('priceBlended'),
      contextWindow: Math.max(0, ...r.variants.map(v => v.contextWindow || 0)) || null,
      arenaText: top('text')?.rating ?? null,
      arenaTextRank: top('text')?.rank ?? null,
      arenaWebdev: top('webdev')?.rating ?? null,
      arenaWebdevRank: top('webdev')?.rank ?? null,
      arenaHtml: top('html')?.rating ?? null,
      arenaHtmlRank: top('html')?.rank ?? null,
      arenaVision: top('vision')?.rating ?? null,
    }
    r.aaUrl = r.aaSlug ? aaModelUrl(r.aaSlug) : null
    r.trackedId = tracked.get(r.key) || null
    r.isNew = !!(since && r.firstSeen && r.firstSeen > since && Date.parse(r.firstSeen) > fresh)
    r.sources = [r.variants.length ? 'aa' : null, Object.keys(r.arena).length ? 'arena' : null].filter(Boolean)
    list.push(r)
  }
  list.sort(
    (a, b) =>
      (b.summary.intelligence ?? -1) - (a.summary.intelligence ?? -1) ||
      (b.summary.arenaText ?? 0) - (a.summary.arenaText ?? 0)
  )
  cache = { list, byKey: new Map(list.map(r => [r.key, r])) }
  return cache
}

export function invalidateCatalog() {
  cache = null
}
export function catalog() {
  return cache || buildCatalog()
}
export function catalogRelease(key) {
  return catalog().byKey.get(key) || null
}

/* Every word of the query has to appear in the name (or, ranked lower, in the
   maker's name or another source's name for the model). A name that starts
   with the word ranks first, then one with a word that starts with it, then
   a match inside a word. Letters scattered through a name ("astra" in
   "Llama 2 70B SteerLM Chat") no longer count. */
const wordStart = (text, word) => {
  let at = text.indexOf(word)
  while (at > 0 && /[a-z0-9]/.test(text[at - 1])) at = text.indexOf(word, at + 1)
  return at >= 0
}
function rank(r, words) {
  const name = r.name.toLowerCase()
  const extra = [r.creator, ...r.variants.map(v => v.name), ...Object.values(r.arena).flat().map(e => e.name)]
    .join(' ')
    .toLowerCase()
  const compact = releaseKey(r.name)
  let cost = 0
  for (const word of words) {
    if (!word) continue
    const w = releaseKey(word) || word
    if (name === word || compact === w) cost -= 40
    else if (name.startsWith(word) || compact.startsWith(w)) cost -= 18
    else if (wordStart(name, word)) cost -= 12
    else if (name.includes(word)) cost += 4 + name.indexOf(word) * 0.2
    else if (w.length > 1 && compact.includes(w)) cost += 6
    else if (extra.includes(word)) cost += 10
    else return Infinity
  }
  // Prefer current, tracked and highly rated releases among equals.
  cost -= (r.summary.intelligence ?? 0) / 40 + (r.trackedId ? 2 : 0)
  if (r.releaseDate) cost -= Math.max(0, 3 - (Date.now() - Date.parse(r.releaseDate)) / (120 * 86400000))
  return cost
}

export function searchCatalog(q, limit = 12) {
  const { list } = catalog()
  const words = String(q || '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length)
    return [...list]
      .sort((a, b) => (b.releaseDate || '').localeCompare(a.releaseDate || '') || (b.summary.intelligence ?? -1) - (a.summary.intelligence ?? -1))
      .slice(0, limit)
  return list
    .map(r => [r, rank(r, words)])
    .filter(([, c]) => Number.isFinite(c))
    .sort((a, b) => a[1] - b[1])
    .slice(0, limit)
    .map(([r]) => r)
}

export function metricHistory(subjects) {
  if (!subjects.length) return []
  const marks = subjects.map(() => '?').join(',')
  return db
    .prepare(`SELECT subject, metric, day, value FROM metric_history WHERE subject IN (${marks}) ORDER BY day`)
    .all(...subjects)
}

/* ---------- Sync ---------- */

// steps reports progress for the first-load screen: Artificial Analysis as one
// step, Arena board by board.
const status = { running: false, phase: null, startedAt: null, steps: null }
let inflight = null

export function syncStatus() {
  const last = db.prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT 1').get() || null
  const ok = db.prepare("SELECT finished_at FROM sync_log WHERE status IN ('ok','partial') ORDER BY id DESC LIMIT 1").get()
  const counts = db.prepare('SELECT (SELECT COUNT(*) FROM aa_models) AS aa, (SELECT COUNT(*) FROM arena_entries) AS arena').get()
  return {
    ...status,
    lastSuccessAt: ok?.finished_at || null,
    last: last && {
      id: last.id,
      trigger: last.trigger,
      startedAt: last.started_at,
      finishedAt: last.finished_at,
      status: last.status,
      aaMode: last.aa_mode,
      aaCount: last.aa_count,
      arenaCount: last.arena_count,
      added: last.added,
      message: last.message,
      newModels: parse(last.new_keys) || [],
    },
    counts: { ...counts, releases: catalog().list.length },
    hasKey: !!getSetting('aa.apiKey'),
  }
}

export function syncLog(limit = 12) {
  return db
    .prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT ?')
    .all(limit)
    .map(r => ({ ...r, new_keys: parse(r.new_keys) || [] }))
}

export function runSync(trigger = 'manual') {
  if (inflight) return inflight
  inflight = (async () => {
    status.running = true
    status.startedAt = now()
    status.phase = 'Artificial Analysis'
    status.steps = {
      aa: { state: 'running', count: null },
      arena: { state: 'running', boards: 0, total: Object.keys(BOARDS).length, count: 0, failed: [] },
    }
    const { lastInsertRowid: logId } = db
      .prepare('INSERT INTO sync_log (trigger, started_at) VALUES (?, ?)')
      .run(trigger, status.startedAt)
    emit('sync', syncStatus())
    // Kept per source so the log reads Artificial Analysis first, whichever lands first.
    const found = { aa: [], arena: [] }
    const issues = { aa: [], arena: [] }
    let aaMode = null
    let aaCount = null
    let arenaCount = null
    const at = now()
    // Both sources load at once. Each one is saved and published as soon as it
    // lands, so a first load shows rows while Arena is still on its way.
    const publish = changed => {
      if (changed) invalidateCatalog()
      emit('sync', syncStatus())
      if (changed) emit('catalog', { releases: catalog().list.length, partial: true })
    }
    const aaJob = (async () => {
      try {
        const apiKey = getSetting('aa.apiKey')
        const allowPages = getSetting('aa.allowPages', true)
        const aa = await fetchArtificialAnalysis({ apiKey, allowPages })
        aaMode = aa.mode
        aaCount = aa.models.length
        found.aa.push(...saveAA(aa.models, aa.mode, at))
        status.steps.aa = { state: 'done', count: aaCount }
      } catch (err) {
        issues.aa.push('Artificial Analysis: ' + err.message)
        status.steps.aa = { state: 'failed', count: null }
      }
      if (status.steps.arena.state === 'running') status.phase = 'Arena'
      publish(aaCount != null)
    })()
    const arenaJob = (async () => {
      const step = status.steps.arena
      try {
        const arena = await fetchArena({
          onBoard: ({ entries, error, done, label }) => {
            step.boards = done
            if (error) step.failed.push(label)
            if (entries.length) {
              found.arena.push(...saveArena(entries, at))
              step.count += entries.length
            }
            publish(entries.length > 0)
          },
        })
        arenaCount = arena.entries.length
        issues.arena.push(...arena.errors.map(e => 'Arena ' + e))
      } catch (err) {
        issues.arena.push('Arena: ' + err.message)
      }
      step.state = arenaCount == null ? 'failed' : step.failed.length ? 'partial' : 'done'
      if (status.steps.aa.state === 'running') status.phase = 'Artificial Analysis'
    })()
    await Promise.all([aaJob, arenaJob])
    const problems = [...issues.aa, ...issues.arena]
    const added = [...found.aa, ...found.arena]
    const failed = aaCount == null && arenaCount == null
    if (!failed && !getSetting('catalog.initialized_at')) setSetting('catalog.initialized_at', at)
    const firstSync = getSetting('catalog.initialized_at') === at
    const unique = [...new Set(added)]
    db.prepare(
      `UPDATE sync_log SET finished_at = ?, status = ?, aa_mode = ?, aa_count = ?, arena_count = ?, added = ?, message = ?, new_keys = ? WHERE id = ?`
    ).run(
      now(),
      failed ? 'failed' : problems.length ? 'partial' : 'ok',
      aaMode,
      aaCount,
      arenaCount,
      firstSync ? 0 : unique.length,
      problems.join('\n') || null,
      json(firstSync ? [] : unique.slice(0, 40)),
      logId
    )
    invalidateCatalog()
    status.running = false
    status.phase = null
    const result = syncStatus()
    emit('sync', result)
    emit('catalog', { releases: result.counts.releases })
    return result
  })().finally(() => {
    inflight = null
    status.running = false
  })
  return inflight
}

/* Start a background sync when the catalog is older than the configured interval. */
export function ensureFresh(trigger = 'search') {
  if (inflight) return true
  const hours = Number(getSetting('sync.intervalHours', 12)) || 12
  const last = db.prepare('SELECT started_at, status FROM sync_log ORDER BY id DESC LIMIT 1').get()
  const ok = db.prepare("SELECT finished_at FROM sync_log WHERE status IN ('ok','partial') ORDER BY id DESC LIMIT 1").get()
  const age = ok ? Date.now() - Date.parse(ok.finished_at) : Infinity
  // After a failure, wait 10 minutes before trying again on our own.
  const recentFailure = last && last.status === 'failed' && Date.now() - Date.parse(last.started_at) < 600000
  if (age > hours * 3600000 && !recentFailure) {
    runSync(trigger).catch(() => {})
    return true
  }
  return false
}

/* ---------- Arena history, cached for a day ---------- */

export async function arenaHistory(board, name) {
  if (!BOARDS[board]) throw new Error('Unknown Arena board.')
  const key = `arena.history.${board}.${name}`
  const fetched = getSetting(key)
  const rows = () =>
    db.prepare('SELECT day, rating, rank, votes FROM arena_history WHERE board = ? AND name = ? ORDER BY day').all(board, name)
  if (fetched && Date.now() - Date.parse(fetched) < 86400000) return rows()
  try {
    const history = await fetchArenaHistory(board, name)
    const insert = db.prepare(
      'INSERT INTO arena_history (board, name, day, rating, rank, votes) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(board, name, day) DO UPDATE SET rating = excluded.rating, rank = excluded.rank, votes = excluded.votes'
    )
    tx(() => {
      for (const h of history) insert.run(board, name, h.day, h.rating, h.rank, h.votes)
    })
    setSetting(key, now())
  } catch (err) {
    const cached = rows()
    if (cached.length) return cached
    throw err
  }
  return rows()
}

export { BOARDS }
