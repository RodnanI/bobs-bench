// Uploaded outputs live on disk under generated ids. The original file name
// is metadata only and never touches a path.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { db, tx, now, ARTIFACT_DIR, THUMB_DIR } from './db.js'

export const MAX_ARTIFACT_BYTES = 40 * 1048576

const types = {
  html: 'text/html',
  htm: 'text/html',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
  js: 'text/plain',
  css: 'text/plain',
  py: 'text/plain',
  zip: 'application/zip',
}

export function mimeFor(filename, declared = '') {
  const ext = path.extname(filename).slice(1).toLowerCase()
  if (types[ext]) return types[ext]
  if (/^(text\/html|image\/(png|jpeg|webp|gif|svg\+xml|avif)|video\/(mp4|webm))$/.test(declared)) return declared
  return 'application/octet-stream'
}

export function cleanName(name, fallback = 'output.html') {
  const v = String(name || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 140)
  return v || fallback
}

export const artifactPath = id => path.join(ARTIFACT_DIR, id)
export const thumbPath = id => path.join(THUMB_DIR, id + '.webp')
export const validId = id => /^[A-Za-z0-9_-]{12,40}$/.test(id)

export function storeArtifact(runId, buffer, filename, declaredType, { primary = true } = {}) {
  const id = crypto.randomBytes(12).toString('base64url')
  const name = cleanName(filename)
  const mime = mimeFor(name, declaredType)
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
  fs.writeFileSync(artifactPath(id), buffer)
  const at = now()
  tx(() => {
    if (primary) db.prepare('UPDATE artifacts SET is_primary = 0 WHERE run_id = ?').run(runId)
    db.prepare(
      `INSERT INTO artifacts (id, run_id, filename, mime, size, sha256, is_primary, thumb, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, runId, name, mime, buffer.length, sha256, primary ? 1 : 0, mime === 'text/html' ? 'pending' : null, at)
    db.prepare('UPDATE runs SET updated_at = ? WHERE id = ?').run(at, runId)
  })
  return getArtifact(id)
}

export function getArtifact(id) {
  const a = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id)
  return a ? artifactOut(a) : null
}

export function artifactOut(a) {
  return {
    id: a.id,
    runId: a.run_id,
    filename: a.filename,
    mime: a.mime,
    size: a.size,
    sha256: a.sha256,
    primary: !!a.is_primary,
    thumb: a.thumb,
    createdAt: a.created_at,
  }
}

export function removeArtifact(id) {
  const a = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id)
  if (!a) return null
  tx(() => {
    db.prepare('DELETE FROM artifacts WHERE id = ?').run(id)
    if (a.is_primary) {
      const next = db.prepare('SELECT id FROM artifacts WHERE run_id = ? ORDER BY created_at DESC LIMIT 1').get(a.run_id)
      if (next) db.prepare('UPDATE artifacts SET is_primary = 1 WHERE id = ?').run(next.id)
    }
  })
  for (const file of [artifactPath(id), thumbPath(id)]) fs.rm(file, { force: true }, () => {})
  return a.run_id
}
