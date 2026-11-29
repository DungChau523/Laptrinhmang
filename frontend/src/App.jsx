import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, clearAuthToken, wsUrl } from './api'
import AdminConsole from './AdminConsole'
import AuthForm from './AuthForm'
import { createChatConnection, createPresenceConnection, mergeMessages } from './chatConnection'
import { Avatar } from './components/Avatar'
import { Brand } from './components/Brand'
import { AvatarPickerDialog, ProfileDialog, ResetDialog } from './components/Dialogs'
import { Icon } from './components/Icon'
import { playNotificationSound, showDesktopNotification } from './notifications'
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

function getPeerUsername(room, currentUsername) {
  if (!room?.is_direct) return ''
  return room.members.find(m => m !== currentUsername) || room.name
}

function getRoomDisplayName(room, currentUsername) {
  return room?.is_direct ? getPeerUsername(room, currentUsername) : room?.name || ''
}

function ChatPanel({
  room,
  user,
  onlineUsers,
  friendsData,
  detailsOpen,
  onToggleDetails,
  onBack,
  onUpdated,
  onOpenDirect,
  onSendFriendRequest,
  onAcceptFriend,
  connectionRef,
  onExpired,
}) {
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

  const displayName = getRoomDisplayName(room, user.username)
  const peerUsername = getPeerUsername(room, user.username)
  const avatarSeed = room.is_direct ? peerUsername : room.id

  const peerFriend = room.is_direct ? friendsData.friends.find(f => f.username === peerUsername) : null
  const peerIncoming = room.is_direct ? friendsData.incoming.find(r => r.username === peerUsername) : null
  const peerOutgoing = room.is_direct ? friendsData.outgoing.find(r => r.username === peerUsername) : null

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
  const peerOnline = room.is_direct && onlineUsers.has(peerUsername)
  const onlineMemberCount = room.members.filter(member => onlineUsers.has(member)).length
  const headerOnline = room.is_direct ? peerOnline : onlineMemberCount > 0

  return (
    <>
      <section className="chat-panel">
        <header className="chat-header">
          <button
            type="button"
            className="icon-button chat-back-btn"
            title="Quay lại danh sách"
            aria-label="Quay lại danh sách"
            onClick={() => { socket.current?.close(); onBack() }}
          >
            <Icon name="arrow-left" size={20} />
          </button>
          <Avatar initials={initials(displayName)} color={avatarColor(avatarSeed)} size="md" online={headerOnline} />
          <div className="chat-header__identity">
            <strong>{displayName}</strong>
            <span className={connected && headerOnline ? '' : 'is-offline'} role="status">
              <i className={connected && headerOnline ? '' : 'dot--warn'} />
              {room.is_direct
                ? `${peerOnline ? 'Đang hoạt động' : 'Ngoại tuyến'} • ${connected ? 'Kết nối ổn định' : status}`
                : `${onlineMemberCount}/${room.members.length} trực tuyến • ${status}`}
            </span>
          </div>
          <div className="chat-header__actions">
            {!connected && status.startsWith('Mất kết nối') && (
              <button
                type="button"
                className="button button--primary button--sm"
                onClick={() => socket.current?.reconnect()}
              >
                Kết nối lại
              </button>
            )}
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
              title={room.is_direct ? 'Thông tin hội thoại' : 'Thông tin phòng'}
              onClick={onToggleDetails}
            >
              <Icon name="more" size={18} />
            </button>
            <button
              type="button"
              className="button button--outline button--sm chat-leave-btn"
              onClick={() => { socket.current?.close(); onBack() }}
            >
              {room.is_direct ? 'Đóng' : 'Rời phòng'}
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
              placeholder={`Nhắn tin cho ${displayName}...`}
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
        <>
          <div className="details-backdrop" onClick={onToggleDetails} aria-hidden="true" />
          <aside className="details-panel">
            <div className="details-panel__head">
              <div>
                <h2>{room.is_direct ? 'Thông tin hội thoại' : 'Thông tin phòng'}</h2>
                <p className="details-subtitle">Truy cập nhanh và kết nối</p>
              </div>
              <button
                type="button"
                className="icon-button details-close-btn"
                onClick={onToggleDetails}
                title="Đóng thông tin"
                aria-label="Đóng thông tin"
              >
                <Icon name="x" size={18} />
              </button>
            </div>

          <div className="details-profile-card">
            <Avatar initials={initials(displayName)} color={avatarColor(avatarSeed)} size="xl" online={headerOnline} />
            <strong>{displayName}</strong>
            <small>{room.is_direct ? 'Trò chuyện riêng 1-1 • AES-256-GCM' : `${onlineMemberCount}/${room.members.length} trực tuyến • AES-256-GCM`}</small>
            <span>
              <i className={connected && headerOnline ? '' : 'dot--warn'} />
              {room.is_direct ? (peerOnline ? 'Đang hoạt động' : 'Ngoại tuyến') : connected ? 'Sẵn sàng' : status}
            </span>
          </div>

          <div className="details-section">
            <h3>KẾT NỐI</h3>
            <p className="detail-status"><i className={connected ? '' : 'dot--warn'} />{connected ? 'Tự động kết nối lại: Bật' : status}</p>
            <p className="detail-muted">{location.protocol === 'https:' ? 'WSS • TLS' : 'WS • RFC 6455'}</p>
            <p className="latency-row">Mã hóa lưu trữ <strong>AES-256-GCM</strong></p>
          </div>

          {room.is_direct ? (
            <div className="details-section">
              <h3>QUAN HỆ BẠN BÈ</h3>
              {peerFriend ? (
                <p className="detail-status"><i />Đã là bạn bè với @{peerUsername}</p>
              ) : peerIncoming ? (
                <button
                  type="button"
                  className="button button--primary button--sm button--full"
                  onClick={() => onAcceptFriend(peerIncoming.id)}
                >
                  Chấp nhận lời mời kết bạn
                </button>
              ) : peerOutgoing ? (
                <p className="detail-muted">Đã gửi lời mời kết bạn tới <strong>@{peerUsername}</strong>. Đang chờ phản hồi.</p>
              ) : (
                <button
                  type="button"
                  className="button button--primary button--sm button--full"
                  onClick={() => onSendFriendRequest(peerUsername)}
                >
                  <Icon name="user-plus" size={15} /> Thêm bạn bè (@{peerUsername})
                </button>
              )}
            </div>
          ) : (
            <div className="details-section">
              <h3>THÀNH VIÊN ({onlineMemberCount}/{room.members.length} ONLINE)</h3>
              {room.members.map(member => {
                const memberOnline = onlineUsers.has(member)
                return (
                <div className="member-row" key={member}>
                  <Avatar initials={initials(member)} color="soft" size="sm" online={memberOnline} />
                  <span>
                    <strong>{member === user.username ? `${member} (Bạn)` : member}</strong>
                    <small className={memberOnline ? 'status-online' : 'status-offline'}>
                      {member === room.owner ? 'Chủ phòng' : 'Thành viên'} • {memberOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                    </small>
                  </span>
                  {member !== user.username && (
                    <button
                      type="button"
                      className="icon-button member-row__dm"
                      title={`Nhắn tin riêng cho ${member}`}
                      onClick={() => onOpenDirect(member)}
                    >
                      <Icon name="message" size={16} />
                    </button>
                  )}
                </div>
                )
              })}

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
          )}
          </aside>
        </>
      )}
    </>
  )
}

