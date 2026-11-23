export function mergeMessages(current, incoming) {
  return [...new Map([...current, ...incoming].map(message => [message.id, message])).values()].sort((a, b) => a.id - b.id)
}

function isMessage(value) {
  return value && Number.isInteger(value.id) && typeof value.content === 'string' && typeof value.username === 'string'
}

export function createChatConnection({ url, loadHistory, onStatus, onError, onHistory, onMessage, onExpired = () => {}, WebSocketImpl = WebSocket }) {
  let active = true
  const controller = new AbortController()
  const ws = new WebSocketImpl(url)
  onStatus('Đang kết nối...')
  ws.onopen = async () => {
    if (!active) return
    onStatus('Đã kết nối')
    try {
      const history = await loadHistory(controller.signal)
      if (!Array.isArray(history) || !history.every(isMessage)) throw new Error('Invalid history')
      if (active && !controller.signal.aborted) onHistory(history)
    } catch (e) {
      if (active && !controller.signal.aborted && e.name !== 'AbortError') onError('Không tải được lịch sử tin nhắn. Bạn vẫn có thể chat trong phòng.')
    }
  }
  ws.onmessage = event => {
    if (!active) return
    try {
      const message = JSON.parse(event.data)
      if (message?.error) {
        onError(typeof message.error === 'string' ? message.error : JSON.stringify(message.error))
      } else if (isMessage(message)) onMessage(message)
      else onError('Dữ liệu tin nhắn từ máy chủ không hợp lệ.')
    } catch { onError('Dữ liệu tin nhắn từ máy chủ không hợp lệ.') }
  }
  ws.onerror = () => { if (active) onError('Không thể kết nối. Kiểm tra mạng, backend và quyền truy cập phòng.') }
  ws.onclose = event => {
    if (!active) return
    controller.abort()
    onStatus('Mất kết nối — hãy rời phòng và vào lại')
    if (event.code === 4401) onExpired()
  }
  return {
    send(content) {
      if (!active || ws.readyState !== 1 || !content.trim() || content.trim().length > 2000) return false
      try {
        ws.send(JSON.stringify({ content: content.trim() }))
        onError('')
        return true
      } catch {
        onStatus('Mất kết nối — hãy rời phòng và vào lại')
        onError('Không gửi được tin nhắn. Nội dung vẫn được giữ trong ô nhập.')
        return false
      }
    },
    close() {
      if (!active) return
      active = false
      controller.abort()
      ws.close(1000)
    },
  }
}

