export function errorText(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(errorText).join(' ')
  if (value && typeof value === 'object') return Object.entries(value).map(([key, message]) => `${key}: ${errorText(message)}`).join(' ')
  return 'Yêu cầu không thành công.'
}

export class ApiError extends Error {
  constructor(message, status = 0, retryAfter = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.retryAfter = retryAfter
  }
}

const API_BASE = (import.meta.env?.VITE_API_BASE || '').trim().replace(/\/+$/, '').replace(/\/api$/, '')
const WS_BASE = (import.meta.env?.VITE_WS_BASE || '').trim().replace(/\/+$/, '')
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE'])
let memoryCsrf = ''
let csrfRefreshPromise = null

function readCookieCsrf() {
  const raw = typeof document !== 'undefined' ? document.cookie || '' : ''
  const entry = raw.split(/;\s*/).find(item => item.startsWith('csrftoken='))
  if (!entry) return ''
  try {
    return decodeURIComponent(entry.slice('csrftoken='.length))
  } catch {
    return entry.slice('csrftoken='.length)
  }
}

function getCsrfToken() {
  const cookieCsrf = readCookieCsrf()
  return API_BASE ? (memoryCsrf || cookieCsrf) : (cookieCsrf || memoryCsrf)
}

export function resetCsrfToken() {
  memoryCsrf = ''
}

export function wsUrl(path) {
  if (WS_BASE) return WS_BASE + path
  if (API_BASE) return API_BASE.replace(/^http/, 'ws') + path
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`
}

async function refreshCsrf(signal) {
  if (!csrfRefreshPromise) {
    memoryCsrf = ''
    csrfRefreshPromise = (async () => {
      try {
        const res = await fetch(API_BASE + '/api/auth/session/', {
          method: 'GET',
          credentials: API_BASE ? 'include' : 'same-origin',
          cache: 'no-store',
        })
        const data = await res.json().catch(() => null)
        if (data && typeof data.csrfToken === 'string') memoryCsrf = data.csrfToken
      } finally {
        csrfRefreshPromise = null
      }
    })()
  }
  await csrfRefreshPromise
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
}

export async function api(path, options = {}, retried = false) {
  const method = (options.method || 'GET').toUpperCase()
  const isUnsafe = !SAFE_METHODS.has(method)

  if (isUnsafe && path !== '/auth/session/' && !getCsrfToken()) {
    try {
      await refreshCsrf(options.signal)
    } catch (e) {
      if (e.name === 'AbortError') throw e
    }
  }

  const csrf = getCsrfToken()
  let response
  try {
    response = await fetch(API_BASE + '/api' + path, {
      ...(path === '/auth/session/' ? { cache: 'no-store' } : {}),
      ...options,
      credentials: API_BASE ? 'include' : 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf, ...options.headers },
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new ApiError('Không thể kết nối máy chủ. Kiểm tra kết nối mạng và backend tại cổng 8000.')
  }
  const data = await response.json().catch(e => { if (e.name === 'AbortError') throw e; return null })
  if (data && typeof data.csrfToken === 'string') memoryCsrf = data.csrfToken
  if (isUnsafe && !retried && path !== '/auth/session/' && response.status === 403 && data?.code === 'csrf_failed') {
    try {
      await refreshCsrf(options.signal)
    } catch (e) {
      if (e.name === 'AbortError') throw e
    }
    return api(path, options, true)
  }
  if ([502, 503, 504].includes(response.status)) throw new ApiError('Không thể kết nối máy chủ. Kiểm tra backend tại cổng 8000.', response.status)
  if (!response.ok) throw new ApiError(
    data ? errorText(data.error || data.detail || data) : `Yêu cầu thất bại (${response.status}). Hãy tải lại trang và thử lại.`,
    response.status, Number(response.headers.get('Retry-After') || data?.retryAfter || 0),
  )
  return data
}

