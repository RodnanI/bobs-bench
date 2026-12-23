// JSON API. Every mutation checks that it comes from this app (same origin).
import fs from 'node:fs'
import { db, tx, now, getSetting, setSetting } from './db.js'
import { createRouter, readJson, readRaw, sendJson, assertSameOrigin, HttpError, check } from './http.js'
import { storeArtifact, removeArtifact, artifactOut, artifactPath, MAX_ARTIFACT_BYTES, cleanName } from './artifacts.js'
import { requestThumb, thumbsAvailable } from './thumbs.js'
import { broadcast, subscribe } from './events.js'
import {
  catalog,
  catalogRelease,
  searchCatalog,
  ensureFresh,
  runSync,
  syncStatus,
  syncLog,
  metricHistory,
  arenaHistory,
  invalidateCatalog,
  BOARDS,
} from './catalog/index.js'

export const api = createRouter()
const STATUSES = ['ok', 'partial', 'failed']

/* ---------- Shapes ---------- */

const promptOut = p => ({
  id: p.id,
  title: p.title,
  body: p.body,
  category: p.category,
  notes: p.notes,
  pinned: !!p.pinned,
  starter: !!p.starter,
  revision: p.revision,
  createdAt: p.created_at,
  updatedAt: p.updated_at,
})

const modelOut = m => ({
  id: m.id,
  name: m.name,
  creator: m.creator,
  releaseDate: m.release_date,
  releaseKey: m.release_key,
  aaSlug: m.aa_slug,
  arenaName: m.arena_name,
  defaultReasoning: m.default_reasoning,
  notes: m.notes,
  createdAt: m.created_at,
  updatedAt: m.updated_at,
})

function runOut(r, artifacts = []) {
  return {
    id: r.id,
    promptId: r.prompt_id,
    promptRevision: r.prompt_revision,
    modelId: r.model_id,
    reasoning: r.reasoning,
    interface: r.interface,
    durationS: r.duration_s,
    costUsd: r.cost_usd,
    tokensIn: r.tokens_in,
    tokensOut: r.tokens_out,
    attempts: r.attempts,
    score: r.score,
    status: r.status,
    notes: r.notes,
    starred: !!r.starred,
    runAt: r.run_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    artifacts,
  }
}

const getPrompt = id => db.prepare('SELECT * FROM prompts WHERE id = ? AND deleted_at IS NULL').get(id)
const getModel = id => db.prepare('SELECT * FROM models WHERE id = ? AND deleted_at IS NULL').get(id)

function artifactsFor(runIds) {
  const map = new Map()
  if (!runIds.length) return map
  const rows = db
    .prepare(`SELECT * FROM artifacts WHERE run_id IN (${runIds.map(() => '?').join(',')}) ORDER BY is_primary DESC, created_at DESC`)
    .all(...runIds)
  for (const a of rows) {
    if (!map.has(a.run_id)) map.set(a.run_id, [])
    map.get(a.run_id).push(artifactOut(a))
  }
  return map
}

function loadRun(id) {
  const r = db.prepare('SELECT * FROM runs WHERE id = ?').get(id)
  if (!r) return null
  return runOut(r, artifactsFor([id]).get(id) || [])
}

function listRuns() {
  const rows = db
    .prepare(
      `SELECT r.* FROM runs r
       JOIN prompts p ON p.id = r.prompt_id AND p.deleted_at IS NULL
       JOIN models m ON m.id = r.model_id AND m.deleted_at IS NULL
       WHERE r.deleted_at IS NULL ORDER BY r.run_at DESC`
    )
    .all()
  const files = artifactsFor(rows.map(r => r.id))
  return rows.map(r => runOut(r, files.get(r.id) || []))
}

function publicSettings() {
  const key = getSetting('aa.apiKey')
  return {
    aaKeySet: !!key,
    aaKeyHint: key ? '…' + String(key).slice(-4) : '',
    aaAllowPages: getSetting('aa.allowPages', true),
    syncIntervalHours: getSetting('sync.intervalHours', 12),
    interfaces: getSetting('runs.interfaces', null),
  }
}

/* Changes are pushed to every other open tab of the app. */
const changed = (req, type, data) => broadcast(type, data, req.headers['x-bench-client'] || null)

