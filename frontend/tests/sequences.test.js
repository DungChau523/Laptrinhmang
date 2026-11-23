import test from 'node:test'
import assert from 'node:assert/strict'
import { validateAuth } from '../src/authValidation.js'
import { createChatConnection, mergeMessages } from '../src/chatConnection.js'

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

