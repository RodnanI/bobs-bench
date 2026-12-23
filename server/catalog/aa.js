// Artificial Analysis (https://artificialanalysis.ai). The documented Data API
// is used when an API key is configured. Without a key, the public leaderboard
// pages are read instead: they embed the same model records in their payload.
import { parseName, releaseKey, effortOf } from './names.js'

const BASE = 'https://artificialanalysis.ai'
const UA = 'BobsBench/1.0 (+personal benchmark; https://github.com/)'
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const bit = v => (v === true ? 1 : v === false ? 0 : null)

async function request(url, init = {}, timeout = 25000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeout)
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`Timed out reaching ${new URL(url).host}.`)
    throw new Error(`Could not reach ${new URL(url).host}: ${err.cause?.code || err.message}`)
  } finally {
    clearTimeout(timer)
  }
}

/* ---------- Data API ---------- */

function capabilitiesFromApi(ev = {}) {
  const out = {
    finance: num(ev.artificial_analysis_finance_and_accounting_index),
    strategy: num(ev.artificial_analysis_strategy_and_ops_index),
    legal: num(ev.artificial_analysis_legal_index),
    healthcare: num(ev.artificial_analysis_healthcare_and_medical_index),
    engineering: num(ev.artificial_analysis_engineering_index),
    economics: num(ev.artificial_analysis_economics_index),
  }
  return Object.values(out).some(v => v != null) ? out : null
}

function scoresFromApi(ev = {}) {
  const out = {}
  for (const [k, v] of Object.entries(ev)) {
    if (k.startsWith('artificial_analysis_')) continue
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
  }
  return Object.keys(out).length ? out : null
}

function fromApi(m) {
  const { base, effort } = parseName(m.name)
  const ev = m.evaluations || {}
  const cost = m.artificial_analysis_intelligence_index_cost
  const perf = m.performance_v3 || {}
  const pricing = m.pricing || {}
  return {
    id: String(m.id),
    name: m.name,
    shortName: null,
    base,
    releaseKey: releaseKey(base),
    releaseSlug: m.slug || null,
    effort,
    creator: m.model_creator?.name || '',
    creatorColor: m.model_creator?.color || null,
    releaseDate: m.release_date || null,
    reasoning: bit(m.reasoning_model) ?? (effort && effort !== 'none' ? 1 : null),
    openWeights: bit(m.licensing?.is_open_weights),
    deprecated: 0,
    contextWindow: num(m.context_window_tokens),
    parameters: num(m.parameters?.total),
    intelligence: num(ev.artificial_analysis_intelligence_index),
    costPerTask: num(cost?.cost_per_task?.total_cost),
    timePerTask: num(perf.time_per_task_seconds),
    priceIn: num(pricing.price_1m_input_tokens),
    priceOut: num(pricing.price_1m_output_tokens),
    priceCache: num(pricing.price_1m_cache_hit_tokens),
    priceBlended: num(pricing.price_1m_blended_3_to_1),
    speed: num(perf.mean_output_tokens_per_second),
    ttft: num(perf.mean_time_to_first_token_seconds),
    ttfat: num(perf.mean_time_to_first_answer_token_seconds),
    capabilities: capabilitiesFromApi(ev),
    scores: scoresFromApi(ev),
  }
}

async function fetchApi(key) {
  let endpoint = '/api/v2/language/models'
  let rows = []
  let tier = 'free'
  for (let page = 1; page <= 25; page++) {
    const res = await request(`${BASE}${endpoint}?page=${page}`, {
      headers: { 'x-api-key': key, accept: 'application/json', 'user-agent': UA },
    })
    if (res.status === 403 && !endpoint.endsWith('/free')) {
      // Free keys only cover the /free list.
      endpoint += '/free'
      rows = []
      page = 0
      continue
    }
    if (res.status === 401) throw new Error('Artificial Analysis rejected the API key. Check it in Settings.')
    if (res.status === 429) {
      const wait = res.headers.get('retry-after')
      throw new Error(`Artificial Analysis daily limit reached${wait ? `, resets in ${Math.ceil(wait / 3600)} h` : ''}.`)
    }
    if (!res.ok) throw new Error(`Artificial Analysis returned HTTP ${res.status}.`)
    const body = await res.json()
    tier = body.tier || tier
    if (!Array.isArray(body.data)) throw new Error('Unexpected response from the Artificial Analysis API.')
    rows.push(...body.data)
    if (!body.pagination?.has_more) break
  }
  return { mode: `api (${tier})`, models: rows.map(fromApi) }
}

/* ---------- Public pages ---------- */

// Next.js streams page data as self.__next_f.push([1,"…"]) string chunks.
function flightText(html) {
  const re = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g
  let text = ''
  let m
  while ((m = re.exec(html))) {
    try {
      text += JSON.parse(m[1])
    } catch {}
  }
  return text
}

