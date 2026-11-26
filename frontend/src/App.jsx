import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, wsUrl } from './api'
import AdminConsole from './AdminConsole'
import AuthForm from './AuthForm'
import { createChatConnection, mergeMessages } from './chatConnection'
import { Avatar } from './components/Avatar'
import { Brand } from './components/Brand'
import { AvatarPickerDialog, ProfileDialog, ResetDialog } from './components/Dialogs'
import { Icon } from './components/Icon'
import SettingsView, { DEFAULT_PREFS, loadPrefs, savePrefs } from './SettingsView'

const AVATAR_COLORS = ['violet', 'blue', 'teal', 'orange']

function initials(name) {
  const parts = String(name || '?').trim().split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return String(name || '?').slice(0, 2).toUpperCase()
}

function avatarColor(seed) {
  let hash = 0
  for (const ch of String(seed || '')) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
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

function isAdminHash() {
  return window.location.hash === '#/admin'
}

function ChatPanel({ room, user, detailsOpen, onToggleDetails, onBack, onUpdated, connectionRef, onExpired }) {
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
  const [chatSearch, setChatSearch] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const socket = useRef(null)
  const bottom = useRef(null)
  const shouldScroll = useRef(true)

  useEffect(() => {
    shouldScroll.current = true
    const connection = createChatConnection({
      url: wsUrl(`/ws/chat/${room.id}/`),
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
    if (shouldScroll.current) bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  function send(event) {
    event?.preventDefault()
    socket.current?.send(content)
  }

  async function loadOlder() {
    if (!messages.length || loadingOlder) return
    setLoadingOlder(true)
    shouldScroll.current = false
    try {
      const older = await api(`/rooms/${room.id}/messages/?before_id=${messages[0].id}&limit=50`)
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

  const q = chatSearch.trim().toLowerCase()
  const visibleMessages = useMemo(
    () => (q ? messages.filter(m => m.content.toLowerCase().includes(q) || m.username.toLowerCase().includes(q)) : messages),
    [messages, q],
  )
  const connected = status === 'Đã kết nối'

  return (
    <>
      <section className="chat-panel">
        <header className="chat-header">
          <Avatar initials={initials(room.name)} color={avatarColor(room.id)} size="md" online={connected} />
          <div className="chat-header__identity">
            <strong>{room.name}</strong>
            <span className={connected ? '' : 'is-offline'} role="status">
              <i className={connected ? '' : 'dot--warn'} />
              {room.members.length} thành viên • {status}
            </span>
          </div>
          <div className="chat-header__actions">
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
              className={`icon-button ${searchOpen ? 'is-active' : ''}`}
              title="Tìm trong hội thoại"
              onClick={() => { setSearchOpen(v => !v); setChatSearch('') }}
            >
              <Icon name="search" size={18} />
            </button>
            <button
              type="button"
              className={`icon-button ${detailsOpen ? 'is-active' : ''}`}
              title="Thông tin phòng"
              onClick={onToggleDetails}
            >
              <Icon name="more" size={18} />
            </button>
            <button
              type="button"
              className="button button--outline button--sm"
              onClick={() => { socket.current?.close(); onBack() }}
            >
              Rời phòng
            </button>
          </div>
        </header>

        <div className="message-area" role="log" aria-label="Tin nhắn">
          {hasOlder && !q && (
            <div className="load-older-row">
              <button type="button" className="button button--outline button--sm" disabled={loadingOlder} onClick={loadOlder}>
                {loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
              </button>
            </div>
          )}

          {visibleMessages.length === 0 && (
            <p className="empty-state" style={{ margin: 'auto' }}>
              {q ? 'Không có tin nhắn khớp từ khóa.' : 'Chưa có tin nhắn. Hãy gửi lời chào đầu tiên!'}
            </p>
          )}

          {visibleMessages.map((entry, idx) => {
            const mine = entry.is_own ?? entry.username === user.username
            const day = formatDayLabel(entry.created_at)
            const prevDay = idx > 0 ? formatDayLabel(visibleMessages[idx - 1].created_at) : null
            return (
              <div key={entry.id}>
                {day && day !== prevDay && <div className="date-divider"><span>{day}</span></div>}
                <article className={`message-row ${mine ? 'message-row--mine' : ''}`}>
                  {!mine && <Avatar initials={initials(entry.username)} color={avatarColor(entry.username)} size="xs" />}
                  <div className={`message-content ${mine ? 'message-content--mine' : ''}`}>
                    {!mine && <div className="message-sender">{entry.username}</div>}
                    <p>{entry.content}</p>
                    <small className="message-time">
                      <time dateTime={entry.created_at}>{formatTime(entry.created_at)}</time>
                      {mine && <span className="read-check">✓✓</span>}
                    </small>
                  </div>
                </article>
              </div>
            )
          })}
          <div ref={bottom} />
        </div>

        {error && <p className="alert-banner alert-banner--error composer-alert" role="alert">{error}</p>}

        <footer className="message-composer-wrap">
          <form className="message-composer" onSubmit={send}>
            <textarea
              rows={1}
              aria-label="Nội dung tin nhắn"
              placeholder={`Nhắn tin cho ${room.name}...`}
              maxLength={2000}
              readOnly={sending}
              value={content}
              onChange={e => setContent(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  send()
                }
              }}
            />
            <button
              type="button"
              className="icon-button composer-emoji"
              onClick={() => setContent(v => `${v}${v ? ' ' : ''}😊`)}
              title="Chèn biểu tượng cảm xúc"
            >
              <Icon name="smile" size={20} />
            </button>
            <button
              type="submit"
              className="send-button"
              disabled={!connected || sending || !content.trim()}
              title="Gửi tin nhắn"
            >
              <Icon name="send" size={19} />
            </button>
          </form>
          <p className="composer-hint">
            <span>Enter để gửi • Shift + Enter để xuống dòng</span>
            <span>Mã hóa AES-256-GCM</span>
          </p>
        </footer>
      </section>

      {detailsOpen && (
        <aside className="details-panel">
          <h2>Thông tin phòng</h2>
          <p className="details-subtitle">Truy cập nhanh và kết nối</p>

          <div className="details-profile-card">
            <Avatar initials={initials(room.name)} color={avatarColor(room.id)} size="xl" />
            <strong>{room.name}</strong>
            <small>{room.members.length} thành viên • AES-256-GCM</small>
            <span><i className={connected ? '' : 'dot--warn'} />{connected ? 'Sẵn sàng' : status}</span>
          </div>

          <div className="details-section">
            <h3>KẾT NỐI</h3>
            <p className="detail-status"><i className={connected ? '' : 'dot--warn'} />Kết nối nội bộ an toàn</p>
            <p className="detail-muted">{location.protocol === 'https:' ? 'WSS • TLS' : 'WS • RFC 6455'}</p>
            <p className="latency-row">Mã hóa lưu trữ <strong>AES-256-GCM</strong></p>
          </div>

          <div className="details-section">
            <h3>THÀNH VIÊN ({room.members.length})</h3>
            {room.members.map(member => (
              <div className="member-row" key={member}>
                <Avatar initials={initials(member)} color="soft" size="sm" />
                <span>
                  <strong>{member === user.username ? `${member} (Bạn)` : member}</strong>
                  <small>{member === room.owner ? 'Chủ phòng' : 'Thành viên'}</small>
                </span>
              </div>
            ))}

            {room.owner === user.username ? (
              <form className="add-member-box" onSubmit={addMember}>
                <input name="username" aria-label="Username cần thêm" placeholder="Thêm bằng username..." required maxLength={150} />
                <button className="button button--primary button--sm button--full" disabled={adding}>
                  {adding ? 'Đang thêm...' : '+ Thêm thành viên'}
                </button>
              </form>
            ) : (
              <p className="detail-muted" style={{ marginTop: 10 }}>
                Chủ phòng: <strong>{room.owner}</strong>. Chỉ chủ phòng được thêm thành viên.
              </p>
            )}
            {memberError && <p className="alert-banner alert-banner--error" style={{ marginTop: 8 }} role="alert">{memberError}</p>}
            {notice && <p className="alert-banner alert-banner--success" style={{ marginTop: 8 }} role="status">{notice}</p>}
          </div>
        </aside>
      )}
    </>
  )
}

function PulseWorkspace({ user, onLogout, openAdminInitially = false }) {
  const [rooms, setRooms] = useState([])
  const [selected, setSelected] = useState(null)
  const [view, setView] = useState(openAdminInitially && user.is_admin ? 'admin' : 'chat')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [prefs, setPrefs] = useState(() => loadPrefs(user.username))
  const [profileOpen, setProfileOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const revision = useRef(0)
  const connectionRef = useRef(null)

  useEffect(() => {
    const syncHash = () => {
      if (isAdminHash()) {
        if (user.is_admin) {
          setView('admin')
        } else {
          window.history.replaceState(null, '', window.location.pathname)
          setView('chat')
        }
      }
    }
    syncHash()
    window.addEventListener('hashchange', syncHash)
    return () => window.removeEventListener('hashchange', syncHash)
  }, [user.is_admin])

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

  const updatePref = useCallback((key, value) => {
    setPrefs(current => {
      const next = { ...current, [key]: value }
      savePrefs(user.username, next)
      return next
    })
  }, [user.username])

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

  async function handleCreate(event) {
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
      window.history.replaceState(null, '', window.location.pathname)
      onLogout()
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  const openAdmin = () => {
    if (!user.is_admin) return
    window.location.hash = '#/admin'
    setView('admin')
  }

  const backToChat = () => {
    if (isAdminHash()) window.history.replaceState(null, '', window.location.pathname)
    setView('chat')
  }

  const profile = useMemo(() => {
    const displayName = (prefs.displayName || user.username).trim() || user.username
    return {
      username: user.username,
      displayName,
      initials: initials(displayName),
      avatarUrl: prefs.avatarUrl || '',
    }
  }, [prefs.displayName, prefs.avatarUrl, user.username])

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rooms.filter(item => {
      if (filter === 'owned' && item.owner !== user.username) return false
      if (filter === 'joined' && item.owner === user.username) return false
      if (!q) return true
      return item.name.toLowerCase().includes(q) || item.members.some(m => m.toLowerCase().includes(q))
    })
  }, [rooms, filter, query, user.username])

  const activeRoom = rooms.find(item => item.id === selected)

  if (view === 'admin' && user.is_admin) {
    return (
      <AdminConsole
        user={user}
        rooms={rooms}
        onCreateRoom={createRoomByName}
        onAddMember={addMemberToRoom}
        onOpenRoom={roomId => { setSelected(roomId); backToChat() }}
        onBackToChat={backToChat}
        onLogout={logout}
        initials={initials}
      />
    )
  }

  return (
    <div className="pulsechat-app">
      {view === 'settings' ? (
        <SettingsView
          user={user}
          profile={profile}
          preferences={prefs}
          onPreferenceChange={updatePref}
          onEditProfile={() => setProfileOpen(true)}
          onReset={() => setResetOpen(true)}
          onBackToChats={backToChat}
          onOpenAdmin={openAdmin}
          onLogout={logout}
          busy={busy}
        />
      ) : (
        <main className="messenger-screen">
          <header className="app-topbar">
            <Brand />
            <div className="app-topbar__right">
              <span className="connection-status"><i />Đã kết nối mạng nội bộ</span>
              <button type="button" className="topbar-profile-btn" onClick={() => setProfileOpen(true)} title="Hồ sơ cá nhân">
                <Avatar initials={profile.initials} imageUrl={profile.avatarUrl} size="sm" />
                <span>{profile.displayName}</span>
              </button>
              <button type="button" className="icon-button" disabled={busy} onClick={logout} title="Đăng xuất" aria-label="Đăng xuất">
                <Icon name="log-out" size={19} />
              </button>
            </div>
          </header>

          <div
            className={`messenger-body ${!detailsOpen || !activeRoom ? 'messenger-body--no-details' : ''} ${activeRoom ? 'messenger-body--has-room' : 'messenger-body--no-room'}`}
          >
            <nav className="app-rail" aria-label="Điều hướng chính">
              <div className="app-rail__main">
                <button type="button" className={filter === 'all' ? 'is-active' : ''} onClick={() => setFilter('all')} title="Tất cả tin nhắn">
                  <Icon name="mail" size={21} />
                </button>
                <button type="button" className={filter === 'owned' ? 'is-active' : ''} onClick={() => setFilter('owned')} title="Phòng của tôi">
                  <Icon name="contact" size={21} />
                </button>
                <button type="button" className={filter === 'joined' ? 'is-active' : ''} onClick={() => setFilter('joined')} title="Phòng tham gia">
                  <Icon name="users" size={21} />
                </button>
              </div>
              <div className="app-rail__bottom">
                {user.is_admin && (
                  <button type="button" onClick={openAdmin} title="AdminSF Console">
                    <Icon name="shield" size={21} />
                  </button>
                )}
                <button type="button" onClick={() => setView('settings')} title="Cài đặt">
                  <Icon name="settings" size={21} />
                </button>
                <button type="button" className="rail-profile" onClick={() => setProfileOpen(true)} title="Hồ sơ cá nhân">
                  <Avatar initials={profile.initials} imageUrl={profile.avatarUrl} size="sm" />
                </button>
              </div>
            </nav>

            <aside className="conversation-sidebar">
              <div className="conversation-sidebar__heading">
                <div>
                  <h1>Tin nhắn</h1>
                  <p>Phòng chat riêng tư & mã hóa</p>
                </div>
                <button
                  type="button"
                  className="create-button"
                  title="Tạo phòng chat mới"
                  onClick={() => setCreateOpen(open => !open)}
                >
                  <Icon name={createOpen ? 'x' : 'plus'} size={22} />
                </button>
              </div>

              {createOpen && (
                <form className="quick-create-room" onSubmit={handleCreate}>
                  <input name="name" placeholder="Tên phòng mới (VD: Nhóm đồ án)" required maxLength={80} autoFocus />
                  <button className="button button--primary button--sm button--full" disabled={busy}>
                    {busy ? 'Đang tạo...' : 'Tạo phòng'}
                  </button>
                </form>
              )}

              <label className="conversation-search">
                <Icon name="search" size={17} />
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm phòng hoặc thành viên" />
              </label>

              <div className="conversation-tabs" role="tablist" aria-label="Lọc phòng chat">
                {[
                  { id: 'all', label: 'Tất cả' },
                  { id: 'owned', label: 'Của tôi' },
                  { id: 'joined', label: 'Tham gia' },
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.id}
                    className={filter === tab.id ? 'is-active' : ''}
                    onClick={() => setFilter(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {error && <p className="alert-banner alert-banner--error" style={{ marginBottom: 8 }} role="alert">{error}</p>}

              <div className="conversation-list">
                {!loaded ? (
                  <div className="sidebar-empty">Đang tải danh sách phòng...</div>
                ) : filteredRooms.length === 0 ? (
                  <div className="sidebar-empty">
                    {rooms.length === 0
                      ? 'Chưa có phòng. Bấm + để tạo phòng hoặc nhờ chủ phòng thêm username của bạn.'
                      : 'Không tìm thấy phòng phù hợp.'}
                  </div>
                ) : (
                  filteredRooms.map(item => (
                    <button
                      key={item.id}
                      type="button"
                      className={`conversation-item ${selected === item.id ? 'conversation-item--active' : ''}`}
                      onClick={() => { setSelected(item.id); setError('') }}
                    >
                      <Avatar initials={initials(item.name)} color={avatarColor(item.id)} size="lg" />
                      <span className="conversation-item__main">
                        <span className="conversation-item__top">
                          <strong>{item.name}</strong>
                        </span>
                        <span className="conversation-item__preview">
                          {item.owner === user.username ? 'Bạn là chủ phòng' : `Chủ phòng: ${item.owner}`}
                        </span>
                      </span>
                      <span className="unread-count">{item.members.length}</span>
                    </button>
                  ))
                )}
              </div>

              <div className="discovery-card">
                <span className="discovery-card__icon"><Icon name="sparkles" size={17} /></span>
                <div>
                  <strong>Đồng bộ phòng tự động</strong>
                  <small>Tự động cập nhật phòng mới mỗi 5 giây</small>
                  <em><i />Đang hoạt động</em>
                </div>
              </div>
            </aside>

            {activeRoom ? (
              <ChatPanel
                key={activeRoom.id}
                room={activeRoom}
                user={user}
                detailsOpen={detailsOpen}
                onToggleDetails={() => setDetailsOpen(v => !v)}
                connectionRef={connectionRef}
                onExpired={onLogout}
                onBack={() => setSelected(null)}
                onUpdated={updated => {
                  revision.current++
                  setRooms(current => current.map(item => (item.id === updated.id ? updated : item)))
                }}
              />
            ) : (
              <section className="chat-empty-panel">
                <div className="chat-empty-card">
                  <span className="brand__mark" style={{ width: 54, height: 54, borderRadius: 16 }}>
                    <Icon name="sparkles" size={26} />
                  </span>
                  <h2>Chào mừng đến với PulseChat</h2>
                  <p>
                    Chọn một phòng bên trái để bắt đầu trò chuyện realtime, hoặc bấm nút dưới để tạo phòng mới và mời bạn bè bằng username.
                  </p>
                  <button type="button" className="button button--primary" onClick={() => setCreateOpen(true)}>
                    <Icon name="plus" size={18} /> Tạo phòng chat mới
                  </button>
                </div>
              </section>
            )}
          </div>
        </main>
      )}

      {profileOpen && (
        <ProfileDialog
          profile={profile}
          onClose={() => setProfileOpen(false)}
          onSave={name => {
            if (name.trim()) updatePref('displayName', name.trim())
            setProfileOpen(false)
          }}
          onChooseAvatar={() => setAvatarOpen(true)}
          onRemoveAvatar={() => updatePref('avatarUrl', '')}
        />
      )}

      {avatarOpen && (
        <AvatarPickerDialog
          profile={profile}
          onClose={() => setAvatarOpen(false)}
          onSave={url => { updatePref('avatarUrl', url); setAvatarOpen(false) }}
        />
      )}

      {resetOpen && (
        <ResetDialog
          onClose={() => setResetOpen(false)}
          onConfirm={() => {
            const fresh = { ...DEFAULT_PREFS, displayName: user.username }
            savePrefs(user.username, fresh)
            setPrefs(fresh)
            setResetOpen(false)
          }}
        />
      )}
    </div>
  )
}

export default function App() {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [adminPortal, setAdminPortal] = useState(() => isAdminHash())
  const [openAdminAfterLogin, setOpenAdminAfterLogin] = useState(false)

  const clearUser = useCallback(() => {
    setUser(null)
    setOpenAdminAfterLogin(false)
  }, [])

  useEffect(() => {
    const onHash = () => setAdminPortal(isAdminHash())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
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
        <span className="brand__mark" style={{ width: 52, height: 52, borderRadius: 15 }}>
          <Icon name="sparkles" size={26} />
        </span>
        <p style={{ color: 'var(--pc-muted)', fontSize: 14 }}>Đang tải phiên đăng nhập PulseChat...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="boot-screen">
        <span className="brand__mark" style={{ width: 52, height: 52, borderRadius: 15 }}>
          <Icon name="sparkles" size={26} />
        </span>
        <p className="alert-banner alert-banner--error" role="alert">{error} Hãy tải lại trang.</p>
      </div>
    )
  }

  if (!user) {
    return (
      <AuthForm
        adminPortal={adminPortal}
        onExitAdmin={() => {
          window.history.replaceState(null, '', window.location.pathname)
          setAdminPortal(false)
        }}
        onLogin={(nextUser, _message, fromAdmin) => {
          setOpenAdminAfterLogin(Boolean(fromAdmin && nextUser?.is_admin))
          setUser(nextUser)
        }}
      />
    )
  }

  return (
    <PulseWorkspace
      key={user.username}
      user={user}
      openAdminInitially={openAdminAfterLogin || (adminPortal && Boolean(user.is_admin))}
      onLogout={clearUser}
    />
  )
}
