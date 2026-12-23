// Minimal routing and request helpers on top of node:http.

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

export function createRouter() {
  const routes = []
  const add = method => (pattern, handler) => {
    const keys = []
    const source = pattern
      .split('/')
      .map(part => {
        if (part.startsWith(':')) {
          keys.push(part.slice(1))
          return '([^/]+)'
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      })
      .join('/')
    routes.push({ method, re: new RegExp('^' + source + '/?$'), keys, handler })
  }
  return {
    get: add('GET'),
    post: add('POST'),
    put: add('PUT'),
    patch: add('PATCH'),
    delete: add('DELETE'),
    match(method, pathname) {
      let allowed = false
      for (const route of routes) {
        const m = route.re.exec(pathname)
        if (!m) continue
        allowed = true
        if (route.method !== method) continue
        const params = {}
        route.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])))
        return { handler: route.handler, params }
      }
      return allowed ? 'method' : null
    },
  }
}

export function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'] || 0)
    if (declared > limit) {
      reject(new HttpError(413, `The file is larger than ${Math.round(limit / 1048576)} MB.`))
      req.resume()
      return
    }
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size > limit) {
        reject(new HttpError(413, `The file is larger than ${Math.round(limit / 1048576)} MB.`))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

export async function readJson(req, limit = 4 * 1048576) {
  const type = String(req.headers['content-type'] || '')
  if (!type.startsWith('application/json')) throw new HttpError(415, 'Send JSON with Content-Type: application/json.')
  const raw = await readRaw(req, limit)
  if (!raw.length) return {}
  try {
    const value = JSON.parse(raw.toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw new HttpError(400, 'The request body is not a valid JSON object.')
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

/* Mutations only come from this app. A page in another origin, including an
   uploaded artifact rendered with an opaque origin, cannot pass these checks. */
export function assertSameOrigin(req) {
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request refused.')
  const origin = req.headers.origin
  if (origin) {
    let host
    try {
      host = new URL(origin).host
    } catch {
      throw new HttpError(403, 'Cross-site request refused.')
    }
    if (host !== req.headers.host) throw new HttpError(403, 'Cross-site request refused.')
  }
}

/* Validation helpers. Each one returns a clean value or throws a 400. */
export const check = {
  text(value, name, { max = 200, required = false, fallback = '' } = {}) {
    if (value === undefined || value === null) {
      if (required) throw new HttpError(400, `${name} is required.`)
      return fallback
    }
    if (typeof value !== 'string') throw new HttpError(400, `${name} must be text.`)
    const v = value.replace(/\u0000/g, '')
    if (required && !v.trim()) throw new HttpError(400, `${name} is required.`)
    if (v.length > max) throw new HttpError(400, `${name} is longer than ${max} characters.`)
    return v
  },
  number(value, name, { min = -Infinity, max = Infinity, integer = false, nullable = true } = {}) {
    if (value === undefined || value === null || value === '') {
      if (nullable) return null
      throw new HttpError(400, `${name} is required.`)
    }
    const n = Number(value)
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
      throw new HttpError(400, `${name} must be a number${min > -Infinity ? ` from ${min}` : ''}${max < Infinity ? ` to ${max}` : ''}.`)
    return n
  },
  id(value, name = 'id') {
    const n = Number(value)
    if (!Number.isInteger(n) || n < 1) throw new HttpError(400, `Invalid ${name}.`)
    return n
  },
  bool(value) {
    return value === true || value === 1 || value === '1' || value === 'true'
  },
  date(value, name, { nullable = true } = {}) {
    if (value === undefined || value === null || value === '') {
      if (nullable) return null
      throw new HttpError(400, `${name} is required.`)
    }
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value)))
      throw new HttpError(400, `${name} must be a date.`)
    return value
  },
  oneOf(value, name, options, fallback) {
    if (value === undefined || value === null || value === '') return fallback
    if (!options.includes(value)) throw new HttpError(400, `${name} must be one of ${options.join(', ')}.`)
    return value
  },
}
