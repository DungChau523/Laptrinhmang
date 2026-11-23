import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from './api'
import AuthForm from './AuthForm'
import { createChatConnection, mergeMessages } from './chatConnection'
import './App.css'

function ChatRoom({ room, user, onBack, onUpdated, connectionRef, onExpired }) {
  const [messages, setMessages] = useState([])
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('Đang kết nối...')
  const [error, setError] = useState('')
  const [memberError, setMemberError] = useState('')
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  const socket = useRef(null)
  const bottom = useRef(null)
  useEffect(() => {
    const connection = createChatConnection({
      url: `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/chat/${room.id}/`,
      loadHistory: signal => api(`/rooms/${room.id}/messages/`, { signal }),
      onStatus: setStatus, onError: setError,
      onSending: setSending, onSent: () => setContent(''),
      onHistory: history => setMessages(current => mergeMessages(current, history)),
      onMessage: message => setMessages(current => mergeMessages(current, [message])),
      onExpired,
    })
    socket.current = connection
    connectionRef.current = connection
    return () => {
      connection.close()
      socket.current = null
      if (connectionRef.current === connection) connectionRef.current = null
    }
  }, [room.id, connectionRef, onExpired])
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages])
  function send(event) {
    event.preventDefault()
    socket.current?.send(content)
  }
  async function addMember(event) {
    event.preventDefault()
    const form = event.currentTarget
    const username = new FormData(form).get('username').trim()
    if (!username) return
    setAdding(true)
    setMemberError('')
    setNotice('')
    try {
      const updated = await api(`/rooms/${room.id}/members/`, { method: 'POST', body: JSON.stringify({ username }) })
      onUpdated(updated)
      form.reset()
      setNotice(`Đã thêm ${username} vào phòng.`)
    } catch (e) { setMemberError(e.message) } finally { setAdding(false) }
  }
  return <section className="card">
    <div className="room"><div><strong>{room.name}</strong><small role="status">{status}</small></div><button className="secondary" onClick={() => { socket.current?.close(); onBack() }}>Rời phòng</button></div>
    <div className="members">
      <p><strong>Thành viên ({room.members.length}):</strong> {room.members.join(', ')}</p>
      {room.owner === user.username ? <form className="inline-form" onSubmit={addMember}>
        <label>Thêm bằng username<input name="username" aria-label="Username cần thêm" placeholder="Username đã đăng ký" required maxLength={150} /></label>
        <button disabled={adding}>{adding ? 'Đang thêm...' : 'Thêm thành viên'}</button>
      </form> : <small>Chủ phòng: {room.owner}. Chỉ chủ phòng được thêm thành viên.</small>}
      {memberError && <p className="error" role="alert">{memberError}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
    </div>
    <div className="messages" role="log" aria-label="Tin nhắn">
      {messages.length === 0 && <p className="hint">Chưa có tin nhắn. Hãy gửi lời chào!</p>}
      {messages.map(message => <article className={message.username === user.username ? 'message own' : 'message'} key={message.id}><div><strong>{message.username}</strong><time>{new Date(message.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</time></div><p>{message.content}</p></article>)}
      <div ref={bottom} />
    </div>
    <form className="compose" onSubmit={send}><input aria-label="Nội dung tin nhắn" placeholder="Nhập tin nhắn..." maxLength={2000} readOnly={sending} value={content} onChange={e => setContent(e.target.value)} /><button disabled={status !== 'Đã kết nối' || sending || !content.trim()}>{sending ? 'Đang gửi...' : 'Gửi'}</button></form>
    {error && <p className="error padded" role="alert">{error}</p>}
  </section>
}

function Rooms({ user, onLogout }) {
  const [rooms, setRooms] = useState([])
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const revision = useRef(0)
  const connectionRef = useRef(null)
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function refresh() {
      const version = revision.current
      try {
        const data = await api('/rooms/', { signal: controller.signal })
        if (active && version === revision.current) { setRooms(data); setLoaded(true) }
      } catch (e) { if (active && e.name !== 'AbortError') setError(e.message) }
    }
    refresh()
    const interval = setInterval(refresh, 5000)
    return () => { active = false; controller.abort(); clearInterval(interval) }
  }, [])
  async function create(event) {
    event.preventDefault()
    const form = event.currentTarget
    const name = new FormData(form).get('name').trim()
    if (!name) return
    setBusy(true)
    setError('')
    try {
      const room = await api('/rooms/', { method: 'POST', body: JSON.stringify({ name }) })
      revision.current++
      setRooms(current => [room, ...current])
      setSelected(room.id)
      form.reset()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function logout() {
    connectionRef.current?.close()
    connectionRef.current = null
    setSelected(null)
    setBusy(true)
    try { await api('/auth/logout/', { method: 'POST' }); onLogout() }
    catch (e) { setError(e.message); setBusy(false) }
  }
  const room = rooms.find(item => item.id === selected)
  return <>
    <div className="account"><span>Đăng nhập: <strong>{user.username}</strong></span><button className="secondary" disabled={busy} onClick={logout}>Đăng xuất</button></div>
    {error && <p className="error" role="alert">{error}</p>}
    {room ? <ChatRoom key={room.id} room={room} user={user} connectionRef={connectionRef} onExpired={onLogout} onBack={() => setSelected(null)} onUpdated={updated => { revision.current++; setRooms(current => current.map(item => item.id === updated.id ? updated : item)) }} /> : <>
      <form className="card create-room" onSubmit={create}>
        <h2>Tạo phòng chat</h2>
        <div className="inline-form"><label>Tên phòng<input name="name" placeholder="Ví dụ: Nhóm lập trình mạng" required maxLength={80} /></label><button disabled={busy}>Tạo phòng</button></div>
      </form>
      <section className="card room-list"><h2>Phòng của bạn</h2><p className="hint">Phòng được thêm sẽ xuất hiện tự động trong khoảng 5 giây.</p>
        {!loaded ? <p>Đang tải...</p> : rooms.length === 0 ? <p>Chưa có phòng. Hãy tạo phòng hoặc nhờ chủ phòng thêm username của bạn.</p> : rooms.map(item => <button key={item.id} className="room-item" onClick={() => { setSelected(item.id); setError('') }}><strong>{item.name}</strong><span>{item.members.length} thành viên · {item.owner === user.username ? 'Bạn là chủ phòng' : 'Chủ phòng: ' + item.owner}</span></button>)}
      </section>
    </>}
  </>
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const clearUser = useCallback(() => { setUser(null); setNotice('') }, [])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api('/auth/session/').then(data => { if (active) setUser(data.user) })
      .catch(e => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  return <main>
    <header><span className="badge">DJANGO + REACT</span><h1>Realtime Chat</h1><p>Tạo phòng riêng và trò chuyện cùng những người bạn thêm.</p></header>
    {notice && <p className="success" role="status">{notice}</p>}
    {loading ? <p>Đang tải phiên đăng nhập...</p> : error ? <p className="error" role="alert">{error} Hãy tải lại trang.</p> : user ? <Rooms key={user.username} user={user} onLogout={clearUser} /> : <AuthForm onLogin={(nextUser, message) => { setUser(nextUser); setNotice(message) }} />}
    <footer>Thử hai tài khoản bằng cửa sổ thường và cửa sổ ẩn danh.</footer>
  </main>
}

