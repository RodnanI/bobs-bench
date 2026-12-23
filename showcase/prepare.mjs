// Prepare the bench shown in the film: a demo with sample results, minus the
// newest frontier model, which the film adds live.
//
// Every start restores .cache/data from the pristine copy in .cache/data-base,
// so each take begins from exactly the same data. The first start (or
// --fresh) seeds a new demo, stages it and keeps that copy.
//   node prepare.mjs [--fresh] [--keep]
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
export const PORT = 4320
export const BASE = `http://127.0.0.1:${PORT}`
const data = path.join(here, '.cache', 'data')
const base = path.join(here, '.cache', 'data-base')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const get = async p => (await fetch(BASE + p)).json()
const send = async (method, p, body) => {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${await res.text()}`)
  return res.json()
}

/* Replace the working data with the pristine copy. Retries a moment if a
   bench that was just stopped still holds the database open. */
async function restore() {
  for (let i = 0; ; i++) {
    try {
      fs.rmSync(data, { recursive: true, force: true })
      fs.cpSync(base, data, { recursive: true })
      return
    } catch (err) {
      if (i >= 20) throw new Error(`Could not restore ${data} from ${base}: ${err.message}. Is another bench still running on this data?`)
      await sleep(250)
    }
  }
}

async function portFree() {
  try {
    await fetch(BASE + '/api/sync', { signal: AbortSignal.timeout(800) })
    return false
  } catch {
    return true
  }
}

/* Start the server on .cache/data and wait until it answers and every
   thumbnail is rendered. */
async function launch() {
  if (!(await portFree())) throw new Error(`Port ${PORT} is already in use: stop the bench that runs there first.`)
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/demo-start.js'], {
    cwd: root,
    env: { ...process.env, BENCH_DATA: data, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let log = ''
  child.stdout.on('data', d => (log += d))
  child.stderr.on('data', d => (log += d))
  let stopped = false
  // The server renders thumbnails with its own Chrome: stop the whole tree,
  // by the PID started here.
  const stop = () => {
    if (stopped) return
    stopped = true
    if (child.exitCode != null) return
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    else child.kill()
  }
  const exited = new Promise(r => (child.exitCode != null ? r() : child.once('exit', r)))
  process.on('exit', stop)
  for (let i = 0; ; i++) {
    await sleep(300)
    try {
      await get('/api/sync')
      break
    } catch {}
    if (child.exitCode != null) throw new Error('Bench failed to start:\n' + log)
    if (i > 100) {
      stop()
      throw new Error('Bench did not answer on ' + BASE + ':\n' + log)
    }
  }
  // The demo seeds itself on first start. Wait for results and thumbnails.
  for (let i = 0; i < 400; i++) {
    const boot = await get('/api/bootstrap')
    const files = boot.runs.flatMap(r => r.artifacts)
    if (boot.runs.length > 40 && files.length && files.every(a => a.thumb !== 'pending')) break
    await sleep(500)
  }
  return {
    pid: child.pid,
    log: () => log,
    stop: async () => {
      stop()
      await Promise.race([exited, sleep(5000)])
    },
  }
}

/* Hold back the newest frontier model so the film can add it. */
async function stage() {
  const boot = await get('/api/bootstrap')
  const astra = boot.models.find(m => m.name === 'GPT-6.3 Astra')
  if (astra) await send('DELETE', `/api/models/${astra.id}`)
  // A quiet, tidy starting point for every shot.
  await send('PATCH', '/api/settings', { syncIntervalHours: 24 * 30 })
}

export async function startBench({ fresh = false } = {}) {
  if (fresh || !fs.existsSync(path.join(base, 'bench.db'))) {
    fs.rmSync(data, { recursive: true, force: true })
    const seed = await launch()
    await stage()
    await seed.stop()
    await sleep(500)
    fs.rmSync(base, { recursive: true, force: true })
    fs.cpSync(data, base, { recursive: true })
  }
  await restore()
  return launch()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const bench = await startBench({ fresh: process.argv.includes('--fresh') })
  const boot = await get('/api/bootstrap')
  console.log(`bench ready at ${BASE} (pid ${bench.pid}): ${boot.prompts.length} prompts, ${boot.models.length} models, ${boot.runs.length} results`)
  if (!process.argv.includes('--keep')) await bench.stop()
}
