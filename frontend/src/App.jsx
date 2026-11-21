import { useEffect, useRef, useState } from 'react'
import './App.css'

export default function App() {
  const [username, setUsername] = useState('')
  const [room, setRoom] = useState('general')
  const [session, setSession] = useState(null)
  const [messages, setMessages] = useState([])
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('Chưa kết nối')
  const [error, setError] = useState('')
  const socket = useRef(null)
  const bottom = useRef(null)

  useEffect(() => {
    if (!session) return
    let active = true
    const controller = new AbortController()
    const ws = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/chat/${session.room}/?username=${encodeURIComponent(session.username)}`
    )
    socket.current = ws
    ws.onopen = async () => {
      if (!active) return
      setStatus('Đã kết nối')
      try {
        const response = await fetch(`/api/rooms/${session.room}/messages/`, { signal: controller.signal })
        if (!response.ok) throw new Error('Không tải được lịch sử tin nhắn.')
        const history = await response.json()
        if (active) setMessages(current => [...new Map([...history, ...current].map(m => [m.id, m])).values()].sort((a, b) => a.id - b.id))
      } catch (e) {
        if (active && e.name !== 'AbortError') setError(e.message)
      }
    }
    ws.onmessage = event => {
      if (!active) return
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        message = null
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        setSending(false)
        setError('Nhận được dữ liệu không hợp lệ từ máy chủ.')
        return
      }
      if (message.error) {
        setSending(false)
        setError(typeof message.error === 'string' ? message.error : JSON.stringify(message.error))
        return
      }
      if (message.id == null || typeof message.username !== 'string' || typeof message.content !== 'string') return
      if (message.is_own) {
        setSending(false)
        setContent('')
        setError('')
      }
      setMessages(current => current.some(m => m.id === message.id) ? current : [...current, message])
    }
    ws.onclose = () => { if (active) { setSending(false); setStatus('Mất kết nối — hãy rời phòng và vào lại') } }
    ws.onerror = () => { if (active) { setSending(false); setError('Không thể kết nối. Kiểm tra backend tại cổng 8000.') } }
    return () => { active = false; controller.abort(); ws.close(); socket.current = null }
  }, [session])

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages])

  function join(event) {
    event.preventDefault()
    if (!username.trim() || !/^[a-zA-Z0-9_-]{1,50}$/.test(room)) return
    setError('')
    setMessages([])
    setSending(false)
    setStatus('Đang kết nối...')
    setSession({ username: username.trim(), room })
  }

  function send(event) {
    event.preventDefault()
    const text = content.trim()
    if (!text || sending || socket.current?.readyState !== WebSocket.OPEN) return
    try {
      socket.current.send(JSON.stringify({ content: text }))
    } catch {
      setError('Không thể gửi tin nhắn.')
      return
    }
    setSending(true)
  }

  return (
    <main>
      <header><span className="badge">DJANGO + REACT</span><h1>Realtime Chat</h1><p>Chọn một phòng và bắt đầu trò chuyện.</p></header>
      {!session ? (
        <form className="card join" onSubmit={join}>
          <label>Tên hiển thị<input required maxLength={40} value={username} onChange={e => setUsername(e.target.value)} placeholder="Ví dụ: Minh" /></label>
          <label>Phòng chat<input required maxLength={50} pattern="[a-zA-Z0-9_-]{1,50}" value={room} onChange={e => setRoom(e.target.value)} /></label>
          <small>Tên phòng dùng chữ không dấu, số, dấu gạch ngang hoặc gạch dưới.</small>
          <button>Vào phòng</button>
          <p className="hint">Mở hai tab, dùng hai tên khác nhau và vào cùng phòng để thử realtime.</p>
        </form>
      ) : (
        <section className="card">
          <div className="room"><div><strong>#{session.room}</strong><small role="status">{status}</small></div><button className="secondary" onClick={() => { setSession(null); setSending(false); setError(''); setContent('') }}>Rời phòng</button></div>
          <div className="messages" role="log" aria-label="Tin nhắn">
            {messages.length === 0 && <p className="hint">Chưa có tin nhắn. Hãy gửi lời chào!</p>}
            {messages.map(message => <article className={(message.is_own ?? message.username === session.username) ? 'message own' : 'message'} key={message.id}><div><strong>{message.username}</strong><time>{new Date(message.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.content}</p></article>)}
            <div ref={bottom} />
          </div>
          <form className="compose" onSubmit={send}><input aria-label="Nội dung tin nhắn" placeholder="Nhập tin nhắn..." maxLength={2000} readOnly={sending} value={content} onChange={e => setContent(e.target.value)} /><button disabled={status !== 'Đã kết nối' || sending || !content.trim()}>Gửi</button></form>
        </section>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <footer>Bản demo local · Tên hiển thị tự nhập, chưa có đăng nhập</footer>
    </main>
  )
}

