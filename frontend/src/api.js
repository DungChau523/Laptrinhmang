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
const AUTH_TOKEN_KEY = 'pulsechat_auth_token'
let memoryCsrf = ''
let memoryCsrfProof = ''
let memoryAuthToken = ''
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

function getAuthToken() {
  if (memoryAuthToken) return memoryAuthToken
  try {
    const stored = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(AUTH_TOKEN_KEY) || '' : ''
    if (stored) memoryAuthToken = stored
    return stored
  } catch {
    return ''
  }
}

function setAuthToken(token) {
  memoryAuthToken = typeof token === 'string' ? token : ''
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (memoryAuthToken) sessionStorage.setItem(AUTH_TOKEN_KEY, memoryAuthToken)
      else sessionStorage.removeItem(AUTH_TOKEN_KEY)
    }
  } catch {
    // Ignore storage restrictions in private browsing modes.
  }
}

export function clearAuthToken() {
  setAuthToken('')
}

export function resetCsrfToken() {
  memoryCsrf = ''
  memoryCsrfProof = ''
  setAuthToken('')
}

function applyAuthTokens(data) {
  if (!data || typeof data !== 'object') return
  if (typeof data.csrfToken === 'string') memoryCsrf = data.csrfToken
  if (typeof data.csrfProof === 'string') memoryCsrfProof = data.csrfProof
  if ('authToken' in data) setAuthToken(data.authToken || '')
}

export function wsUrl(path) {
  let url
  if (WS_BASE) url = WS_BASE + path
  else if (API_BASE) url = API_BASE.replace(/^http/, 'ws') + path
  else url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`
  const token = getAuthToken()
  if (token && (API_BASE || WS_BASE || !readCookieCsrf())) {
    url += `${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
  }
  return url
}

async function refreshCsrf(signal) {
  if (!csrfRefreshPromise) {
    memoryCsrf = ''
    memoryCsrfProof = ''
    csrfRefreshPromise = (async () => {
      try {
        const token = getAuthToken()
        const headers = token ? { Authorization: `Bearer ${token}` } : {}
        const res = await fetch(API_BASE + '/api/auth/session/', {
          method: 'GET',
          credentials: API_BASE ? 'include' : 'same-origin',
          cache: 'no-store',
          headers,
        })
        const data = await res.json().catch(() => null)
        applyAuthTokens(data)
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

  if (isUnsafe && path !== '/auth/session/' && !getCsrfToken() && !memoryCsrfProof && !getAuthToken()) {
    try {
      await refreshCsrf(options.signal)
    } catch (e) {
      if (e.name === 'AbortError') throw e
    }
  }

  const csrf = getCsrfToken()
  const authToken = getAuthToken()
  const headers = {
    'Content-Type': 'application/json',
    'X-CSRFToken': csrf,
    ...(memoryCsrfProof ? { 'X-CSRF-Proof': memoryCsrfProof } : {}),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...options.headers,
  }
  let response
  try {
    response = await fetch(API_BASE + '/api' + path, {
      ...(path === '/auth/session/' ? { cache: 'no-store' } : {}),
      ...options,
      credentials: API_BASE ? 'include' : 'same-origin',
      headers,
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new ApiError('Không thể kết nối máy chủ. Kiểm tra kết nối mạng và backend tại cổng 8000.')
  }
  const data = await response.json().catch(e => { if (e.name === 'AbortError') throw e; return null })
  applyAuthTokens(data)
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