function PulseWorkspace({ user, onLogout, openAdminInitially = false }) {
  const [rooms, setRooms] = useState([])
  const [friendsData, setFriendsData] = useState({ friends: [], incoming: [], outgoing: [] })
  const [selected, setSelected] = useState(null)
  const [view, setView] = useState(openAdminInitially && user.is_admin ? 'admin' : 'chat')
  const [sidebarMode, setSidebarMode] = useState('chats')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [createMode, setCreateMode] = useState('dm')
  const [friendUsername, setFriendUsername] = useState('')
  const [friendNotice, setFriendNotice] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth > 760 : true))
  const [detailsOpen, setDetailsOpen] = useState(() => (typeof window !== 'undefined' ? window.innerWidth > 1160 : true))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [prefs, setPrefs] = useState(() => loadPrefs(user.username))
  const [onlineUsers, setOnlineUsers] = useState(() => new Set([user.username]))
  const [presenceConnected, setPresenceConnected] = useState(false)
  const [unreadCounts, setUnreadCounts] = useState({})
  const [toast, setToast] = useState(null)
  const [profileOpen, setProfileOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const revision = useRef(0)
  const connectionRef = useRef(null)
  const presenceRef = useRef(null)
  const selectedRef = useRef(null)
  const roomsRef = useRef([])
  const prefsRef = useRef(prefs)
  const toastTimerRef = useRef(null)

  useEffect(() => { selectedRef.current = selected }, [selected])
  useEffect(() => { roomsRef.current = rooms }, [rooms])
  useEffect(() => { prefsRef.current = prefs }, [prefs])

  const selectRoom = useCallback(roomId => {
    setSelected(roomId)
    setError('')
    if (roomId && typeof window !== 'undefined' && window.innerWidth <= 760) {
      setSidebarOpen(false)
    }
    if (roomId) {
      setUnreadCounts(current => {
        if (!current[roomId]) return current
        const next = { ...current }
        delete next[roomId]
        return next
      })
    }
  }, [])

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
        const [roomData, relData] = await Promise.all([
          api('/rooms/', { signal: controller.signal }),
          api('/friends/', { signal: controller.signal }),
        ])
        if (active && version === revision.current) {
          setRooms(roomData)
          setFriendsData(relData)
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

  useEffect(() => {
    const presence = createPresenceConnection({
      url: wsUrl('/ws/presence/'),
      onStatus: setPresenceConnected,
      onSnapshot: list => setOnlineUsers(new Set([user.username, ...list])),
      onPresenceUpdate: (username, isOnline) => {
        setOnlineUsers(current => {
          const next = new Set(current)
          if (isOnline) next.add(username)
          else next.delete(username)
          return next
        })
      },
      onMessageNotify: msg => {
        const isCurrentRoom = selectedRef.current === msg.room
        const hidden = typeof document !== 'undefined' && document.hidden
        if (!isCurrentRoom) {
          setUnreadCounts(current => ({ ...current, [msg.room]: (current[msg.room] || 0) + 1 }))
        }
        const currentPrefs = prefsRef.current
        const knownRoom = roomsRef.current.find(r => r.id === msg.room)
        if (!knownRoom) {
          api('/rooms/').then(setRooms).catch(() => {})
        }
        const roomLabel = knownRoom ? getRoomDisplayName(knownRoom, user.username) : msg.username
        const previewText = currentPrefs.messagePreview
          ? msg.content.slice(0, 90)
          : 'Bạn có tin nhắn mới'

        if (!isCurrentRoom || hidden) {
          if (currentPrefs.notificationSound) playNotificationSound()
          if (currentPrefs.desktopNotifications && hidden) {
            showDesktopNotification({
              title: knownRoom && !knownRoom.is_direct ? `${msg.username} • ${roomLabel}` : msg.username,
              body: previewText,
              onClick: () => {
                setView('chat')
                setSidebarMode('chats')
                selectRoom(msg.room)
              },
            })
          }
          if (!isCurrentRoom) {
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
            setToast({
              id: msg.id,
              roomId: msg.room,
              title: knownRoom && !knownRoom.is_direct ? `${msg.username} trong ${roomLabel}` : msg.username,
              body: previewText,
            })
            toastTimerRef.current = setTimeout(() => setToast(null), 5000)
          }
        }
      },
      onExpired: onLogout,
    })
    presenceRef.current = presence
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
      presence.close()
      if (presenceRef.current === presence) presenceRef.current = null
    }
  }, [user.username, onLogout, selectRoom])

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

  const openDirectChat = useCallback(async username => {
    const clean = username.trim()
    if (!clean) return null
    setBusy(true)
    setError('')
    setFriendNotice('')
    try {
      const room = await api('/direct/', { method: 'POST', body: JSON.stringify({ username: clean }) })
      revision.current++
      setRooms(current => [room, ...current.filter(item => item.id !== room.id)])
      selectRoom(room.id)
      setSidebarMode('chats')
      setCreateOpen(false)
      return room
    } catch (e) {
      setError(e.message)
      return null
    } finally {
      setBusy(false)
    }
  }, [])

  const sendFriendRequest = useCallback(async username => {
    const clean = username.trim()
    if (!clean) return
    setBusy(true)
    setError('')
    setFriendNotice('')
    try {
      const res = await api('/friends/requests/', { method: 'POST', body: JSON.stringify({ username: clean }) })
      revision.current++
      setFriendsData({ friends: res.friends, incoming: res.incoming, outgoing: res.outgoing })
      setFriendNotice(res.message || `Đã gửi lời mời kết bạn tới ${clean}.`)
      setFriendUsername('')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }, [])

  const acceptFriend = useCallback(async id => {
    setBusy(true)
    setError('')
    setFriendNotice('')
    try {
      const rel = await api(`/friends/requests/${id}/accept/`, { method: 'POST' })
      revision.current++
      setFriendsData(rel)
      setFriendNotice('Đã chấp nhận lời mời kết bạn.')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }, [])

  const rejectFriend = useCallback(async id => {
    setBusy(true)
    setError('')
    setFriendNotice('')
    try {
      const rel = await api(`/friends/requests/${id}/reject/`, { method: 'POST' })
      revision.current++
      setFriendsData(rel)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }, [])

  const removeFriend = useCallback(async id => {
    setBusy(true)
    setError('')
    setFriendNotice('')
    try {
      const rel = await api(`/friends/${id}/remove/`, { method: 'POST' })
      revision.current++
      setFriendsData(rel)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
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

  async function handleQuickCreate(event) {
    event.preventDefault()
    const form = event.currentTarget
    const value = new FormData(form).get('value').trim()
    if (!value) return
    if (createMode === 'dm') {
      const opened = await openDirectChat(value)
      if (opened) form.reset()
      return
    }
    setBusy(true)
    setError('')
    try {
      const room = await createRoomByName(value)
      selectRoom(room.id)
      setCreateOpen(false)
      form.reset()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleFriendSubmit(event) {
    event.preventDefault()
    if (!friendUsername.trim()) return
    await sendFriendRequest(friendUsername)
  }

  async function logout() {
    connectionRef.current?.close()
    connectionRef.current = null
    presenceRef.current?.close()
    presenceRef.current = null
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
      if (filter === 'direct' && !item.is_direct) return false
      if (filter === 'groups' && item.is_direct) return false
      if (!q) return true
      const label = getRoomDisplayName(item, user.username).toLowerCase()
      return label.includes(q) || item.members.some(m => m.toLowerCase().includes(q))
    })
  }, [rooms, filter, query, user.username])

  const filteredFriends = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return friendsData.friends
    return friendsData.friends.filter(f => f.username.toLowerCase().includes(q))
  }, [friendsData.friends, query])

  const activeRoom = rooms.find(item => item.id === selected)
  const incomingCount = friendsData.incoming.length
  const totalUnread = Object.values(unreadCounts).reduce((sum, count) => sum + count, 0)
  const onlineFriendsCount = friendsData.friends.filter(f => onlineUsers.has(f.username)).length

  if (view === 'admin' && user.is_admin) {
    return (
      <AdminConsole
        user={user}
        rooms={rooms}
        onlineUsers={onlineUsers}
        presenceConnected={presenceConnected}
        onCreateRoom={createRoomByName}
        onAddMember={addMemberToRoom}
        onOpenRoom={roomId => { selectRoom(roomId); backToChat() }}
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
          online={presenceConnected}
          onlineCount={onlineUsers.size}
          onPreferenceChange={updatePref}
          onEditProfile={() => setProfileOpen(true)}
          onReset={() => setResetOpen(true)}
          onBackToChats={backToChat}
          onOpenAdmin={openAdmin}
          onLogout={logout}
          busy={busy}
        />
      ) : (
        <main className={`messenger-screen ${activeRoom ? 'messenger-screen--has-room' : 'messenger-screen--no-room'}`}>
          <header className="app-topbar">
            <div className="app-topbar__left">
              <button
                type="button"
                className={`icon-button sidebar-toggle-btn ${sidebarOpen ? 'is-active' : ''}`}
                onClick={() => setSidebarOpen(v => !v)}
                title={sidebarOpen ? 'Thu gọn thanh danh sách' : 'Mở thanh danh sách'}
                aria-label={sidebarOpen ? 'Thu gọn thanh danh sách' : 'Mở thanh danh sách'}
                aria-expanded={sidebarOpen}
              >
                <Icon name="panel-left" size={19} />
              </button>
              <Brand />
            </div>
            <div className="app-topbar__right">
              <span className={`connection-status ${presenceConnected ? '' : 'connection-status--warn'}`} role="status">
                <i className={presenceConnected ? '' : 'dot--warn'} />
                {presenceConnected ? `Trực tuyến • ${onlineUsers.size} đang online` : 'Đang kết nối lại...'}
              </span>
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
            className={`messenger-body ${!detailsOpen || !activeRoom ? 'messenger-body--no-details' : ''} ${activeRoom ? 'messenger-body--has-room' : 'messenger-body--no-room'} ${sidebarOpen ? 'messenger-body--sidebar-open' : 'messenger-body--sidebar-collapsed'}`}
          >
            <nav className="app-rail" aria-label="Điều hướng chính">
              <div className="app-rail__main">
                <button
                  type="button"
                  className={sidebarMode === 'chats' && filter !== 'groups' ? 'is-active' : ''}
                  onClick={() => { setSidebarOpen(true); setSidebarMode('chats'); setFilter('all'); setError(''); setFriendNotice('') }}
                  title="Tất cả tin nhắn"
                >
                  <Icon name="mail" size={21} />
                  {totalUnread > 0 && <span className="rail-badge">{totalUnread > 99 ? '99+' : totalUnread}</span>}
                </button>
                <button
                  type="button"
                  className={sidebarMode === 'friends' ? 'is-active' : ''}
                  onClick={() => { setSidebarOpen(true); setSidebarMode('friends'); setError(''); setFriendNotice('') }}
                  title="Bạn bè & Lời mời kết bạn"
                >
                  <Icon name="contact" size={21} />
                  {incomingCount > 0 && <span className="rail-badge">{incomingCount}</span>}
                </button>
                <button
                  type="button"
                  className={sidebarMode === 'chats' && filter === 'groups' ? 'is-active' : ''}
                  onClick={() => { setSidebarOpen(true); setSidebarMode('chats'); setFilter('groups'); setError(''); setFriendNotice('') }}
                  title="Phòng chat nhóm"
                >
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

            <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />
            <aside className="conversation-sidebar">
              {sidebarMode === 'friends' ? (
                <>
                  <div className="conversation-sidebar__heading">
                    <div>
                      <h1>Bạn bè</h1>
                      <p>Kết bạn & nhắn tin riêng 1-1</p>
                    </div>
                    <button
                      type="button"
                      className="create-button"
                      title="Quay lại danh sách tin nhắn"
                      onClick={() => setSidebarMode('chats')}
                    >
                      <Icon name="message" size={20} />
                    </button>
                  </div>

                  <form className="quick-create-room" onSubmit={handleFriendSubmit}>
                    <input
                      value={friendUsername}
                      onChange={e => { setFriendUsername(e.target.value); setError(''); setFriendNotice('') }}
                      placeholder="Nhập username để kết bạn hoặc nhắn riêng..."
                      maxLength={150}
                      required
                    />
                    <div className="quick-actions-row">
                      <button type="submit" className="button button--primary button--sm" disabled={busy || !friendUsername.trim()}>
                        <Icon name="user-plus" size={14} /> Kết bạn
                      </button>
                      <button
                        type="button"
                        className="button button--outline button--sm"
                        disabled={busy || !friendUsername.trim()}
                        onClick={() => openDirectChat(friendUsername)}
                      >
                        <Icon name="message" size={14} /> Nhắn ngay
                      </button>
                    </div>
                  </form>

                  <label className="conversation-search">
                    <Icon name="search" size={17} />
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm trong danh sách bạn bè" />
                  </label>

                  {error && <p className="alert-banner alert-banner--error" style={{ marginBottom: 8 }} role="alert">{error}</p>}
                  {friendNotice && <p className="alert-banner alert-banner--success" style={{ marginBottom: 8 }} role="status">{friendNotice}</p>}

                  <div className="conversation-list">
                    {friendsData.incoming.length > 0 && (
                      <>
                        <div className="friends-section-title">Lời mời kết bạn ({friendsData.incoming.length})</div>
                        {friendsData.incoming.map(req => (
                          <div className="friend-card" key={req.id}>
                            <div className="friend-card__info">
                              <Avatar initials={initials(req.username)} color={avatarColor(req.username)} size="md" />
                              <div className="friend-card__text">
                                <strong>{req.username}</strong>
                                <small>Muốn kết bạn với bạn</small>
                              </div>
                            </div>
                            <div className="friend-card__actions">
                              <button
                                type="button"
                                className="button button--primary button--sm"
                                disabled={busy}
                                onClick={() => acceptFriend(req.id)}
                              >
                                Chấp nhận
                              </button>
                              <button
                                type="button"
                                className="icon-button"
                                disabled={busy}
                                title="Từ chối"
                                onClick={() => rejectFriend(req.id)}
                              >
                                <Icon name="x" size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </>
                    )}

                    <div className="friends-section-title">Bạn bè ({onlineFriendsCount}/{filteredFriends.length} trực tuyến)</div>
                    {!loaded ? (
                      <div className="sidebar-empty">Đang tải danh sách bạn bè...</div>
                    ) : filteredFriends.length === 0 ? (
                      <div className="sidebar-empty">
                        {friendsData.friends.length === 0
                          ? 'Chưa có bạn bè. Nhập username ở trên để gửi lời mời hoặc nhắn tin riêng ngay.'
                          : 'Không tìm thấy bạn bè phù hợp.'}
                      </div>
                    ) : (
                      filteredFriends.map(friend => {
                        const friendOnline = onlineUsers.has(friend.username)
                        return (
                        <div className="friend-card" key={friend.id}>
                          <div className="friend-card__info">
                            <Avatar initials={initials(friend.username)} color={avatarColor(friend.username)} size="md" online={friendOnline} />
                            <div className="friend-card__text">
                              <strong>{friend.username}</strong>
                              <small className={friendOnline ? 'status-online' : 'status-offline'}>
                                {friendOnline ? 'Đang hoạt động' : 'Ngoại tuyến'}
                              </small>
                            </div>
                          </div>
                          <div className="friend-card__actions">
                            <button
                              type="button"
                              className="button button--primary button--sm"
                              disabled={busy}
                              onClick={() => openDirectChat(friend.username)}
                            >
                              Nhắn tin
                            </button>
                            <button
                              type="button"
                              className="icon-button"
                              disabled={busy}
                              title={`Hủy kết bạn với ${friend.username}`}
                              onClick={() => removeFriend(friend.id)}
                            >
                              <Icon name="x" size={16} />
                            </button>
                          </div>
                        </div>
                        )
                      })
                    )}

                    {friendsData.outgoing.length > 0 && (
                      <>
                        <div className="friends-section-title">Đã gửi lời mời ({friendsData.outgoing.length})</div>
                        {friendsData.outgoing.map(req => (
                          <div className="friend-card" key={req.id}>
                            <div className="friend-card__info">
                              <Avatar initials={initials(req.username)} color={avatarColor(req.username)} size="md" />
                              <div className="friend-card__text">
                                <strong>{req.username}</strong>
                                <small>Đang chờ phản hồi</small>
                              </div>
                            </div>
                            <div className="friend-card__actions">
                              <button
                                type="button"
                                className="button button--outline button--sm"
                                disabled={busy}
                                onClick={() => rejectFriend(req.id)}
                              >
                                Hủy
                              </button>
                            </div>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div className="conversation-sidebar__heading">
                    <div>
                      <h1>Tin nhắn</h1>
                      <p>Chat riêng 1-1 & phòng nhóm mã hóa</p>
                    </div>
                    <button
                      type="button"
                      className="create-button"
                      title="Nhắn tin riêng hoặc tạo phòng"
                      onClick={() => setCreateOpen(open => !open)}
                    >
                      <Icon name={createOpen ? 'x' : 'plus'} size={22} />
                    </button>
                  </div>

                  {createOpen && (
                    <form className="quick-create-room" onSubmit={handleQuickCreate}>
                      <div className="quick-mode-tabs">
                        <button
                          type="button"
                          className={createMode === 'dm' ? 'is-active' : ''}
                          onClick={() => setCreateMode('dm')}
                        >
                          Nhắn riêng 1-1
                        </button>
                        <button
                          type="button"
                          className={createMode === 'group' ? 'is-active' : ''}
                          onClick={() => setCreateMode('group')}
                        >
                          Phòng nhóm
                        </button>
                      </div>
                      <input
                        name="value"
                        placeholder={createMode === 'dm' ? 'Nhập username người muốn nhắn...' : 'Tên phòng mới (VD: Nhóm đồ án)'}
                        required
                        maxLength={createMode === 'dm' ? 150 : 80}
                        autoFocus
                      />
                      <button className="button button--primary button--sm button--full" disabled={busy}>
                        {busy ? 'Đang xử lý...' : createMode === 'dm' ? 'Bắt đầu nhắn riêng' : 'Tạo phòng nhóm'}
                      </button>
                    </form>
                  )}

                  <label className="conversation-search">
                    <Icon name="search" size={17} />
                    <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm bạn bè, phòng hoặc thành viên" />
                  </label>

                  <div className="conversation-tabs" role="tablist" aria-label="Lọc hội thoại">
                    {[
                      { id: 'all', label: 'Tất cả' },
                      { id: 'direct', label: 'Cá nhân' },
                      { id: 'groups', label: 'Nhóm' },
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
                      <div className="sidebar-empty">Đang tải danh sách hội thoại...</div>
                    ) : filteredRooms.length === 0 ? (
                      <div className="sidebar-empty">
                        {rooms.length === 0
                          ? 'Chưa có cuộc trò chuyện. Bấm + để nhắn tin riêng 1-1 hoặc tạo phòng nhóm.'
                          : 'Không tìm thấy hội thoại phù hợp.'}
                      </div>
                    ) : (
                      filteredRooms.map(item => {
                        const label = getRoomDisplayName(item, user.username)
                        const seed = item.is_direct ? label : item.id
                        const peerOnline = item.is_direct && onlineUsers.has(label)
                        const roomOnlineCount = item.members.filter(m => onlineUsers.has(m)).length
                        const unread = unreadCounts[item.id] || 0
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={`conversation-item ${selected === item.id ? 'conversation-item--active' : ''}`}
                            onClick={() => selectRoom(item.id)}
                          >
                            <Avatar
                              initials={initials(label)}
                              color={avatarColor(seed)}
                              size="lg"
                              online={item.is_direct ? peerOnline : roomOnlineCount > 1}
                            />
                            <span className="conversation-item__main">
                              <span className="conversation-item__top">
                                <strong>{label}</strong>
                              </span>
                              <span className="conversation-item__preview">
                                {item.is_direct
                                  ? peerOnline
                                    ? 'Đang hoạt động • Tin nhắn riêng 1-1'
                                    : 'Ngoại tuyến • Tin nhắn riêng 1-1'
                                  : `${roomOnlineCount}/${item.members.length} trực tuyến • ${
                                      item.owner === user.username ? 'Bạn là chủ phòng' : `Chủ phòng: ${item.owner}`
                                    }`}
                              </span>
                            </span>
                            {unread > 0 ? (
                              <span className="unread-count" aria-label={`${unread} tin nhắn chưa đọc`}>
                                {unread > 99 ? '99+' : unread}
                              </span>
                            ) : item.is_direct ? (
                              <span className="dm-badge">1-1</span>
                            ) : (
                              <span className="member-count-pill" title="Số thành viên">{item.members.length}</span>
                            )}
                          </button>
                        )
                      })
                    )}
                  </div>
                </>
              )}

              <div className="discovery-card">
                <span className="discovery-card__icon"><Icon name="sparkles" size={17} /></span>
                <div>
                  <strong>Trạng thái trực tuyến</strong>
                  <small>{onlineUsers.size} người dùng đang online • Tự động nối lại</small>
                  <em><i className={presenceConnected ? '' : 'dot--warn'} />{presenceConnected ? 'Đang kết nối realtime' : 'Đang kết nối lại...'}</em>
                </div>
              </div>
            </aside>

            {activeRoom ? (
              <ChatPanel
                key={activeRoom.id}
                room={activeRoom}
                user={user}
                onlineUsers={onlineUsers}
                friendsData={friendsData}
                detailsOpen={detailsOpen}
                onToggleDetails={() => setDetailsOpen(v => !v)}
                onOpenDirect={openDirectChat}
                onSendFriendRequest={sendFriendRequest}
                onAcceptFriend={acceptFriend}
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
                    Kết bạn để nhắn tin riêng 1-1 trực tiếp, hoặc tạo phòng nhóm và mời mọi người bằng username.
                  </p>
                  <div className="chat-empty-actions">
                    <button
                      type="button"
                      className="button button--primary"
                      onClick={() => { setSidebarMode('friends'); setError('') }}
                    >
                      <Icon name="user-plus" size={18} /> Bạn bè & Nhắn riêng
                    </button>
                    <button
                      type="button"
                      className="button button--outline"
                      onClick={() => { setSidebarMode('chats'); setCreateMode('group'); setCreateOpen(true) }}
                    >
                      <Icon name="plus" size={18} /> Tạo phòng nhóm
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        </main>
      )}

      {toast && (
        <button
          type="button"
          className="notification-toast"
          role="status"
          onClick={() => {
            setView('chat')
            setSidebarMode('chats')
            selectRoom(toast.roomId)
            setToast(null)
          }}
        >
          <Avatar initials={initials(toast.title)} color={avatarColor(toast.title)} size="sm" online />
          <span className="notification-toast__body">
            <strong>{toast.title}</strong>
            <small>{toast.body}</small>
          </span>
        </button>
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
    clearAuthToken()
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
