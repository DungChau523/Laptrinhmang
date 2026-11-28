export function mergeMessages(current, incoming) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id)
}

function isMessage(value) {
  return value && Number.isInteger(value.id) && typeof value.content === 'string' && typeof value.username === 'string'
}

const FATAL_CLOSE_CODES = new Set([1000, 4400, 4401, 4403])

export function createChatConnection({
  url,
  loadHistory,
  onStatus,
  onError,
  onHistory,
  onMessage,
  onExpired = () => {},
  onSending = () => {},
  onSent = () => {},
  WebSocketImpl = WebSocket,
  reconnectDelayMs = 1000,
  maxReconnectDelayMs = 15000,
  maxReconnectAttempts = 10,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  windowImpl = typeof window !== 'undefined' ? window : null,
}) {
  let active = true
  let pending = false
  let ws = null
  let controller = null
  let retryTimer = null
  let attempt = 0

  function sending(value) { pending = value; onSending(value) }
  function clearRetry() {
    if (retryTimer !== null) {
      clearTimeoutImpl(retryTimer)
      retryTimer = null
    }
  }

  function scheduleReconnect() {
    if (!active || retryTimer !== null) return
    if (attempt >= maxReconnectAttempts) {
      onStatus('Mất kết nối — bấm "Kết nối lại" hoặc rời phòng và vào lại')
      return
    }
    const delay = Math.min(reconnectDelayMs * 2 ** attempt, maxReconnectDelayMs)
    attempt += 1
    onStatus(`Mất kết nối — đang tự động kết nối lại sau ${Math.max(1, Math.ceil(delay / 1000))}s...`)
    retryTimer = setTimeoutImpl(() => {
      retryTimer = null
      if (active) connect()
    }, delay)
    retryTimer?.unref?.()
  }

  function connect() {
    if (!active) return
    clearRetry()
    controller?.abort()
    const localController = new AbortController()
    controller = localController
    const socket = new WebSocketImpl(url)
    ws = socket
    onStatus(attempt > 0 ? `Đang kết nối lại (lần ${attempt})...` : 'Đang kết nối...')

    socket.onopen = async () => {
      if (!active || ws !== socket) return
      const reconnected = attempt > 0
      attempt = 0
      clearRetry()
      if (reconnected) onError('')
      onStatus('Đã kết nối')
      try {
        const history = await loadHistory(localController.signal)
        if (!Array.isArray(history) || !history.every(isMessage)) throw new Error('Invalid history')
        if (active && ws === socket && !localController.signal.aborted) onHistory(history)
      } catch (e) {
        if (active && ws === socket && !localController.signal.aborted && e.name !== 'AbortError') {
          onError('Không tải được lịch sử tin nhắn. Bạn vẫn có thể chat trong phòng.')
        }
      }
    }

    socket.onmessage = event => {
      if (!active || ws !== socket) return
      try {
        const message = JSON.parse(event.data)
        if (message?.error) {
          sending(false)
          onError(typeof message.error === 'string' ? message.error : JSON.stringify(message.error))
        } else if (isMessage(message)) {
          if (pending && message.is_own === true) {
            sending(false)
            onSent()
            onError('')
          }
          onMessage(message)
        } else {
          sending(false)
          onError('Dữ liệu tin nhắn từ máy chủ không hợp lệ.')
        }
      } catch {
        sending(false)
        onError('Dữ liệu tin nhắn từ máy chủ không hợp lệ.')
      }
    }

    socket.onerror = () => {
      if (!active || ws !== socket) return
      sending(false)
      onError('Không thể kết nối. Kiểm tra mạng, backend và quyền truy cập phòng.')
    }

    socket.onclose = event => {
      if (!active || ws !== socket) return
      sending(false)
      localController.abort()
      const code = event?.code
      if (code === 4401) {
        clearRetry()
        active = false
        windowImpl?.removeEventListener?.('online', handleOnline)
        onStatus('Phiên đăng nhập đã hết hạn')
        onExpired()
        return
      }
      if (FATAL_CLOSE_CODES.has(code)) {
        clearRetry()
        onStatus('Mất kết nối — không thể truy cập phòng')
        return
      }
      scheduleReconnect()
    }
  }

  function handleOnline() {
    if (!active) return
    if (!ws || ws.readyState !== 1) {
      attempt = 0
      connect()
    }
  }

  windowImpl?.addEventListener?.('online', handleOnline)
  connect()

  return {
    send(content) {
      if (!active || pending || !ws || ws.readyState !== 1 || !content.trim() || content.trim().length > 2000) return false
      try {
        sending(true)
        ws.send(JSON.stringify({ content: content.trim() }))
        onError('')
        return true
      } catch {
        sending(false)
        onError('Không gửi được tin nhắn. Nội dung vẫn được giữ trong ô nhập.')
        scheduleReconnect()
        return false
      }
    },
    reconnect() {
      if (!active) return
      attempt = 0
      clearRetry()
      const prev = ws
      ws = null
      prev?.close?.(1000)
      connect()
    },
    close() {
      if (!active) return
      active = false
      clearRetry()
      windowImpl?.removeEventListener?.('online', handleOnline)
      controller?.abort()
      const prev = ws
      ws = null
      prev?.close?.(1000)
    },
  }
}