// Read the JSON array or object that follows `key` without parsing the whole payload.
function jsonAfter(text, key) {
  const at = text.indexOf(key)
  if (at < 0) return null
  let i = at + key.length
  const start = i
  let depth = 0
  let quoted = false
  let escaped = false
  for (; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') quoted = false
      continue
    }
    if (ch === '"') quoted = true
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') {
      depth--
      if (depth === 0) {
        i++
        break
      }
    }
  }
  try {
    return JSON.parse(text.slice(start, i))
  } catch {
    return null
  }
}

async function page(pathname) {
  const res = await request(BASE + pathname, {
    headers: { 'user-agent': BROWSER_UA, accept: 'text/html,application/xhtml+xml' },
  })
  if (!res.ok) throw new Error(`artificialanalysis.ai${pathname} returned HTTP ${res.status}.`)
  return flightText(await res.text())
}

function fromPage(m, dates) {
  const name = m.name || m.shortName
  const parsed = parseName(name)
  const base = m.release?.name || parsed.base
  const slug = m.release?.slug || m.slug || null
  const cost = m.intelligenceIndexCostPerTask
  const caps = m.capabilities
  return {
    id: String(m.id),
    name,
    shortName: m.shortName || null,
    base,
    releaseKey: releaseKey(base),
    releaseSlug: slug,
    effort: effortOf(m.effort?.slug) || parsed.effort,
    creator: m.modelCreatorName || m.creator?.name || '',
    creatorColor: m.modelCreatorColor || m.creator?.color || null,
    releaseDate: m.releaseDate || (slug && dates.get(slug)) || null,
    reasoning: bit(m.isReasoning),
    openWeights: bit(m.isOpenWeights),
    deprecated: m.deprecated ? 1 : 0,
    contextWindow: num(m.contextWindowTokens),
    parameters: num(m.parameters),
    intelligence: num(m.intelligenceIndex),
    costPerTask: num(typeof cost === 'object' && cost ? cost.cost?.total : cost),
    timePerTask: num(m.intelligenceIndexTimePerTask),
    priceIn: num(m.price1mInputTokens),
    priceOut: num(m.price1mOutputTokens),
    priceCache: num(m.cacheHitPrice),
    priceBlended: num(m.price1mBlended0To3To1),
    speed: num(m.outputSpeed ?? m.headline?.outputSpeed),
    ttft: num(m.timeToFirstToken),
    ttfat: num(m.timeToFirstAnswerToken),
    capabilities: caps
      ? {
          finance: num(caps.financeAndAccounting),
          strategy: num(caps.strategyAndOps),
          legal: num(caps.legal),
          healthcare: num(caps.healthcareAndMedical),
          engineering: num(caps.engineering),
          economics: num(caps.economics),
        }
      : null,
    scores: m.scores && typeof m.scores === 'object' ? m.scores : null,
  }
}

async function fetchPages() {
  const board = await page('/leaderboards/models')
  const models = jsonAfter(board, '"initialModels":')
  if (!Array.isArray(models) || !models.length)
    throw new Error('Could not read the Artificial Analysis leaderboard. Add an API key in Settings.')
  // Release dates live in the model switcher of any model page.
  const dates = new Map()
  const capabilities = new Map()
  const first = models.find(m => m.release?.slug)?.release.slug
  if (first) {
    try {
      const detail = await page('/models/' + encodeURIComponent(first))
      const releases = jsonAfter(detail, '"releases":')
      if (Array.isArray(releases)) for (const r of releases) if (r.slug && r.releaseDate) dates.set(r.slug, r.releaseDate)
      const recent = jsonAfter(detail, '"initialModels":')
      if (Array.isArray(recent))
        for (const r of recent) {
          if (r.slug && r.releaseDate) dates.set(r.release?.slug || r.slug, r.releaseDate)
          if (r.id && r.capabilities) capabilities.set(String(r.id), r.capabilities)
        }
    } catch {
      // Dates are a nice-to-have. The scores are still valid without them.
    }
  }
  return {
    mode: 'public pages',
    models: models.map(m => fromPage({ ...m, capabilities: m.capabilities || capabilities.get(String(m.id)) }, dates)),
  }
}

export async function fetchArtificialAnalysis({ apiKey, allowPages = true }) {
  if (apiKey) return fetchApi(apiKey)
  if (!allowPages) throw new Error('No Artificial Analysis API key configured.')
  return fetchPages()
}

export const AA_URL = BASE
export function aaModelUrl(slug) {
  return slug ? `${BASE}/models/${encodeURIComponent(slug)}` : `${BASE}/leaderboards/models`
}
