import test from 'node:test'
import assert from 'node:assert/strict'
import { api, resetCsrfToken } from '../src/api.js'

test('API distinguishes network, CSRF, retry delay and cancellation', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  resetCsrfToken()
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
    resetCsrfToken()
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('API prefers fresh same-origin csrftoken cookie over stale memory token', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  resetCsrfToken()
  globalThis.document = { cookie: 'csrftoken=old-token' }
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ user: null, csrfToken: 'old-token' }))
    await api('/auth/session/')

    // Another tab logs in and rotates the browser csrftoken cookie.
    globalThis.document = { cookie: 'other=1; csrftoken=rotated-token' }
    let sentToken = ''
    globalThis.fetch = async (_url, options) => {
      sentToken = options.headers['X-CSRFToken']
      return new Response(JSON.stringify({ id: 'r1' }))
    }
    await api('/rooms/', { method: 'POST', body: JSON.stringify({ name: 'Team' }) })
    assert.equal(sentToken, 'rotated-token')
  } finally {
    resetCsrfToken()
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('API bootstraps missing CSRF and retries once on csrf_failed 403', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  resetCsrfToken()
  globalThis.document = { cookie: '' }
  try {
    const calls = []
    globalThis.fetch = async (url, options) => {
      calls.push({ url, method: options.method || 'GET', token: options.headers?.['X-CSRFToken'] || '' })
      if (url === '/api/auth/session/') {
        const nextToken = calls.filter(c => c.url === '/api/auth/session/').length === 1 ? 'stale-token' : 'fresh-token'
        globalThis.document = { cookie: `csrftoken=${nextToken}` }
        return new Response(JSON.stringify({ user: null, csrfToken: nextToken }))
      }
      if (options.headers['X-CSRFToken'] === 'stale-token') {
        return new Response(JSON.stringify({ error: 'Phiên làm việc không hợp lệ.', code: 'csrf_failed' }), { status: 403 })
      }
      return new Response(JSON.stringify({ username: 'alice', csrfToken: 'fresh-token' }))
    }

    const res = await api('/auth/login/', { method: 'POST', body: JSON.stringify({ username: 'alice', password: 'pw' }) })
    assert.equal(res.username, 'alice')
    assert.deepEqual(
      calls.map(c => `${c.method} ${c.url} (${c.token})`),
      [
        'GET /api/auth/session/ ()',
        'POST /api/auth/login/ (stale-token)',
        'GET /api/auth/session/ ()',
        'POST /api/auth/login/ (fresh-token)',
      ],
    )

    // Persistent csrf_failed should fail after a single retry instead of looping.
    let loginAttempts = 0
    globalThis.fetch = async url => {
      if (url === '/api/auth/session/') return new Response(JSON.stringify({ user: null, csrfToken: 'still-bad' }))
      loginAttempts += 1
      return new Response(JSON.stringify({ error: 'Phiên làm việc không hợp lệ.', code: 'csrf_failed' }), { status: 403 })
    }
    await assert.rejects(api('/auth/login/', { method: 'POST' }), e => e.status === 403 && /Phiên/.test(e.message))
    assert.equal(loginAttempts, 2)
  } finally {
    resetCsrfToken()
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

