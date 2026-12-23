// SQLite storage (Node's built-in node:sqlite). One file, no native modules.
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { STARTER_PROMPTS } from './seed.js'

export const DATA_DIR = path.resolve(process.env.BENCH_DATA || 'data')
export const ARTIFACT_DIR = path.join(DATA_DIR, 'artifacts')
export const THUMB_DIR = path.join(DATA_DIR, 'thumbs')
for (const dir of [DATA_DIR, ARTIFACT_DIR, THUMB_DIR]) fs.mkdirSync(dir, { recursive: true })

export const db = new DatabaseSync(path.join(DATA_DIR, 'bench.db'))
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;')

const migrations = [
  // 1: core tables
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE prompts (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    starter INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE prompt_revisions (
    prompt_id INTEGER NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (prompt_id, revision)
  );
  CREATE TABLE models (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    creator TEXT NOT NULL DEFAULT '',
    release_date TEXT,
    release_key TEXT,
    aa_slug TEXT,
    arena_name TEXT,
    default_reasoning TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE runs (
    id INTEGER PRIMARY KEY,
    prompt_id INTEGER NOT NULL REFERENCES prompts(id),
    prompt_revision INTEGER NOT NULL DEFAULT 1,
    model_id INTEGER NOT NULL REFERENCES models(id),
    reasoning TEXT NOT NULL DEFAULT '',
    interface TEXT NOT NULL DEFAULT '',
    duration_s REAL,
    cost_usd REAL,
    tokens_in INTEGER,
    tokens_out INTEGER,
    attempts INTEGER NOT NULL DEFAULT 1,
    score REAL,
    status TEXT NOT NULL DEFAULT 'ok',
    notes TEXT NOT NULL DEFAULT '',
    starred INTEGER NOT NULL DEFAULT 0,
    run_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX runs_prompt ON runs(prompt_id);
  CREATE INDEX runs_model ON runs(model_id);
  CREATE TABLE artifacts (
    id TEXT PRIMARY KEY,
    run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 1,
    thumb TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX artifacts_run ON artifacts(run_id);
  CREATE TABLE aa_models (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    short_name TEXT,
    base_name TEXT NOT NULL,
    release_key TEXT NOT NULL,
    release_slug TEXT,
    effort TEXT NOT NULL DEFAULT '',
    creator TEXT NOT NULL DEFAULT '',
    creator_color TEXT,
    release_date TEXT,
    reasoning INTEGER,
    open_weights INTEGER,
    deprecated INTEGER NOT NULL DEFAULT 0,
    context_window INTEGER,
    parameters REAL,
    intelligence REAL,
    cost_per_task REAL,
    time_per_task REAL,
    price_in REAL,
    price_out REAL,
    price_cache REAL,
    price_blended REAL,
    speed REAL,
    ttft REAL,
    ttfat REAL,
    capabilities TEXT,
    scores TEXT,
    source TEXT NOT NULL,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL
  );
  CREATE INDEX aa_release ON aa_models(release_key);
  CREATE TABLE arena_entries (
    board TEXT NOT NULL,
    name TEXT NOT NULL,
    release_key TEXT NOT NULL,
    effort TEXT NOT NULL DEFAULT '',
    organization TEXT,
    license TEXT,
    rating REAL,
    rating_lower REAL,
    rating_upper REAL,
    votes INTEGER,
    rank INTEGER,
    published TEXT,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    PRIMARY KEY (board, name)
  );
  CREATE INDEX arena_release ON arena_entries(release_key);
  CREATE TABLE metric_history (
    subject TEXT NOT NULL,
    metric TEXT NOT NULL,
    day TEXT NOT NULL,
    value REAL NOT NULL,
    PRIMARY KEY (subject, metric, day)
  );
  CREATE TABLE arena_history (
    board TEXT NOT NULL,
    name TEXT NOT NULL,
    day TEXT NOT NULL,
    rating REAL,
    rank INTEGER,
    votes INTEGER,
    PRIMARY KEY (board, name, day)
  );
  CREATE TABLE sync_log (
    id INTEGER PRIMARY KEY,
    trigger TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL DEFAULT 'running',
    aa_mode TEXT,
    aa_count INTEGER,
    arena_count INTEGER,
    added INTEGER,
    message TEXT,
    new_keys TEXT
  );
  `,
]

function migrate() {
  const version = db.prepare('PRAGMA user_version').get().user_version
  for (let v = version; v < migrations.length; v++) {
    tx(() => {
      db.exec(migrations[v])
      db.exec(`PRAGMA user_version = ${v + 1}`)
    })
  }
  if (version === 0) seed()
}

export function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

export const now = () => new Date().toISOString()

function seed() {
  const insert = db.prepare(
    `INSERT INTO prompts (title, body, category, pinned, starter, created_at, updated_at)
     VALUES (?, ?, ?, ?, 1, ?, ?)`
  )
  const revision = db.prepare(
    'INSERT INTO prompt_revisions (prompt_id, revision, title, body, created_at) VALUES (?, 1, ?, ?, ?)'
  )
  tx(() => {
    STARTER_PROMPTS.forEach((p, i) => {
      const at = new Date(Date.now() - (STARTER_PROMPTS.length - i) * 60000).toISOString()
      const { lastInsertRowid } = insert.run(p.title, p.body, p.category, i < 2 ? 1 : 0, at, at)
      revision.run(lastInsertRowid, p.title, p.body, at)
    })
  })
}

/* Settings are small JSON values keyed by name. */
export function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  if (!row) return fallback
  try {
    return JSON.parse(row.value)
  } catch {
    return fallback
  }
}
export function setSetting(key, value) {
  if (value === null || value === undefined) db.prepare('DELETE FROM settings WHERE key = ?').run(key)
  else
    db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run(key, JSON.stringify(value))
}

migrate()