export function createPresenceConnection({
  url,
  onSnapshot = () => {},
  onPresenceUpdate = () => {},
  onMessageNotify = () => {},
  onStatus = () => {},
  onExpired = () => {},
  WebSocketImpl = WebSocket,
  reconnectDelayMs = 1500,
  maxReconnectDelayMs = 15000,
  maxReconnectAttempts = 20,
  setTimeoutImpl = setTimeout,
  clearTimeoutImpl = clearTimeout,
  windowImpl = typeof window !== 'undefined' ? window : null,
}) {
  let active = true
  let ws = null
  let retryTimer = null
  let attempt = 0

  function clearRetry() {
    if (retryTimer !== null) {
      clearTimeoutImpl(retryTimer)
      retryTimer = null
    }
  }

  function scheduleReconnect() {
    if (!active || retryTimer !== null || attempt >= maxReconnectAttempts) return
    const delay = Math.min(reconnectDelayMs * 2 ** attempt, maxReconnectDelayMs)
    attempt += 1
    retryTimer = setTimeoutImpl(() => {
      retryTimer = null
      if (active) connect()
    }, delay)
    retryTimer?.unref?.()
  }

  function connect() {
    if (!active) return
    clearRetry()
    const socket = new WebSocketImpl(url)
    ws = socket

    socket.onopen = () => {
      if (!active || ws !== socket) return
      attempt = 0
      clearRetry()
      onStatus(true)
    }

    socket.onmessage = event => {
      if (!active || ws !== socket) return
      try {
        const data = JSON.parse(event.data)
        if (!data || typeof data !== 'object') return
        if (data.type === 'presence_snapshot' && Array.isArray(data.online)) {
          onSnapshot(data.online.filter(name => typeof name === 'string'))
        } else if (data.type === 'presence_update' && typeof data.username === 'string') {
          onPresenceUpdate(data.username, Boolean(data.online))
        } else if (data.type === 'message_notify' && isMessage(data.message)) {
          onMessageNotify(data.message)
        }
      } catch {
        // Ignore malformed presence packets.
      }
    }

    socket.onclose = event => {
      if (!active || ws !== socket) return
      onStatus(false)
      const code = event?.code
      if (code === 4401) {
        clearRetry()
        active = false
        windowImpl?.removeEventListener?.('online', handleOnline)
        onExpired()
        return
      }
      if (!FATAL_CLOSE_CODES.has(code)) scheduleReconnect()
    }
  }

  function handleOnline() {
    if (!active) return
    if (!ws || ws.readyState !== 1) {
      attempt = 0
      connect()
    }
  }

  windowImpl?.addEventListener?.('online', handleOnline)
  connect()

  return {
    close() {
      if (!active) return
      active = false
      clearRetry()
      windowImpl?.removeEventListener?.('online', handleOnline)
      const prev = ws
      ws = null
      prev?.close?.(1000)
    },
  }
}
