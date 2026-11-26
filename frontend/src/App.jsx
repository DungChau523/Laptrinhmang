import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import AdminConsole from './AdminConsole'
import AuthForm from './AuthForm'
import { createChatConnection, mergeMessages } from './chatConnection'
import SettingsView, { loadPrefs } from './SettingsView'
import './App.css'

const AVATAR_PALETTE = ['#8178f2', '#635bdb', '#29b87d', '#ffb840', '#4a40c1']

function initials(name) {
  const parts = String(name || '?').trim().split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return String(name || '?').slice(0, 2).toUpperCase()
}

function avatarColor(seed) {
  let hash = 0
  for (const ch of String(seed || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length]
}

function formatTime(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}

function formatDayLabel(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const today = new Date()
  if (d.toDateString() === today.toDateString()) return 'HÔM NAY'
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function ChatRoom({ room, user, compact, onBack, onUpdated, connectionRef, onExpired }) {
  const [messages, setMessages] = useState([])
  const [content, setContent] = useState('')
  const [sending, setSending] = useState(false)
  const [status, setStatus] = useState('Đang kết nối...')
  const [error, setError] = useState('')
  const [memberError, setMemberError] = useState('')
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [hasOlder, setHasOlder] = useState(false)
  const [showDetails, setShowDetails] = useState(true)
  const [chatSearch, setChatSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const socket = useRef(null)
  const bottom = useRef(null)
  const shouldScroll = useRef(true)

  useEffect(() => {
    shouldScroll.current = true
    const connection = createChatConnection({
      url: `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/chat/${room.id}/`,
      loadHistory: signal => api(`/rooms/${room.id}/messages/?limit=50`, { signal }),
      onStatus: setStatus,
      onError: setError,
      onSending: setSending,
      onSent: () => setContent(''),
      onHistory: history => {
        setHasOlder(history.length >= 50)
        setMessages(current => mergeMessages(current, history))
      },
      onMessage: message => {
        shouldScroll.current = true
        setMessages(current => mergeMessages(current, [message]))
      },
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

  useEffect(() => {
    if (shouldScroll.current) {
      bottom.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [messages])

  function send(event) {
    event.preventDefault()
    socket.current?.send(content)
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      socket.current?.send(content)
    }
  }

  async function loadOlder() {
    if (!messages.length || loadingOlder) return
    setLoadingOlder(true)
    shouldScroll.current = false
    try {
      const oldestId = messages[0].id
      const older = await api(`/rooms/${room.id}/messages/?before_id=${oldestId}&limit=50`)
      setHasOlder(older.length >= 50)
      if (older.length) setMessages(current => mergeMessages(older, current))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoadingOlder(false)
    }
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
      const updated = await api(`/rooms/${room.id}/members/`, {
        method: 'POST',
        body: JSON.stringify({ username }),
      })
      onUpdated(updated)
      form.reset()
      setNotice(`Đã thêm ${username} vào phòng.`)
    } catch (e) {
      setMemberError(e.message)
    } finally {
      setAdding(false)
    }
  }

  const query = chatSearch.trim().toLowerCase()
  const visibleMessages = useMemo(
    () => (query ? messages.filter(m => m.content.toLowerCase().includes(query) || m.username.toLowerCase().includes(query)) : messages),
    [messages, query],
  )

  const connected = status === 'Đã kết nối'

  return (
    <div className="chat-workspace">
      <section className="chat-canvas">
        <header className="chat-header">
          <div className="chat-header-left">
            <div className="room-avatar" style={{ background: avatarColor(room.id) }}>
              {initials(room.name)}
            </div>
            <div>
              <div className="chat-title">{room.name}</div>
              <div className="chat-status-row" role="status">
                <span className={`status-dot ${connected ? 'online' : 'amber'}`} />
                <span className={connected ? 'text-online' : 'muted-sm'}>
                  {room.members.length} thành viên • {status}
                </span>
              </div>
            </div>
          </div>

          <div className="chat-header-actions">
            {searchOpen && (
              <input
                className="chat-search-input"
                placeholder="Tìm tin nhắn..."
                value={chatSearch}
                onChange={e => setChatSearch(e.target.value)}
              />
            )}
            <button
              type="button"
              className="icon-btn"
              title="Tìm trong hội thoại"
              onClick={() => { setSearchOpen(v => !v); setChatSearch('') }}
            >
              ⌕
            </button>
            <button
              type="button"
              className={showDetails ? 'icon-btn active' : 'icon-btn'}
              title="Thông tin phòng"
              onClick={() => setShowDetails(v => !v)}
            >
              •••
            </button>
            <button
              type="button"
              className="btn-outline sm"
              onClick={() => { socket.current?.close(); onBack() }}
            >
              Rời phòng
            </button>
          </div>
        </header>

        <div className={compact ? 'messages-scroll compact' : 'messages-scroll'} role="log" aria-label="Tin nhắn">
          {hasOlder && !query && (
            <div className="load-older-wrap">
              <button type="button" className="btn-outline sm" disabled={loadingOlder} onClick={loadOlder}>
                {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
              </button>
            </div>
          )}

          {visibleMessages.length === 0 && (
            <div className="empty-messages">
              <div className="empty-glyph">✦</div>
              <p>{query ? 'Không có tin nhắn khớp từ khóa.' : 'Chưa có tin nhắn. Hãy gửi lời chào đầu tiên!'}</p>
            </div>
          )}

          {visibleMessages.map((message, idx) => {
            const own = message.is_own ?? message.username === user.username
            const day = formatDayLabel(message.created_at)
            const prevDay = idx > 0 ? formatDayLabel(visibleMessages[idx - 1].created_at) : null
            return (
              <div key={message.id} className="message-group">
                {day && day !== prevDay && (
                  <div className="date-pill"><span>{day}</span></div>
                )}
                <article className={own ? 'bubble-row own' : 'bubble-row'}>
                  {!own && (
                    <div className="avatar-circle xs" style={{ background: avatarColor(message.username) }}>
                      {initials(message.username)}
                    </div>
                  )}
                  <div className={own ? 'bubble own' : 'bubble'}>
                    {!own && <div className="bubble-sender">{message.username}</div>}
                    <p>{message.content}</p>
                    <div className="bubble-meta">
                      <time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
                      {own && <span className="checks">✓✓</span>}
                    </div>
                  </div>
                </article>
              </div>
            )
          })}
          <div ref={bottom} />
        </div>

        {error && <p className="alert-error composer-alert" role="alert">{error}</p>}

        <form className="composer-wrap" onSubmit={send}>
          <div className="composer-box">
            <textarea
              rows={1}
              aria-label="Nội dung tin nhắn"
              placeholder={`Nhắn tin cho ${room.name}...`}
              maxLength={2000}
              readOnly={sending}
              value={content}
              onChange={e => setContent(e.target.value)}
              onKeyDown={handleKeyDown}
            />
            <button
              className="send-btn"
              title="Gửi tin nhắn"
              disabled={!connected || sending || !content.trim()}
            >
              {sending ? '…' : '➤'}
            </button>
          </div>
          <div className="composer-hint">
            <span>Enter để gửi • Shift + Enter để xuống dòng</span>
            <span>Mã hóa AES-256-GCM</span>
          </div>
        </form>
      </section>

      {showDetails && (
        <aside className="details-panel">
          <div className="details-head">
            <h3>Thông tin phòng</h3>
            <p>Truy cập nhanh và kết nối</p>
          </div>

          <div className="details-profile-card">
            <div className="room-avatar lg" style={{ background: avatarColor(room.id) }}>
              {initials(room.name)}
            </div>
            <strong>{room.name}</strong>
            <span className="muted-sm">{room.members.length} thành viên • AES-256-GCM</span>
            <div className="details-online-row">
              <span className={`status-dot ${connected ? 'online' : 'amber'}`} />
              <span className={connected ? 'text-online' : 'muted-sm'}>
                {connected ? 'Sẵn sàng' : status}
              </span>
            </div>
          </div>

          <div className="details-section">
            <div className="details-section-label">KẾT NỐI</div>
            <div className="connection-card">
              <div className="conn-top">
                <span className={`status-dot ${connected ? 'online' : 'amber'}`} />
                <strong>Kết nối nội bộ an toàn</strong>
              </div>
              <div className="conn-row"><span>Giao thức</span><span>{location.protocol === 'https:' ? 'WSS • TLS' : 'WS • RFC 6455'}</span></div>
              <div className="conn-row"><span>Mã hóa DB</span><span className="text-online">AES-256-GCM</span></div>
            </div>
          </div>

          <div className="details-section">
            <div className="details-section-label">THÀNH VIÊN ({room.members.length})</div>
            <div className="member-cards">
              {room.members.map(member => (
                <div key={member} className="member-card">
                  <div className="avatar-circle sm tint">{initials(member)}</div>
                  <div>
                    <strong>{member === user.username ? `${member} (Bạn)` : member}</strong>
                    <span>{member === room.owner ? 'Chủ phòng' : 'Thành viên'}</span>
                  </div>
                </div>
              ))}
            </div>

            {room.owner === user.username ? (
              <form className="add-member-form" onSubmit={addMember}>
                <label className="field">
                  <span>Thêm bằng username</span>
                  <input
                    name="username"
                    aria-label="Username cần thêm"
                    placeholder="Nhập username đã đăng ký"
                    required
                    maxLength={150}
                  />
                </label>
                <button className="btn-primary full sm" disabled={adding}>
                  {adding ? 'Đang thêm...' : '+ Thêm thành viên'}
                </button>
              </form>
            ) : (
              <p className="muted-xs">Chủ phòng: <strong>{room.owner}</strong>. Chỉ chủ phòng được thêm thành viên.</p>
            )}
            {memberError && <p className="alert-error sm" role="alert">{memberError}</p>}
            {notice && <p className="alert-success sm" role="status">{notice}</p>}
          </div>
        </aside>
      )}
    </div>
  )
}

function PulseWorkspace({ user, onLogout, initialAdmin = false }) {
  const [rooms, setRooms] = useState([])
  const [selected, setSelected] = useState(null)
  const [view, setView] = useState(initialAdmin ? 'admin' : 'messages')
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [prefs, setPrefs] = useState(() => loadPrefs(user.username))
  const revision = useRef(0)
  const connectionRef = useRef(null)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function refresh() {
      const version = revision.current
      try {
        const data = await api('/rooms/', { signal: controller.signal })
        if (active && version === revision.current) {
          setRooms(data)
          setLoaded(true)
        }
      } catch (e) {
        if (active && e.name !== 'AbortError') setError(e.message)
      }
    }
    refresh()
    const interval = setInterval(refresh, 5000)
    return () => { active = false; controller.abort(); clearInterval(interval) }
  }, [])

  const createRoomByName = useCallback(async name => {
    const room = await api('/rooms/', { method: 'POST', body: JSON.stringify({ name }) })
    revision.current++
    setRooms(current => [room, ...current])
    return room
  }, [])

  const addMemberToRoom = useCallback(async (roomId, username) => {
    const updated = await api(`/rooms/${roomId}/members/`, {
      method: 'POST',
      body: JSON.stringify({ username }),
    })
    revision.current++
    setRooms(current => current.map(item => (item.id === updated.id ? updated : item)))
    return updated
  }, [])

  async function create(event) {
    event.preventDefault()
    const form = event.currentTarget
    const name = new FormData(form).get('name').trim()
    if (!name) return
    setBusy(true)
    setError('')
    try {
      const room = await createRoomByName(name)
      setSelected(room.id)
      setCreateOpen(false)
      form.reset()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    connectionRef.current?.close()
    connectionRef.current = null
    setSelected(null)
    setBusy(true)
    try {
      await api('/auth/logout/', { method: 'POST' })
      onLogout()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  const room = rooms.find(item => item.id === selected)
  const shownName = prefs.displayName || user.username

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rooms.filter(item => {
      if (filter === 'owned' && item.owner !== user.username) return false
      if (filter === 'joined' && item.owner === user.username) return false
      if (!q) return true
      return item.name.toLowerCase().includes(q) || item.members.some(m => m.toLowerCase().includes(q))
    })
  }, [rooms, filter, search, user.username])

  if (view === 'admin') {
    return (
      <AdminConsole
        user={user}
        rooms={rooms}
        onCreateRoom={createRoomByName}
        onAddMember={addMemberToRoom}
        onOpenRoom={roomId => { setSelected(roomId); setView('messages') }}
        onBackToChat={() => setView('messages')}
        onLogout={logout}
        initials={initials}
      />
    )
  }

  return (
    <div className="pulse-shell">
      <header className="pulse-topbar">
        <div className="brand-row compact">
          <div className="brand-mark">✦</div>
          <div>
            <div className="brand-title sm">PulseChat</div>
            <div className="brand-sub">ỨNG DỤNG CHAT • REALTIME</div>
          </div>
        </div>

        <div className="topbar-right">
          <div className="net-status">
            <span className="status-dot online" />
            <span>Đã kết nối mạng nội bộ</span>
          </div>
          <button type="button" className="btn-outline sm" onClick={() => setView('admin')}>
            Admin Console
          </button>
          <div className="topbar-user" title={`Tài khoản: ${user.username}`}>
            <div className="avatar-circle sm brand">{initials(shownName)}</div>
            <span>{shownName}</span>
          </div>
          <button type="button" className="btn-outline sm" disabled={busy} onClick={logout}>
            Đăng xuất
          </button>
        </div>
      </header>

      <div className="pulse-body">
        <nav className="icon-rail" aria-label="Điều hướng chính">
          <div className="rail-top">
            <button
              type="button"
              className={view === 'messages' ? 'rail-btn active' : 'rail-btn'}
              title="Tin nhắn & Phòng chat"
              onClick={() => setView('messages')}
            >
              ✉
            </button>
            <button
              type="button"
              className={view === 'settings' ? 'rail-btn active' : 'rail-btn'}
              title="Cài đặt ứng dụng"
              onClick={() => setView('settings')}
            >
              ⚙
            </button>
            <button
              type="button"
              className="rail-btn"
              title="AdminSF Console"
              onClick={() => setView('admin')}
            >
              ◫
            </button>
          </div>
          <button
            type="button"
            className="rail-avatar"
            title={`${shownName} (${user.username})`}
            onClick={() => setView('settings')}
          >
            {initials(shownName)}
          </button>
        </nav>

        {view === 'settings' ? (
          <SettingsView user={user} prefs={prefs} onChangePrefs={setPrefs} initials={initials} />
        ) : (
          <>
            <aside className="chat-list-panel">
              <div className="list-head">
                <div>
                  <h2>Tin nhắn</h2>
                  <p>Phòng chat riêng tư & mã hóa</p>
                </div>
                <button
                  type="button"
                  className="compose-plus"
                  title="Tạo phòng chat mới"
                  onClick={() => setCreateOpen(v => !v)}
                >
                  {createOpen ? '×' : '+'}
                </button>
              </div>

              {createOpen && (
                <form className="quick-create" onSubmit={create}>
                  <input
                    name="name"
                    placeholder="Tên phòng mới (VD: Nhóm đồ án)"
                    required
                    maxLength={80}
                    autoFocus
                  />
                  <button className="btn-primary full sm" disabled={busy}>
                    {busy ? 'Đang tạo...' : 'Tạo phòng'}
                  </button>
                </form>
              )}

              <div className="search-box">
                <span>⌕</span>
                <input
                  placeholder="Tìm phòng hoặc thành viên"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>

              <div className="filter-pills">
                {[
                  ['all', 'Tất cả'],
                  ['owned', 'Của tôi'],
                  ['joined', 'Tham gia'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={filter === key ? 'filter-pill active' : 'filter-pill'}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {error && <p className="alert-error sm" role="alert">{error}</p>}

              <div className="room-list-scroll">
                {!loaded ? (
                  <p className="muted-sm padded-sm">Đang tải danh sách phòng...</p>
                ) : filteredRooms.length === 0 ? (
                  <p className="muted-sm padded-sm">
                    {rooms.length === 0
                      ? 'Chưa có phòng. Bấm + để tạo phòng hoặc nhờ chủ phòng thêm username của bạn.'
                      : 'Không có phòng khớp bộ lọc.'}
                  </p>
                ) : (
                  filteredRooms.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      className={item.id === selected ? 'convo-item active' : 'convo-item'}
                      onClick={() => { setSelected(item.id); setError('') }}
                    >
                      <div className="room-avatar" style={{ background: avatarColor(item.id) }}>
                        {initials(item.name)}
                      </div>
                      <div className="convo-meta">
                        <div className="convo-top">
                          <strong>{item.name}</strong>
                          <span className="convo-count">{item.members.length}</span>
                        </div>
                        <div className="convo-sub">
                          {item.owner === user.username ? 'Bạn là chủ phòng' : `Chủ phòng: ${item.owner}`}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>

              <div className="discovery-card">
                <div className="discovery-icon">⌁</div>
                <div>
                  <strong>Đồng bộ phòng tự động</strong>
                  <p>Tự động cập nhật phòng mới mỗi 5 giây</p>
                  <div className="discovery-status">
                    <span className="status-dot online" />
                    <span>Đang hoạt động</span>
                  </div>
                </div>
              </div>
            </aside>

            {room ? (
              <ChatRoom
                key={room.id}
                room={room}
                user={user}
                compact={prefs.compactMode}
                connectionRef={connectionRef}
                onExpired={onLogout}
                onBack={() => setSelected(null)}
                onUpdated={updated => {
                  revision.current++
                  setRooms(current => current.map(item => (item.id === updated.id ? updated : item)))
                }}
              />
            ) : (
              <section className="chat-empty-state">
                <div className="empty-card">
                  <div className="brand-mark xl">✦</div>
                  <h2>Chào mừng đến với PulseChat</h2>
                  <p>
                    Chọn một phòng bên trái để bắt đầu trò chuyện realtime, hoặc tạo phòng mới và mời thành viên bằng username.
                  </p>
                  <div className="empty-actions">
                    <button type="button" className="btn-primary" onClick={() => setCreateOpen(true)}>
                      + Tạo phòng chat mới
                    </button>
                    <button type="button" className="btn-outline" onClick={() => setView('admin')}>
                      Mở AdminSF Console
                    </button>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [adminPortal, setAdminPortal] = useState(false)
  const [openAdminAfterLogin, setOpenAdminAfterLogin] = useState(false)

  const clearUser = useCallback(() => {
    setUser(null)
    setOpenAdminAfterLogin(false)
  }, [])

  useEffect(() => {
    let active = true
    api('/auth/session/')
      .then(data => { if (active) setUser(data.user) })
      .catch(e => { if (active) setError(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  if (loading) {
    return (
      <div className="boot-screen">
        <div className="brand-mark xl">✦</div>
        <p>Đang tải phiên đăng nhập PulseChat...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="boot-screen">
        <div className="brand-mark xl">✦</div>
        <p className="alert-error" role="alert">{error} Hãy tải lại trang.</p>
      </div>
    )
  }

  if (!user) {
    return (
      <AuthForm
        adminPortal={adminPortal}
        onTogglePortal={() => setAdminPortal(v => !v)}
        onLogin={(nextUser, _message, fromAdmin) => {
          setOpenAdminAfterLogin(Boolean(fromAdmin))
          setUser(nextUser)
        }}
      />
    )
  }

  return (
    <PulseWorkspace
      key={user.username}
      user={user}
      initialAdmin={openAdminAfterLogin}
      onLogout={clearUser}
    />
  )
}
