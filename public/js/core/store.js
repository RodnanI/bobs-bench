// Client data: one bootstrap request, then small mutations. Server-sent
// events keep other tabs in step.
import { rndId } from './util.js'

const clientId = rndId()
const listeners = new Map()

export const store = {
  prompts: new Map(),
  models: new Map(),
  runs: new Map(),
  settings: {},
  sync: {},
  thumbs: false,
  catalog: null,
  ready: false,
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set())
    listeners.get(type).add(fn)
    return () => listeners.get(type).delete(fn)
  },
  emit(type, detail) {
    for (const fn of listeners.get(type) || []) {
      try {
        fn(detail)
      } catch (err) {
        console.error(err)
      }
    }
    for (const fn of listeners.get('*') || []) fn(type, detail)
  },
}

export class ApiError extends Error {}

export async function request(method, path, body, headers = {}) {
  let res
  try {
    res = await fetch(path, {
      method,
      headers: {
        'x-bench-client': clientId,
        ...(body !== undefined && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('The server is not reachable. Is Bob’s Bench still running?')
  }
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {}
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status}).`)
  return data
}

export const api = {
  get: path => request('GET', path),
  post: (path, body = {}) => request('POST', path, body),
  patch: (path, body) => request('PATCH', path, body),
  del: path => request('DELETE', path),
  upload: (runId, file, name = file.name) =>
    request('PUT', `/api/runs/${runId}/artifact`, file, {
      'x-bench-upload': '1',
      'x-filename': encodeURIComponent(name || 'output.html'),
      'content-type': file.type || 'application/octet-stream',
    }),
}

/* ---------- Bootstrap ---------- */

function fill(data) {
  store.prompts = new Map(data.prompts.map(p => [p.id, p]))
  store.models = new Map(data.models.map(m => [m.id, m]))
  store.runs = new Map(data.runs.map(r => [r.id, r]))
  store.settings = data.settings
  store.sync = data.sync
  store.thumbs = data.thumbs
}

export async function boot() {
  fill(await api.get('/api/bootstrap'))
  store.ready = true
  listen()
}

export async function reload() {
  fill(await api.get('/api/bootstrap'))
  store.emit('prompts')
  store.emit('models')
  store.emit('runs')
}

let source
function listen() {
  if (!window.EventSource) return
  connect()
  // A page kept in the back/forward cache must not hold its stream open: the
  // browser allows six connections per host, so a seventh tab or a few
  // back-and-forth visits would leave every request queued.
  addEventListener('pagehide', () => {
    source?.close()
    source = null
  })
  addEventListener('pageshow', e => {
    if (!e.persisted || source) return
    connect()
    reload().catch(() => {})
  })
}
function connect() {
  source = new EventSource('/api/events?client=' + clientId)
  const on = (type, fn) => source.addEventListener(type, e => fn(JSON.parse(e.data)))
  on('prompt', p => {
    store.prompts.set(p.id, p)
    store.emit('prompts', { id: p.id, remote: true })
  })
  on('model', m => {
    store.models.set(m.id, m)
    store.catalog = null
    store.emit('models', { id: m.id, remote: true })
  })
  on('run', r => {
    store.runs.set(r.id, r)
    store.emit('runs', { id: r.id, remote: true })
  })
  on('run-removed', ({ id }) => {
    store.runs.delete(id)
    store.emit('runs', { id, removed: true, remote: true })
  })
  on('reload', () => reload())
  on('settings', s => {
    store.settings = s
    store.emit('settings')
  })
  on('sync', s => {
    store.sync = s
    store.emit('sync', s)
  })
  on('catalog', () => {
    store.catalog = null
    store.emit('catalog')
  })
  on('thumb', ({ runId, artifactId, thumb }) => {
    const run = store.runs.get(runId)
    const a = run?.artifacts.find(x => x.id === artifactId)
    if (!a) return
    a.thumb = thumb
    a.thumbAt = Date.now()
    store.emit('thumb', { runId, artifactId, thumb })
  })
}

/* ---------- Queries ---------- */

export const promptList = () =>
  [...store.prompts.values()].sort((a, b) => b.pinned - a.pinned || b.updatedAt.localeCompare(a.updatedAt))
export const modelList = () => [...store.models.values()].sort((a, b) => a.name.localeCompare(b.name))
export const runList = () => [...store.runs.values()].sort((a, b) => b.runAt.localeCompare(a.runAt))
export const runsOf = ({ promptId, modelId } = {}) =>
  runList().filter(r => (promptId == null || r.promptId === promptId) && (modelId == null || r.modelId === modelId))
export const primary = run => run?.artifacts?.find(a => a.primary) || run?.artifacts?.[0] || null
export const thumbUrl = a => (a && a.thumb === 'ok' ? `/t/${a.id}${a.thumbAt ? '?v=' + a.thumbAt : ''}` : null)
export const artifactUrl = a => (a ? `/a/${a.id}` : null)

/* ---------- Mutations ---------- */

export async function savePrompt(id, fields) {
  const p = id ? await api.patch(`/api/prompts/${id}`, fields) : await api.post('/api/prompts', fields)
  store.prompts.set(p.id, p)
  store.emit('prompts', { id: p.id })
  return p
}
export async function removePrompt(id) {
  await api.del(`/api/prompts/${id}`)
  const p = store.prompts.get(id)
  store.prompts.delete(id)
  const runs = runsOf({ promptId: id })
  for (const r of runs) store.runs.delete(r.id)
  store.emit('prompts', { id, removed: true })
  store.emit('runs')
  return async () => {
    await api.post(`/api/prompts/${id}/restore`)
    await reload()
    return p
  }
}
export async function saveModel(id, fields) {
  const m = id ? await api.patch(`/api/models/${id}`, fields) : await api.post('/api/models', fields)
  store.models.set(m.id, m)
  store.catalog = null
  store.emit('models', { id: m.id })
  return m
}
export async function removeModel(id) {
  await api.del(`/api/models/${id}`)
  store.models.delete(id)
  for (const r of runsOf({ modelId: id })) store.runs.delete(r.id)
  store.catalog = null
  store.emit('models', { id, removed: true })
  store.emit('runs')
  return async () => {
    await api.post(`/api/models/${id}/restore`)
    await reload()
  }
}
export async function saveRun(id, fields) {
  const r = id ? await api.patch(`/api/runs/${id}`, fields) : await api.post('/api/runs', fields)
  store.runs.set(r.id, r)
  store.emit('runs', { id: r.id, created: !id })
  return r
}
export async function removeRun(id) {
  await api.del(`/api/runs/${id}`)
  store.runs.delete(id)
  store.emit('runs', { id, removed: true })
  return async () => {
    const r = await api.post(`/api/runs/${id}/restore`)
    store.runs.set(r.id, r)
    store.emit('runs', { id: r.id })
  }
}
export async function uploadArtifact(runId, file, name) {
  const a = await api.upload(runId, file, name)
  const run = await api.get(`/api/runs/${runId}`)
  store.runs.set(run.id, run)
  store.emit('runs', { id: run.id })
  return a
}
export async function refreshRun(runId) {
  const run = await api.get(`/api/runs/${runId}`)
  store.runs.set(run.id, run)
  store.emit('runs', { id: run.id })
  return run
}

/* ---------- Catalog ---------- */

let catalogRequest = null
export function loadCatalog(force = false) {
  if (store.catalog && !force) return Promise.resolve(store.catalog)
  catalogRequest ??= api
    .get('/api/catalog')
    .then(data => {
      store.catalog = data
      store.sync = data.sync
      return data
    })
    .finally(() => (catalogRequest = null))
  return catalogRequest
}
export const searchCatalog = (q, limit = 12) => api.get(`/api/catalog/search?q=${encodeURIComponent(q)}&limit=${limit}`)
export const startSync = () => api.post('/api/sync')
