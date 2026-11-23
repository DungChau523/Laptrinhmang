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

export async function api(path, options = {}) {
  const csrf = document.cookie.split('; ').find(item => item.startsWith('csrftoken='))?.split('=')[1] || ''
  let response
  try {
    response = await fetch('/api' + path, {
      ...options, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': decodeURIComponent(csrf), ...options.headers },
    })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new ApiError('Không thể kết nối máy chủ. Kiểm tra kết nối mạng và backend tại cổng 8000.')
  }
  const data = await response.json().catch(e => { if (e.name === 'AbortError') throw e; return null })
  if ([502, 503, 504].includes(response.status)) throw new ApiError('Không thể kết nối máy chủ. Kiểm tra backend tại cổng 8000.', response.status)
  if (!response.ok) throw new ApiError(
    data ? errorText(data.error || data.detail || data) : `Yêu cầu thất bại (${response.status}). Hãy tải lại trang và thử lại.`,
    response.status, Number(response.headers.get('Retry-After') || data?.retryAfter || 0),
  )
  return data
}

