import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAuth } from '../src/authValidation.js'
import { createChatConnection, createPresenceConnection, mergeMessages } from '../src/chatConnection.js'

const valid = { username: 'alice', email: 'alice@example.com', password: 'Forest-839!', confirmPassword: 'Forest-839!' }
test('registration validates required fields, username, email and passwords', () => {
  for (const field of Object.keys(valid)) assert.equal(validateAuth({ ...valid, [field]: ' ' }, true).field, field)
  for (const username of ['ab', 'a'.repeat(41), 'a b', 'có_dấu', 'alice@']) assert.equal(validateAuth({ ...valid, username }, true).field, 'username')
  assert.equal(validateAuth({ ...valid, email: 'wrong' }, true).field, 'email')
  assert.equal(validateAuth({ ...valid, password: 'short' }, true).field, 'password')
  assert.equal(validateAuth({ ...valid, confirmPassword: 'different' }, true).field, 'confirmPassword')
  assert.equal(validateAuth(valid, true), null)
  assert.equal(validateAuth({ username: 'an', password: 'oldpwd' }, false), null)
})

class FakeSocket {
  static last
  constructor() { FakeSocket.last = this; this.readyState = 0; this.sent = [] }
  send(data) { if (this.failSend) throw new Error('Disconnected'); this.sent.push(data) }
  close(code) { this.closeCode = code; this.readyState = 3; this.onclose?.({ code }) }
  open() { this.readyState = 1; return this.onopen() }
  message(value) { this.onmessage({ data: JSON.stringify(value) }) }
}
const msg = id => ({ id, username: 'alice', content: 'hello', created_at: '2026-11-23T00:00:00Z' })
function setup(loadHistory = async () => []) {
  const state = { messages: [], errors: [], statuses: [], expired: 0, sending: false, sent: 0 }
  const connection = createChatConnection({
    url: 'ws://localhost/ws/chat/test/', WebSocketImpl: FakeSocket, loadHistory,
    onHistory: history => { state.messages = mergeMessages(state.messages, history) },
    onMessage: message => { state.messages = mergeMessages(state.messages, [message]) },
    onStatus: status => state.statuses.push(status), onError: error => state.errors.push(error),
    onExpired: () => state.expired++,
    onSending: value => { state.sending = value }, onSent: () => state.sent++,
  })
  return { state, connection, ws: FakeSocket.last }
}
test('history and concurrent realtime merge, deduplicate and sort by id', async () => {
  let resolve
  const { state, ws } = setup(() => new Promise(done => { resolve = done }))
  const opened = ws.open()
  ws.message(msg(3)); ws.message(msg(2)); ws.message(msg(3))
  resolve([msg(1), msg(2)])
  await opened
  assert.deepEqual(state.messages.map(m => m.id), [1, 2, 3])
})
test('leaving aborts history, closes normally and ignores late callbacks', async () => {
  let resolve, signal
  const { state, ws, connection } = setup(s => { signal = s; return new Promise(done => { resolve = done }) })
  const opened = ws.open()
  connection.close()
  const before = structuredClone(state)
  assert.equal(signal.aborted, true)
  assert.equal(ws.closeCode, 1000)
  resolve([msg(1)]); await opened
  ws.message(msg(2)); ws.onerror(); ws.onclose({ code: 1006 })
  assert.deepEqual(state, before)
  assert.equal(connection.send('late'), false)
})
test('history HTTP error does not close socket and realtime still works', async () => {
  const { state, ws } = setup(async () => { throw new Error('500') })
  await ws.open()
  assert.match(state.errors.at(-1), /Không tải được lịch sử/)
  assert.equal(ws.readyState, 1)
  ws.message(msg(1))
  assert.equal(state.messages.length, 1)
})
test('AbortError is silent and empty history is accepted', async () => {
  const aborted = setup(async () => { throw new DOMException('Aborted', 'AbortError') })
  await aborted.ws.open()
  assert.equal(aborted.state.errors.length, 0)
  const empty = setup()
  await empty.ws.open()
  assert.deepEqual(empty.state.messages, [])
})
test('send guards blank, oversized, connecting and disconnected states', async () => {
  const { connection, ws } = setup()
  assert.equal(connection.send('hello'), false)
  await ws.open()
  for (const value of ['', '   ', 'x'.repeat(2001)]) assert.equal(connection.send(value), false)
  assert.equal(connection.send('  hello  '), true)
  assert.deepEqual(JSON.parse(ws.sent[0]), { content: 'hello' })
  assert.equal(connection.send('duplicate'), false)
  ws.message({ ...msg(1), is_own: true })
  assert.equal(connection.send('x'.repeat(2000)), true)
  ws.readyState = 3
  assert.equal(connection.send('offline'), false)
})
test('send race preserves draft by reporting failure and marks disconnected', async () => {
  const { connection, ws, state } = setup()
  await ws.open(); ws.failSend = true
  assert.equal(connection.send('draft'), false)
  assert.match(state.statuses.at(-1), /Mất kết nối/)
})
test('network close aborts history, session revocation reports expired', async () => {
  let signal, resolve
  const { state, ws } = setup(s => { signal = s; return new Promise(done => { resolve = done }) })
  const opened = ws.open()
  ws.onclose({ code: 1006 })
  assert.equal(signal.aborted, true)
  assert.match(state.statuses.at(-1), /Mất kết nối/)
  resolve([msg(1)]); await opened
  assert.deepEqual(state.messages, [])
  ws.onclose({ code: 4401 })
  assert.equal(state.expired, 1)
})
test('invalid server JSON and field errors show errors without crashing', async () => {
  const { state, ws } = setup()
  await ws.open()
  ws.onmessage({ data: '{' })
  ws.message({ error: { content: ['This field may not be blank.'] } })
  ws.message(null)
  assert.equal(state.errors.length, 3)
  assert.deepEqual(state.messages, [])
})

