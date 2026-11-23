import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api.js'

test('API distinguishes network, CSRF, retry delay and cancellation', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  globalThis.document = { cookie: 'csrftoken=test-token' }
  try {
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
    await assert.rejects(api('/auth/login/'), e => e.status === 0 && /Không thể kết nối/.test(e.message))
    globalThis.fetch = async () => { throw new DOMException('Aborted', 'AbortError') }
    await assert.rejects(api('/rooms/'), e => e.name === 'AbortError')
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Wait', retryAfter: 300 }), { status: 429, headers: { 'Retry-After': '297' } })
    await assert.rejects(api('/auth/login/'), e => e.status === 429 && e.retryAfter === 297)
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Phiên làm việc không hợp lệ.' }), { status: 403 })
    await assert.rejects(api('/auth/login/'), e => e.status === 403 && /Phiên/.test(e.message))
    globalThis.fetch = async () => new Response('Bad gateway', { status: 502 })
    await assert.rejects(api('/auth/login/'), e => e.status === 502 && /backend/.test(e.message))
    globalThis.fetch = async (url, options) => {
      assert.equal(url, '/api/auth/logout/')
      assert.equal(options.headers['X-CSRFToken'], 'test-token')
      assert.equal(options.credentials, 'same-origin')
      return new Response(JSON.stringify({ user: null }))
    }
    assert.deepEqual(await api('/auth/logout/', { method: 'POST' }), { user: null })
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

