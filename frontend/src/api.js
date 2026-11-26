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
let memoryCsrf = ''

export function wsUrl(path) {
  if (WS_BASE) return WS_BASE + path
  if (API_BASE) return API_BASE.replace(/^http/, 'ws') + path
  return `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${path}`
}

export async function api(path, options = {}) {
  const cookieCsrf = document.cookie.split('; ').find(item => item.startsWith('csrftoken='))?.split('=')[1] || ''
  const csrf = memoryCsrf || decodeURIComponent(cookieCsrf)
  let response
  try {
    response = await fetch(API_BASE + '/api' + path, {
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
  if ([502, 503, 504].includes(response.status)) throw new ApiError('Không thể kết nối máy chủ. Kiểm tra backend tại cổng 8000.', response.status)
  if (!response.ok) throw new ApiError(
    data ? errorText(data.error || data.detail || data) : `Yêu cầu thất bại (${response.status}). Hãy tải lại trang và thử lại.`,
    response.status, Number(response.headers.get('Retry-After') || data?.retryAfter || 0),
  )
  return data
}

