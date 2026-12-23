// Number, time and label formatting used across the interface.
const formats = new Map()
export function fmtDate(time, options = { month: 'short', day: 'numeric' }) {
  const key = JSON.stringify(options)
  let f = formats.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', options)
    formats.set(key, f)
  }
  return f.format(typeof time === 'string' ? new Date(time) : time)
}
export const fmtDay = t => {
  const d = typeof t === 'string' ? new Date(t) : new Date(t)
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return fmtDate(d, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
export const fmtMonth = t => fmtDate(t, { month: 'short', year: 'numeric' })
/* Axis label for a month start: "Sep", or the year at January. */
export const monthTick = t => {
  const d = new Date(t)
  return d.getMonth() === 0 ? String(d.getFullYear()) : fmtDate(d, { month: 'short' })
}
export const fmtLongDate = t => fmtDate(t, { dateStyle: 'medium' })
export const fmtTime = t => fmtDate(t, { hour: 'numeric', minute: '2-digit' })

export function relTime(time) {
  const t = typeof time === 'string' ? Date.parse(time) : time
  const m = (Date.now() - t) / 60000
  if (m < 1) return 'Just now'
  if (m < 60) return Math.floor(m) + 'm ago'
  if (m < 1440) return Math.floor(m / 60) + 'h ago'
  if (m < 10080) return Math.floor(m / 1440) + 'd ago'
  return fmtDay(t)
}

const numberFmt = new Intl.NumberFormat('en-US')
export const fmt = n => (n == null || !Number.isFinite(n) ? '—' : numberFmt.format(Math.round(n)))
export const fixed = (n, d = 1) => (n == null || !Number.isFinite(n) ? '—' : n.toFixed(d))
export function small(v, precision = 1) {
  if (v == null || !Number.isFinite(v)) return '—'
  const a = Math.abs(v)
  if (a >= 1e9) return +(v / 1e9).toFixed(precision) + 'B'
  if (a >= 1e6) return +(v / 1e6).toFixed(precision) + 'M'
  if (a >= 1e3) return +(v / 1e3).toFixed(precision) + 'K'
  return String(+v.toFixed(a < 10 ? 2 : precision))
}
export const fmtScore = s => (s == null ? '—' : Number.isInteger(s) ? String(s) : s.toFixed(1))
/* Averages always show one decimal ("9.0"), so a column of them lines up. */
export const fmtAvg = v => (v == null || !Number.isFinite(v) ? '—' : (Math.round(v * 10) / 10).toFixed(1))
/* The bench's loop in one sentence, said the same way wherever it is taught. */
export const LOOP = 'Copy a prompt, run it in any model, then drop the output here.'
export function fmtCost(usd) {
  if (usd == null || !Number.isFinite(usd)) return '—'
  if (usd === 0) return '$0'
  if (usd < 0.01) return '$' + usd.toFixed(4).replace(/0+$/, '')
  if (usd < 100) return '$' + usd.toFixed(2)
  return '$' + numberFmt.format(Math.round(usd))
}
export const fmtPrice = usd => (usd == null ? '—' : '$' + (usd < 1 ? usd.toFixed(2) : +usd.toFixed(2)))

export function fmtDuration(s, long = false) {
  if (s == null || !Number.isFinite(s)) return '—'
  if (s < 1) return long ? '< 1 second' : '<1s'
  const total = Math.round(s)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = total % 60
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`
  if (m) return sec ? `${m}m ${String(sec).padStart(2, '0')}s` : `${m}m`
  return `${sec}s`
}
export function clock(s) {
  const total = Math.max(0, Math.floor(s))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = total % 60
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0')
}

/* Accepts "4m 12s", "4:12", "1:02:03", "252", "252s", "4.5m", "1h 5m", "90 sec". */
export function parseDuration(text) {
  const v = String(text ?? '').trim().toLowerCase()
  if (!v) return null
  if (/^\d+(\.\d+)?$/.test(v)) return Number(v)
  if (/^\d+(:\d{1,2}){1,2}$/.test(v)) {
    const parts = v.split(':').map(Number)
    return parts.reduce((acc, p) => acc * 60 + p, 0)
  }
  let total = 0
  let found = false
  const re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?|s|sec|secs|seconds?)\b/g
  let m
  while ((m = re.exec(v))) {
    found = true
    const n = Number(m[1])
    total += m[2].startsWith('h') ? n * 3600 : m[2].startsWith('m') ? n * 60 : n
  }
  return found ? total : NaN
}

export function parseCost(text) {
  const v = String(text ?? '').trim().replace(/[$,\s]/g, '')
  if (!v) return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

export function parseTokens(text) {
  const v = String(text ?? '').trim().toLowerCase().replace(/[,\s]/g, '')
  if (!v) return null
  const m = v.match(/^(\d+(?:\.\d+)?)(k|m)?$/)
  if (!m) return NaN
  return Math.round(Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1))
}

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const EFFORT_LABELS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' }
export const effortLabel = e => (e ? EFFORT_LABELS[e] || e : '—')

export const percent = (x, digits = 1) => (x == null || !Number.isFinite(x) ? '—' : (x * 100).toFixed(digits) + '%')
export const plural = (n, one, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`
export const words = text => (String(text).trim().match(/\S+/g) || []).length
export const tokensEstimate = text => Math.round(String(text).length / 4)
