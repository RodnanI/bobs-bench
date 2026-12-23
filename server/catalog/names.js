// Model names differ slightly between sources ("Gemini 4 Neon (Xhigh)" on
// Artificial Analysis, "Gemini 4 Neon (xHigh)" on Arena). A release key and a
// reasoning effort are enough to line them up.

export const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const EFFORT_LABELS = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
}

const effortPatterns = [
  ['xhigh', /\b(x[\s-]?high|extra[\s-]?high)\b/i],
  ['max', /\b(max|maximum)\b/i],
  ['high', /\bhigh\b/i],
  ['medium', /\b(medium|med)\b/i],
  ['low', /\blow\b/i],
  ['minimal', /\b(minimal|min)\b/i],
  ['none', /\b(non[\s-]?reasoning|no[\s-]reasoning|none|instant)\b/i],
]

export function effortOf(text) {
  if (!text) return ''
  for (const [key, re] of effortPatterns) if (re.test(text)) return key
  return ''
}

/* "Claude Fable 5.2 (Max, Default Fallback)" → base "Claude Fable 5.2", effort "max". */
export function parseName(name) {
  const value = String(name || '').trim()
  const m = value.match(/^(.*?)\s*\(([^()]*)\)\s*$/)
  const base = (m ? m[1] : value).trim()
  const qualifiers = m
    ? m[2]
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
    : []
  let effort = ''
  for (const q of qualifiers) {
    effort = effortOf(q)
    if (effort) break
  }
  return { base: base || value, qualifiers, effort }
}

export function releaseKey(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.]+/g, '')
    .replace(/\.(?!\d)/g, '')
    .replace(/(?<!\d)\./g, '')
}

const orgNames = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google',
  meta: 'Meta',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  alibaba: 'Alibaba',
  mistral: 'Mistral',
  zai: 'Z.ai',
  moonshot: 'Moonshot AI',
  xiaomi: 'Xiaomi',
  baidu: 'Baidu',
  minimax: 'MiniMax',
  amazon: 'Amazon',
  microsoft: 'Microsoft',
  nvidia: 'NVIDIA',
  cohere: 'Cohere',
  tencent: 'Tencent',
  bytedance: 'ByteDance',
  ibm: 'IBM',
  perplexity: 'Perplexity',
  ai21: 'AI21 Labs',
  stepfun: 'StepFun',
}

export function organizationName(slug) {
  const key = String(slug || '').toLowerCase()
  if (orgNames[key]) return orgNames[key]
  return key ? key.replace(/(^|[\s-])\w/g, c => c.toUpperCase()).replace(/-/g, ' ') : ''
}