test('draft clears only on confirmation from the sending socket', async () => {
  const { state, ws, connection } = setup()
  await ws.open()
  connection.send('draft')
  assert.equal(state.sending, true)
  ws.message({ ...msg(1), is_own: false })
  assert.equal(state.sent, 0)
  assert.equal(state.sending, true)
  ws.message({ error: 'Server rejected the message' })
  assert.equal(state.sending, false)
  assert.equal(state.sent, 0)
  connection.send('retry')
  ws.message({ ...msg(2), is_own: true })
  assert.equal(state.sending, false)
  assert.equal(state.sent, 1)
})

function createFakeScheduler() {
  const tasks = []
  let nextId = 1
  return {
    tasks,
    setTimeoutImpl(fn, delay) {
      const task = { id: nextId++, fn, delay, cancelled: false }
      tasks.push(task)
      return task.id
    },
    clearTimeoutImpl(id) {
      const task = tasks.find(t => t.id === id)
      if (task) task.cancelled = true
    },
    runNext() {
      const task = tasks.find(t => !t.cancelled && !t.ran)
      assert.ok(task, 'Expected a scheduled reconnect timer')
      task.ran = true
      task.fn()
      return task
    },
    pendingCount() {
      return tasks.filter(t => !t.cancelled && !t.ran).length
    },
  }
}

test('auto-reconnects with exponential backoff and backfills missed history', async () => {
  const scheduler = createFakeScheduler()
  const sockets = []
  class TrackedSocket extends FakeSocket {
    constructor() { super(); sockets.push(this) }
  }
  let fetchCount = 0
  const state = { messages: [], statuses: [], errors: [] }
  const conn = createChatConnection({
    url: 'ws://localhost/ws/chat/test/',
    WebSocketImpl: TrackedSocket,
    reconnectDelayMs: 1000,
    maxReconnectDelayMs: 4000,
    setTimeoutImpl: scheduler.setTimeoutImpl,
    clearTimeoutImpl: scheduler.clearTimeoutImpl,
    loadHistory: async () => (++fetchCount === 1 ? [msg(1)] : [msg(1), msg(2), msg(3)]),
    onHistory: history => { state.messages = mergeMessages(state.messages, history) },
    onMessage: message => { state.messages = mergeMessages(state.messages, [message]) },
    onStatus: status => state.statuses.push(status),
    onError: error => state.errors.push(error),
  })

  await sockets[0].open()
  assert.deepEqual(state.messages.map(m => m.id), [1])

  // First drop -> 1000ms backoff
  sockets[0].onclose({ code: 1006 })
  assert.match(state.statuses.at(-1), /tự động kết nối lại/)
  const firstRetry = scheduler.runNext()
  assert.equal(firstRetry.delay, 1000)
  assert.equal(sockets.length, 2)

  // Second drop before opening -> 2000ms backoff
  sockets[1].onclose({ code: 1006 })
  const secondRetry = scheduler.runNext()
  assert.equal(secondRetry.delay, 2000)
  assert.equal(sockets.length, 3)

  // Reconnect succeeds -> reloads missed history and merges cleanly
  await sockets[2].open()
  assert.equal(state.statuses.at(-1), 'Đã kết nối')
  assert.deepEqual(state.messages.map(m => m.id), [1, 2, 3])
  conn.close()
})

