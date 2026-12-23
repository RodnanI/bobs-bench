// Thumbnails of HTML outputs, rendered by a local Chrome or Edge through
// puppeteer-core (an optional dependency). Without either one, the interface
// falls back to live, sandboxed previews.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { db } from './db.js'
import { thumbPath } from './artifacts.js'

let puppeteer = null
let browser = null
let idle = null
let origin = ''
let notify = () => {}
const queue = []
let busy = false

function chromePath() {
  const env = process.env.CHROME_PATH
  if (env && fs.existsSync(env)) return env
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
  const candidates = {
    win32: [
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      path.join(local, 'Google/Chrome/Application/chrome.exe'),
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe',
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ],
    linux: [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/microsoft-edge',
      '/snap/bin/chromium',
    ],
  }[process.platform] || []
  return candidates.find(p => fs.existsSync(p)) || null
}

const executable = chromePath()
let available = false

export async function initThumbs(serverOrigin, onReady) {
  origin = serverOrigin
  notify = onReady
  if (!executable || process.env.BENCH_THUMBS === 'off') return false
  try {
    puppeteer = (await import('puppeteer-core')).default
    available = true
  } catch {
    available = false
  }
  if (available) {
    // Finish anything that was waiting when the server last stopped.
    for (const row of db.prepare("SELECT id FROM artifacts WHERE thumb = 'pending'").all()) queue.push(row.id)
    pump()
  }
  return available
}

export const thumbsAvailable = () => available

export function requestThumb(id) {
  if (!available) {
    db.prepare("UPDATE artifacts SET thumb = NULL WHERE id = ? AND thumb = 'pending'").run(id)
    return
  }
  if (!queue.includes(id)) queue.push(id)
  pump()
}

async function launch() {
  if (browser?.connected) return browser
  browser = await puppeteer.launch({
    executablePath: executable,
    headless: true,
    args: [
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--mute-audio',
      '--hide-scrollbars',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--autoplay-policy=user-gesture-required',
    ],
  })
  return browser
}

async function render(id) {
  const b = await launch()
  const context = await b.createBrowserContext()
  const page = await context.newPage()
  try {
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
    await page.setRequestInterception(true)
    page.on('request', req => {
      const url = req.url()
      // The output may load public resources, but never this app's API.
      if (url.startsWith(origin + '/a/' + id)) return req.continue()
      if (url.startsWith(origin) || url.startsWith('file:')) return req.abort()
      if (/^(https?|data|blob):/.test(url)) return req.continue()
      return req.abort()
    })
    page.on('dialog', d => d.dismiss().catch(() => {}))
    await page.goto(`${origin}/a/${id}`, { waitUntil: 'load', timeout: 15000 }).catch(() => {})
    await new Promise(r => setTimeout(r, 1600))
    await page.screenshot({ path: thumbPath(id), type: 'webp', quality: 72 })
    return true
  } finally {
    await context.close().catch(() => {})
  }
}

async function pump() {
  if (busy || !queue.length) return
  busy = true
  clearTimeout(idle)
  while (queue.length) {
    const id = queue.shift()
    const exists = db.prepare('SELECT run_id FROM artifacts WHERE id = ?').get(id)
    if (!exists) continue
    let state = 'failed'
    try {
      if (await render(id)) state = 'ok'
    } catch {
      state = 'failed'
      try {
        await browser?.close()
      } catch {}
      browser = null
    }
    db.prepare('UPDATE artifacts SET thumb = ? WHERE id = ?').run(state, id)
    notify({ artifactId: id, runId: exists.run_id, thumb: state })
  }
  busy = false
  idle = setTimeout(async () => {
    try {
      await browser?.close()
    } catch {}
    browser = null
  }, 60000)
  idle.unref?.()
}