/* ---------- Bootstrap and events ---------- */

api.get('/api/bootstrap', () => ({
  prompts: db.prepare('SELECT * FROM prompts WHERE deleted_at IS NULL ORDER BY updated_at DESC').all().map(promptOut),
  models: db.prepare('SELECT * FROM models WHERE deleted_at IS NULL ORDER BY name').all().map(modelOut),
  runs: listRuns(),
  settings: publicSettings(),
  sync: syncStatus(),
  thumbs: thumbsAvailable(),
}))

api.get('/api/events', (req, res) => {
  subscribe(req, res)
  return undefined
})

/* ---------- Prompts ---------- */

function promptFields(body, partial) {
  const out = {}
  if (!partial || body.title !== undefined) out.title = check.text(body.title, 'Title', { max: 160, required: true }).trim()
  if (!partial || body.body !== undefined) out.body = check.text(body.body, 'Prompt', { max: 200000 })
  if (!partial || body.category !== undefined) out.category = check.text(body.category, 'Category', { max: 40 }).trim()
  if (!partial || body.notes !== undefined) out.notes = check.text(body.notes, 'Notes', { max: 20000 })
  if (!partial || body.pinned !== undefined) out.pinned = check.bool(body.pinned) ? 1 : 0
  return out
}

api.post('/api/prompts', async req => {
  const f = promptFields(await readJson(req), false)
  const at = now()
  const id = tx(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO prompts (title, body, category, notes, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(f.title, f.body, f.category, f.notes, f.pinned, at, at)
    db.prepare('INSERT INTO prompt_revisions (prompt_id, revision, title, body, created_at) VALUES (?, 1, ?, ?, ?)').run(
      lastInsertRowid,
      f.title,
      f.body,
      at
    )
    return Number(lastInsertRowid)
  })
  const prompt = promptOut(getPrompt(id))
  changed(req, 'prompt', prompt)
  return prompt
})

api.patch('/api/prompts/:id', async (req, res, { id }) => {
  const pid = check.id(id)
  const p = getPrompt(pid)
  if (!p) throw new HttpError(404, 'Prompt not found.')
  const f = promptFields(await readJson(req), true)
  // Saving the text it already has is not an edit: no new revision, no new
  // edit time. Line endings from a paste don't count as a change either.
  const lines = text => String(text ?? '').replace(/\r\n?/g, '\n')
  if (f.body !== undefined) f.body = lines(f.body)
  for (const key of Object.keys(f)) if ((key === 'body' ? lines(p.body) : p[key]) === f[key]) delete f[key]
  if (!Object.keys(f).length) return promptOut(p)
  const at = now()
  tx(() => {
    let revision = p.revision
    if (f.body !== undefined) {
      // Results stay tied to the exact text they were made with.
      const used = db
        .prepare('SELECT 1 FROM runs WHERE prompt_id = ? AND prompt_revision = ? AND deleted_at IS NULL LIMIT 1')
        .get(pid, p.revision)
      const before =
        p.revision > 1 && db.prepare('SELECT body FROM prompt_revisions WHERE prompt_id = ? AND revision = ?').get(pid, p.revision - 1)
      // Any result at all, even one in the bin, keeps a revision in place.
      const referenced = () => db.prepare('SELECT 1 FROM runs WHERE prompt_id = ? AND prompt_revision = ? LIMIT 1').get(pid, p.revision)
      if (used) {
        revision = p.revision + 1
        db.prepare(
          `INSERT INTO prompt_revisions (prompt_id, revision, title, body, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(prompt_id, revision) DO UPDATE SET title = excluded.title, body = excluded.body, created_at = excluded.created_at`
        ).run(pid, revision, f.title ?? p.title, f.body, at)
      } else if (before && lines(before.body) === f.body && !referenced()) {
        // The text went back to the previous revision, so the unused newer
        // one was never needed: drop it instead of keeping a duplicate.
        db.prepare('DELETE FROM prompt_revisions WHERE prompt_id = ? AND revision = ?').run(pid, p.revision)
        revision = p.revision - 1
      } else
        db.prepare(
          `INSERT INTO prompt_revisions (prompt_id, revision, title, body, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(prompt_id, revision) DO UPDATE SET title = excluded.title, body = excluded.body`
        ).run(pid, revision, f.title ?? p.title, f.body, at)
    }
    const next = { ...p, ...f, revision, starter: 0 }
    db.prepare(
      'UPDATE prompts SET title = ?, body = ?, category = ?, notes = ?, pinned = ?, revision = ?, starter = ?, updated_at = ? WHERE id = ?'
    ).run(next.title, next.body, next.category, next.notes, next.pinned, revision, f.body !== undefined || f.title !== undefined ? 0 : p.starter, at, pid)
  })
  const prompt = promptOut(getPrompt(pid))
  changed(req, 'prompt', prompt)
  return prompt
})