test('auto-reconnect stops on 4401/4403/manual close and reacts immediately to online event', async () => {
  const scheduler = createFakeScheduler()
  const sockets = []
  class TrackedSocket extends FakeSocket {
    constructor() { super(); sockets.push(this) }
  }
  const listeners = new Map()
  const fakeWindow = {
    addEventListener(name, fn) { listeners.set(name, fn) },
    removeEventListener(name) { listeners.delete(name) },
  }
  const state = { expired: 0, statuses: [] }
  const conn = createChatConnection({
    url: 'ws://localhost/ws/chat/test/',
    WebSocketImpl: TrackedSocket,
    windowImpl: fakeWindow,
    setTimeoutImpl: scheduler.setTimeoutImpl,
    clearTimeoutImpl: scheduler.clearTimeoutImpl,
    loadHistory: async () => [],
    onHistory: () => {},
    onMessage: () => {},
    onStatus: s => state.statuses.push(s),
    onError: () => {},
    onExpired: () => state.expired++,
  })

  await sockets[0].open()
  sockets[0].readyState = 3
  sockets[0].onclose({ code: 1006 })
  assert.equal(scheduler.pendingCount(), 1)

  // Browser 'online' event triggers immediate reconnect and cancels backoff timer
  listeners.get('online')()
  assert.equal(scheduler.pendingCount(), 0)
  assert.equal(sockets.length, 2)

  // 4403 forbidden stops reconnect completely
  sockets[1].onclose({ code: 4403 })
  assert.equal(scheduler.pendingCount(), 0)

  // Manual reconnect() opens a fresh socket
  conn.reconnect()
  assert.equal(sockets.length, 3)
  sockets[2].onclose({ code: 4401 })
  assert.equal(state.expired, 1)
  assert.equal(scheduler.pendingCount(), 0)
  conn.close()
  assert.equal(listeners.has('online'), false)
})

test('createPresenceConnection tracks snapshot, online updates, notifications, and reconnects', () => {
  const scheduler = createFakeScheduler()
  const sockets = []
  class TrackedSocket extends FakeSocket {
    constructor() { super(); sockets.push(this) }
  }
  const state = { online: new Set(), notices: [], connected: [], expired: 0 }
  const presence = createPresenceConnection({
    url: 'ws://localhost/ws/presence/',
    WebSocketImpl: TrackedSocket,
    setTimeoutImpl: scheduler.setTimeoutImpl,
    clearTimeoutImpl: scheduler.clearTimeoutImpl,
    onSnapshot: list => { state.online = new Set(list) },
    onPresenceUpdate: (u, on) => { on ? state.online.add(u) : state.online.delete(u) },
    onMessageNotify: message => state.notices.push(message),
    onStatus: ok => state.connected.push(ok),
    onExpired: () => state.expired++,
  })

  sockets[0].open()
  assert.equal(state.connected.at(-1), true)
  sockets[0].message({ type: 'presence_snapshot', online: ['alice', 'binh'] })
  assert.deepEqual([...state.online].sort(), ['alice', 'binh'])

  sockets[0].message({ type: 'presence_update', username: 'binh', online: false })
  assert.deepEqual([...state.online], ['alice'])

  sockets[0].message({ type: 'message_notify', message: { ...msg(9), room: 'room-uuid' } })
  assert.equal(state.notices.length, 1)
  assert.equal(state.notices[0].room, 'room-uuid')

  // Unexpected close triggers auto-reconnect
  sockets[0].onclose({ code: 1006 })
  assert.equal(state.connected.at(-1), false)
  scheduler.runNext()
  assert.equal(sockets.length, 2)

  // 4401 triggers expired and stops reconnecting
  sockets[1].onclose({ code: 4401 })
  assert.equal(state.expired, 1)
  assert.equal(scheduler.pendingCount(), 0)
  presence.close()
})