api.post('/api/prompts/:id/duplicate', async (req, res, { id }) => {
  const p = getPrompt(check.id(id))
  if (!p) throw new HttpError(404, 'Prompt not found.')
  const at = now()
  const title = (p.title + ' copy').slice(0, 160)
  const newId = tx(() => {
    const { lastInsertRowid } = db
      .prepare('INSERT INTO prompts (title, body, category, notes, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
      .run(title, p.body, p.category, p.notes, at, at)
    db.prepare('INSERT INTO prompt_revisions (prompt_id, revision, title, body, created_at) VALUES (?, 1, ?, ?, ?)').run(
      lastInsertRowid,
      title,
      p.body,
      at
    )
    return Number(lastInsertRowid)
  })
  const prompt = promptOut(getPrompt(newId))
  changed(req, 'prompt', prompt)
  return prompt
})

api.get('/api/prompts/:id/revisions', (req, res, { id }) =>
  db
    .prepare('SELECT revision, title, body, created_at FROM prompt_revisions WHERE prompt_id = ? ORDER BY revision DESC')
    .all(check.id(id))
    .map(r => ({ revision: r.revision, title: r.title, body: r.body, createdAt: r.created_at }))
)

api.delete('/api/prompts/:id', (req, res, { id }) => {
  const pid = check.id(id)
  if (!getPrompt(pid)) throw new HttpError(404, 'Prompt not found.')
  db.prepare('UPDATE prompts SET deleted_at = ? WHERE id = ?').run(now(), pid)
  changed(req, 'reload', {})
  return { ok: true }
})

api.post('/api/prompts/:id/restore', (req, res, { id }) => {
  const pid = check.id(id)
  db.prepare('UPDATE prompts SET deleted_at = NULL WHERE id = ?').run(pid)
  const p = getPrompt(pid)
  if (!p) throw new HttpError(404, 'Prompt not found.')
  changed(req, 'reload', {})
  return promptOut(p)
})

/* ---------- Models ---------- */

function modelFields(body, partial) {
  const out = {}
  if (!partial || body.name !== undefined) out.name = check.text(body.name, 'Name', { max: 120, required: true }).trim()
  if (!partial || body.creator !== undefined) out.creator = check.text(body.creator, 'Creator', { max: 80 }).trim()
  if (!partial || body.releaseDate !== undefined) {
    const d = check.text(body.releaseDate, 'Release date', { max: 10 })
    if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new HttpError(400, 'Release date must look like 2026-12-20.')
    out.release_date = d || null
  }
  if (!partial || body.releaseKey !== undefined) out.release_key = check.text(body.releaseKey, 'Release key', { max: 160 }) || null
  if (!partial || body.aaSlug !== undefined) out.aa_slug = check.text(body.aaSlug, 'AA slug', { max: 160 }) || null
  if (!partial || body.arenaName !== undefined) out.arena_name = check.text(body.arenaName, 'Arena name', { max: 160 }) || null
  if (!partial || body.defaultReasoning !== undefined)
    out.default_reasoning = check.text(body.defaultReasoning, 'Reasoning', { max: 40 }).trim()
  if (!partial || body.notes !== undefined) out.notes = check.text(body.notes, 'Notes', { max: 20000 })
  return out
}

api.post('/api/models', async req => {
  const f = modelFields(await readJson(req), false)
  if (f.release_key) {
    const existing = db.prepare('SELECT * FROM models WHERE release_key = ? AND deleted_at IS NULL').get(f.release_key)
    if (existing) return modelOut(existing)
  }
  const at = now()
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO models (name, creator, release_date, release_key, aa_slug, arena_name, default_reasoning, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(f.name, f.creator, f.release_date, f.release_key, f.aa_slug, f.arena_name, f.default_reasoning, f.notes, at, at)
  invalidateCatalog()
  const model = modelOut(getModel(Number(lastInsertRowid)))
  changed(req, 'model', model)
  return model
})

api.patch('/api/models/:id', async (req, res, { id }) => {
  const mid = check.id(id)
  const m = getModel(mid)
  if (!m) throw new HttpError(404, 'Model not found.')
  const f = { ...m, ...modelFields(await readJson(req), true) }
  db.prepare(
    `UPDATE models SET name = ?, creator = ?, release_date = ?, release_key = ?, aa_slug = ?, arena_name = ?,
     default_reasoning = ?, notes = ?, updated_at = ? WHERE id = ?`
  ).run(f.name, f.creator, f.release_date, f.release_key, f.aa_slug, f.arena_name, f.default_reasoning, f.notes, now(), mid)
  invalidateCatalog()
  const model = modelOut(getModel(mid))
  changed(req, 'model', model)
  return model
})

api.delete('/api/models/:id', (req, res, { id }) => {
  const mid = check.id(id)
  if (!getModel(mid)) throw new HttpError(404, 'Model not found.')
  db.prepare('UPDATE models SET deleted_at = ? WHERE id = ?').run(now(), mid)
  invalidateCatalog()
  changed(req, 'reload', {})
  return { ok: true }
})

api.post('/api/models/:id/restore', (req, res, { id }) => {
  const mid = check.id(id)
  db.prepare('UPDATE models SET deleted_at = NULL WHERE id = ?').run(mid)
  invalidateCatalog()
  const m = getModel(mid)
  if (!m) throw new HttpError(404, 'Model not found.')
  changed(req, 'reload', {})
  return modelOut(m)
})

/* ---------- Runs and their files ---------- */

function runFields(body, partial) {
  const out = {}
  const has = k => !partial || body[k] !== undefined
  if (has('promptId')) {
    const p = getPrompt(check.id(body.promptId, 'prompt'))
    if (!p) throw new HttpError(400, 'Choose a prompt.')
    out.prompt_id = p.id
    out.prompt_revision = body.promptRevision != null ? check.number(body.promptRevision, 'Revision', { min: 1, max: p.revision, integer: true, nullable: false }) : p.revision
  }
  if (has('modelId')) {
    const m = getModel(check.id(body.modelId, 'model'))
    if (!m) throw new HttpError(400, 'Choose a model.')
    out.model_id = m.id
  }
  if (has('reasoning')) out.reasoning = check.text(body.reasoning, 'Reasoning', { max: 40 }).trim()
  if (has('interface')) out.interface = check.text(body.interface, 'Interface', { max: 60 }).trim()
  if (has('durationS')) out.duration_s = check.number(body.durationS, 'Time', { min: 0, max: 30 * 86400 })
  if (has('costUsd')) out.cost_usd = check.number(body.costUsd, 'Cost', { min: 0, max: 1e6 })
  if (has('tokensIn')) out.tokens_in = check.number(body.tokensIn, 'Input tokens', { min: 0, max: 1e11, integer: true })
  if (has('tokensOut')) out.tokens_out = check.number(body.tokensOut, 'Output tokens', { min: 0, max: 1e11, integer: true })
  if (has('attempts')) out.attempts = check.number(body.attempts, 'Attempts', { min: 1, max: 1000, integer: true }) ?? 1
  if (has('score')) out.score = check.number(body.score, 'Score', { min: 0, max: 10 })
  if (has('status')) out.status = check.oneOf(body.status, 'Status', STATUSES, 'ok')
  if (has('notes')) out.notes = check.text(body.notes, 'Notes', { max: 20000 })
  if (has('starred')) out.starred = check.bool(body.starred) ? 1 : 0
  if (has('runAt')) out.run_at = check.date(body.runAt, 'Date') ? new Date(body.runAt).toISOString() : now()
  return out
}

function emitRun(req, id) {
  const run = loadRun(id)
  if (run) changed(req, 'run', run)
  return run
}

api.post('/api/runs', async req => {
  const body = await readJson(req, MAX_ARTIFACT_BYTES * 1.4)
  const f = runFields(body, false)
  const at = now()
  const id = Number(
    db
      .prepare(
        `INSERT INTO runs (prompt_id, prompt_revision, model_id, reasoning, interface, duration_s, cost_usd, tokens_in,
         tokens_out, attempts, score, status, notes, starred, run_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        f.prompt_id,
        f.prompt_revision,
        f.model_id,
        f.reasoning,
        f.interface,
        f.duration_s,
        f.cost_usd,
        f.tokens_in,
        f.tokens_out,
        f.attempts,
        f.score,
        f.status,
        f.notes,
        f.starred,
        f.run_at,
        at,
        at
      ).lastInsertRowid
  )
  if (typeof body.html === 'string' && body.html.trim()) {
    const buffer = Buffer.from(body.html, 'utf8')
    if (buffer.length > MAX_ARTIFACT_BYTES) throw new HttpError(413, 'The pasted output is too large.')
    const a = storeArtifact(id, buffer, cleanName(body.filename, 'output.html'), 'text/html')
    if (a.thumb === 'pending') requestThumb(a.id)
  }
  return emitRun(req, id)
})

api.get('/api/runs/:id', (req, res, { id }) => {
  const run = loadRun(check.id(id))
  if (!run) throw new HttpError(404, 'Result not found.')
  return run
})

api.patch('/api/runs/:id', async (req, res, { id }) => {
  const rid = check.id(id)
  const r = db.prepare('SELECT * FROM runs WHERE id = ? AND deleted_at IS NULL').get(rid)
  if (!r) throw new HttpError(404, 'Result not found.')
  const f = { ...r, ...runFields(await readJson(req), true) }
  db.prepare(
    `UPDATE runs SET prompt_id = ?, prompt_revision = ?, model_id = ?, reasoning = ?, interface = ?, duration_s = ?,
     cost_usd = ?, tokens_in = ?, tokens_out = ?, attempts = ?, score = ?, status = ?, notes = ?, starred = ?, run_at = ?,
     updated_at = ? WHERE id = ?`
  ).run(
    f.prompt_id,
    f.prompt_revision,
    f.model_id,
    f.reasoning,
    f.interface,
    f.duration_s,
    f.cost_usd,
    f.tokens_in,
    f.tokens_out,
    f.attempts,
    f.score,
    f.status,
    f.notes,
    f.starred,
    f.run_at,
    now(),
    rid
  )
  return emitRun(req, rid)
})

api.delete('/api/runs/:id', (req, res, { id }) => {
  const rid = check.id(id)
  const r = db.prepare('SELECT id FROM runs WHERE id = ? AND deleted_at IS NULL').get(rid)
  if (!r) throw new HttpError(404, 'Result not found.')
  db.prepare('UPDATE runs SET deleted_at = ? WHERE id = ?').run(now(), rid)
  changed(req, 'run-removed', { id: rid })
  return { ok: true }
})

api.post('/api/runs/:id/restore', (req, res, { id }) => {
  const rid = check.id(id)
  db.prepare('UPDATE runs SET deleted_at = NULL WHERE id = ?').run(rid)
  const run = emitRun(req, rid)
  if (!run) throw new HttpError(404, 'Result not found.')
  return run
})

api.put('/api/runs/:id/artifact', async (req, res, { id }) => {
  if (req.headers['x-bench-upload'] !== '1') throw new HttpError(400, 'Missing upload header.')
  const rid = check.id(id)
  if (!db.prepare('SELECT id FROM runs WHERE id = ? AND deleted_at IS NULL').get(rid)) throw new HttpError(404, 'Result not found.')
  let name = 'output.html'
  try {
    name = decodeURIComponent(String(req.headers['x-filename'] || 'output.html'))
  } catch {}
  const buffer = await readRaw(req, MAX_ARTIFACT_BYTES)
  if (!buffer.length) throw new HttpError(400, 'The file is empty.')
  const url = new URL(req.url, 'http://x')
  const a = storeArtifact(rid, buffer, name, String(req.headers['content-type'] || ''), {
    primary: url.searchParams.get('primary') !== '0',
  })
  if (a.thumb === 'pending') requestThumb(a.id)
  emitRun(req, rid)
  return a
})

api.delete('/api/artifacts/:id', (req, res, { id }) => {
  const runId = removeArtifact(String(id))
  if (!runId) throw new HttpError(404, 'File not found.')
  return emitRun(req, runId) || { ok: true }
})

api.post('/api/artifacts/:id/primary', (req, res, { id }) => {
  const a = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(String(id))
  if (!a) throw new HttpError(404, 'File not found.')
  tx(() => {
    db.prepare('UPDATE artifacts SET is_primary = 0 WHERE run_id = ?').run(a.run_id)
    db.prepare('UPDATE artifacts SET is_primary = 1 WHERE id = ?').run(a.id)
  })
  return emitRun(req, a.run_id)
})

api.post('/api/artifacts/:id/thumb', (req, res, { id }) => {
  const a = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(String(id))
  if (!a) throw new HttpError(404, 'File not found.')
  if (a.mime !== 'text/html') throw new HttpError(400, 'Only HTML outputs get a rendered thumbnail.')
  db.prepare("UPDATE artifacts SET thumb = 'pending' WHERE id = ?").run(a.id)
  requestThumb(a.id)
  return emitRun(req, a.run_id)
})

/* ---------- Catalog ---------- */

const releaseOut = r => ({
  key: r.key,
  name: r.name,
  creator: r.creator,
  releaseDate: r.releaseDate,
  reasoning: r.reasoning,
  openWeights: r.openWeights,
  aaSlug: r.aaSlug,
  aaUrl: r.aaUrl,
  isNew: r.isNew,
  trackedId: r.trackedId,
  sources: r.sources,
  summary: r.summary,
  variants: r.variants.map(v => ({
    id: v.id,
    name: v.name,
    effort: v.effort,
    intelligence: v.intelligence,
    costPerTask: v.costPerTask,
    timePerTask: v.timePerTask,
    speed: v.speed,
    priceBlended: v.priceBlended,
    priceIn: v.priceIn,
    priceOut: v.priceOut,
    deprecated: v.deprecated,
  })),
  arena: Object.fromEntries(
    Object.entries(r.arena).map(([board, list]) => [board, list.map(e => ({ name: e.name, effort: e.effort, rating: e.rating, rank: e.rank, votes: e.votes, published: e.published }))])
  ),
})

api.get('/api/catalog', () => {
  const { list } = catalog()
  // A never-synced catalog fills itself the first time someone looks at it.
  const syncing = !list.length ? ensureFresh('first-run') : false
  return { releases: list.map(releaseOut), sync: syncStatus(), syncing, boards: BOARDS }
})

api.get('/api/catalog/search', req => {
  const url = new URL(req.url, 'http://x')
  const q = check.text(url.searchParams.get('q') || '', 'Query', { max: 120 })
  const limit = check.number(url.searchParams.get('limit') || 12, 'Limit', { min: 1, max: 60, integer: true })
  const syncing = ensureFresh('search')
  return { results: searchCatalog(q, limit).map(releaseOut), sync: syncStatus(), syncing }
})

api.get('/api/catalog/release/:key', (req, res, { key }) => {
  const r = catalogRelease(String(key))
  if (!r) throw new HttpError(404, 'This model is not in the catalog.')
  const subjects = [
    ...r.variants.map(v => 'aa:' + v.id),
    ...Object.entries(r.arena).flatMap(([board, list]) => list.map(e => `arena:${board}:${e.name}`)),
  ]
  return { release: { ...releaseOut(r), variants: r.variants }, history: metricHistory(subjects) }
})

api.get('/api/arena/history', async req => {
  const url = new URL(req.url, 'http://x')
  const board = check.oneOf(url.searchParams.get('board'), 'Board', Object.keys(BOARDS), 'text')
  const name = check.text(url.searchParams.get('name'), 'Name', { max: 160, required: true })
  try {
    return { board, name, points: await arenaHistory(board, name) }
  } catch (err) {
    throw new HttpError(502, 'Arena history is unavailable right now: ' + err.message)
  }
})

api.get('/api/sync', () => ({ ...syncStatus(), log: syncLog() }))

api.post('/api/sync', () => {
  const running = syncStatus().running
  runSync('manual').catch(() => {})
  return { started: !running, ...syncStatus() }
})

/* ---------- Settings ---------- */

api.get('/api/settings', () => publicSettings())

api.patch('/api/settings', async req => {
  const body = await readJson(req)
  if (body.aaApiKey !== undefined) {
    const key = check.text(body.aaApiKey, 'API key', { max: 200 }).trim()
    setSetting('aa.apiKey', key || null)
  }
  if (body.aaAllowPages !== undefined) setSetting('aa.allowPages', check.bool(body.aaAllowPages))
  if (body.syncIntervalHours !== undefined)
    setSetting('sync.intervalHours', check.number(body.syncIntervalHours, 'Interval', { min: 1, max: 24 * 30, nullable: false }))
  if (body.interfaces !== undefined) {
    if (!Array.isArray(body.interfaces) || body.interfaces.length > 40) throw new HttpError(400, 'Interfaces must be a short list.')
    setSetting('runs.interfaces', body.interfaces.map(v => check.text(v, 'Interface', { max: 60 }).trim()).filter(Boolean))
  }
  const settings = publicSettings()
  changed(req, 'settings', settings)
  return settings
})

api.post('/api/settings/test-aa', async req => {
  const body = await readJson(req)
  const key = check.text(body.key, 'API key', { max: 200 }).trim() || getSetting('aa.apiKey')
  if (!key) throw new HttpError(400, 'Enter an API key first.')
  const res = await fetch('https://artificialanalysis.ai/api/v2/language/models/free?page=1', {
    headers: { 'x-api-key': key, accept: 'application/json' },
  }).catch(err => {
    throw new HttpError(502, 'Could not reach Artificial Analysis: ' + err.message)
  })
  if (res.status === 401) throw new HttpError(400, 'Artificial Analysis rejected this key.')
  if (!res.ok) throw new HttpError(502, `Artificial Analysis returned HTTP ${res.status}.`)
  const data = await res.json()
  return {
    ok: true,
    tier: data.tier,
    remaining: res.headers.get('x-ratelimit-remaining'),
    limit: res.headers.get('x-ratelimit-limit'),
  }
})

/* ---------- Backup ---------- */

api.get('/api/export', (req, res) => {
  const url = new URL(req.url, 'http://x')
  const withFiles = url.searchParams.get('files') !== '0'
  const artifacts = db.prepare('SELECT * FROM artifacts').all()
  const data = {
    app: "Bob's Bench",
    version: 1,
    exportedAt: now(),
    prompts: db.prepare('SELECT * FROM prompts WHERE deleted_at IS NULL').all(),
    promptRevisions: db.prepare('SELECT * FROM prompt_revisions').all(),
    models: db.prepare('SELECT * FROM models WHERE deleted_at IS NULL').all(),
    runs: db.prepare('SELECT * FROM runs WHERE deleted_at IS NULL').all(),
    artifacts: artifacts.map(a => ({
      ...a,
      content: withFiles && fs.existsSync(artifactPath(a.id)) ? fs.readFileSync(artifactPath(a.id)).toString('base64') : undefined,
    })),
  }
  const body = JSON.stringify(data)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="bobs-bench-${now().slice(0, 10)}.json"`,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
  return undefined
})

/* Dispatch one API request. */
export async function handleApi(req, res, pathname) {
  const found = api.match(req.method, pathname)
  try {
    if (!found) throw new HttpError(404, 'Not found.')
    if (found === 'method') throw new HttpError(405, 'Method not allowed.')
    if (req.method !== 'GET' && req.method !== 'HEAD') assertSameOrigin(req)
    const result = await found.handler(req, res, found.params)
    if (result !== undefined && !res.headersSent) sendJson(res, 200, result)
  } catch (err) {
    if (res.headersSent) {
      res.end()
      return
    }
    const status = err instanceof HttpError ? err.status : 500
    if (status === 500) console.error(err)
    sendJson(res, status, { error: status === 500 ? 'Something went wrong on the server.' : err.message })
  }
}
