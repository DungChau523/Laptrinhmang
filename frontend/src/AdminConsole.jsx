import { useEffect, useMemo, useState } from 'react'
import { api } from './api'

const NAV_GROUPS = [
  {
    title: 'TỔNG QUAN',
    items: [{ id: 'dashboard', icon: '◫', label: 'Dashboard' }],
  },
  {
    title: 'QUẢN LÝ',
    items: [
      { id: 'rooms', icon: '💬', label: 'Quản lý phòng chat' },
      { id: 'accounts', icon: '👤', label: 'Quản lý tài khoản' },
    ],
  },
  {
    title: 'GIÁM SÁT',
    items: [
      { id: 'channels', icon: '⇄', label: 'Giám sát kênh truyền' },
      { id: 'realtime', icon: '◎', label: 'Giám sát kết nối realtime' },
    ],
  },
  {
    title: 'HỆ THỐNG',
    items: [
      { id: 'analytics', icon: '▤', label: 'Thống kê hệ thống' },
      { id: 'network', icon: '⚙', label: 'Cấu hình mạng' },
    ],
  },
]

const TITLES = {
  dashboard: ['Bảng điều khiển', 'Tổng quan vận hành hệ thống PulseChat Realtime & trạng thái dịch vụ.'],
  rooms: ['Quản lý phòng chat', 'Theo dõi toàn bộ phòng chat bạn tham gia, tạo phòng mới và quản lý thành viên.'],
  accounts: ['Quản lý tài khoản', 'Danh sách tài khoản xuất hiện trong các phòng chat hiện tại và phân quyền chủ phòng.'],
  channels: ['Giám sát kênh truyền WebSocket', 'Theo dõi giao thức WebSocket (RFC 6455), Channel Layer và mã hóa AES-256-GCM.'],
  realtime: ['Giám sát kết nối RealTime', 'Trạng thái phiên kết nối trực tiếp, đồng bộ phòng và độ trễ phản hồi backend.'],
  analytics: ['Thống kê & Phân tích hệ thống', 'Tổng hợp mật độ phòng chat, phân bố thành viên và hiệu suất phản hồi.'],
  network: ['Cấu hình mạng', 'Thông số kết nối HTTP/WebSocket, CSRF, CORS và bảo mật lưu trữ hiện hành.'],
}

export default function AdminConsole({
  user,
  rooms,
  onCreateRoom,
  onAddMember,
  onOpenRoom,
  onBackToChat,
  onLogout,
  initials,
}) {
  const [section, setSection] = useState('dashboard')
  const [search, setSearch] = useState('')
  const [health, setHealth] = useState({ status: 'checking', latencyMs: 0 })
  const [selectedAccount, setSelectedAccount] = useState(null)
  const [newRoomName, setNewRoomName] = useState('')
  const [memberInputs, setMemberInputs] = useState({})
  const [feedback, setFeedback] = useState({ type: '', text: '' })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    async function ping() {
      const start = performance.now()
      try {
        const res = await api('/health/')
        if (active) {
          setHealth({
            status: res?.status === 'ok' ? 'online' : 'degraded',
            latencyMs: Math.max(1, Math.round(performance.now() - start)),
          })
        }
      } catch {
        if (active) setHealth({ status: 'offline', latencyMs: 0 })
      }
    }
    ping()
    const id = setInterval(ping, 10000)
    return () => { active = false; clearInterval(id) }
  }, [])

  const accounts = useMemo(() => {
    const map = new Map()
    for (const room of rooms) {
      for (const username of room.members) {
        const entry = map.get(username) || { username, rooms: [], owned: 0 }
        entry.rooms.push(room.name)
        if (room.owner === username) entry.owned += 1
        map.set(username, entry)
      }
    }
    if (!map.has(user.username)) {
      map.set(user.username, { username: user.username, rooms: [], owned: 0 })
    }
    return [...map.values()].sort((a, b) => b.owned - a.owned || a.username.localeCompare(b.username))
  }, [rooms, user.username])

  const q = search.trim().toLowerCase()
  const filteredRooms = rooms.filter(r =>
    !q || r.name.toLowerCase().includes(q) || r.owner.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)
  )
  const filteredAccounts = accounts.filter(a => !q || a.username.toLowerCase().includes(q))

  const ownedCount = rooms.filter(r => r.owner === user.username).length
  const totalMemberships = rooms.reduce((sum, r) => sum + r.members.length, 0)
  const avgMembers = rooms.length ? (totalMemberships / rooms.length).toFixed(1) : '0.0'
  const [pageTitle, pageDesc] = TITLES[section]

  async function handleCreateRoom(event) {
    event.preventDefault()
    if (!newRoomName.trim() || busy) return
    setBusy(true)
    setFeedback({ type: '', text: '' })
    try {
      await onCreateRoom(newRoomName.trim())
      setNewRoomName('')
      setFeedback({ type: 'success', text: 'Đã tạo phòng chat mới thành công.' })
    } catch (e) {
      setFeedback({ type: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  async function handleAddMember(roomId) {
    const username = (memberInputs[roomId] || '').trim()
    if (!username || busy) return
    setBusy(true)
    setFeedback({ type: '', text: '' })
    try {
      await onAddMember(roomId, username)
      setMemberInputs(cur => ({ ...cur, [roomId]: '' }))
      setFeedback({ type: 'success', text: `Đã thêm ${username} vào phòng.` })
    } catch (e) {
      setFeedback({ type: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  const activeAccount = selectedAccount
    ? accounts.find(a => a.username === selectedAccount) || null
    : accounts[0] || null

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <div className="brand-mark">✦</div>
          <div>
            <strong>LAN Chat / Admin</strong>
            <small>Enterprise Core / v2.4</small>
          </div>
        </div>

        <nav className="admin-nav">
          {NAV_GROUPS.map(group => (
            <div key={group.title} className="admin-nav-group">
              <div className="admin-nav-label">{group.title}</div>
              {group.items.map(item => (
                <button
                  key={item.id}
                  type="button"
                  className={section === item.id ? 'admin-nav-item active' : 'admin-nav-item'}
                  onClick={() => { setSection(item.id); setFeedback({ type: '', text: '' }) }}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="admin-sidebar-foot">
          <div className="admin-server-pill">
            <span className={`status-dot ${health.status === 'online' ? 'online' : 'danger'}`} />
            <span>
              Server: {health.status === 'online' ? `Online (${health.latencyMs}ms)` : health.status}
            </span>
          </div>
          <button type="button" className="btn-outline full" onClick={onBackToChat}>
            ← Về PulseChat
          </button>
          <button type="button" className="btn-ghost-danger full" onClick={onLogout}>
            Đăng xuất
          </button>
        </div>
      </aside>

      <div className="admin-content-wrap">
        <header className="admin-topbar">
          <div className="admin-breadcrumb">
            <strong>LAN Chat Admin</strong>
            <span>/</span>
            <span>{pageTitle}</span>
          </div>
          <div className="admin-topbar-right">
            <div className="admin-net-chip">
              <span className={`status-dot ${health.status === 'online' ? 'online' : 'danger'}`} />
              <span>{location.host}</span>
              <span>•</span>
              <span>AES-256-GCM</span>
            </div>
            <input
              className="admin-search"
              placeholder="Tìm phòng, tài khoản, UUID..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div className="admin-user-chip">
              <div className="avatar-circle sm brand">{initials(user.username)}</div>
              <div>
                <strong>{user.username}</strong>
                <small>SysAdmin</small>
              </div>
            </div>
          </div>
        </header>

        <main className="admin-main">
          <div className="admin-page-head">
            <div>
              <h1>{pageTitle}</h1>
              <p>{pageDesc}</p>
            </div>
            <button type="button" className="btn-primary" onClick={onBackToChat}>
              Mở PulseChat
            </button>
          </div>

          {feedback.text && (
            <p className={feedback.type === 'error' ? 'alert-error' : 'alert-success'} role="status">
              {feedback.text}
            </p>
          )}

          {section === 'dashboard' && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span>Phòng chat hoạt động</span>
                  <strong>{rooms.length}</strong>
                  <small>{ownedCount} phòng do bạn làm chủ</small>
                </div>
                <div className="kpi-card">
                  <span>Tài khoản đã ghi nhận</span>
                  <strong>{accounts.length}</strong>
                  <small>Trung bình {avgMembers} thành viên/phòng</small>
                </div>
                <div className="kpi-card">
                  <span>Độ trễ API /health</span>
                  <strong>{health.latencyMs ? `${health.latencyMs} ms` : '--'}</strong>
                  <small>{health.status === 'online' ? 'Backend phản hồi ổn định' : 'Kiểm tra kết nối backend'}</small>
                </div>
                <div className="kpi-card">
                  <span>Bảo mật lưu trữ</span>
                  <strong>AES-256</strong>
                  <small>GCM + Nonce 12B + AAD Room</small>
                </div>
              </div>

              <div className="admin-grid-2">
                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Phân bố thành viên theo phòng</h3>
                    <span className="pill-soft">Dữ liệu thực</span>
                  </div>
                  {rooms.length === 0 ? (
                    <p className="muted">Chưa có phòng chat nào. Tạo phòng mới trong mục Quản lý phòng chat.</p>
                  ) : (
                    <div className="bar-chart">
                      {rooms.slice(0, 6).map(room => {
                        const max = Math.max(1, ...rooms.map(r => r.members.length))
                        const pct = Math.max(12, Math.round((room.members.length / max) * 100))
                        return (
                          <div key={room.id} className="bar-row">
                            <span className="bar-label">{room.name}</span>
                            <div className="bar-track">
                              <div className="bar-fill" style={{ width: `${pct}%` }} />
                            </div>
                            <strong>{room.members.length}</strong>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Trạng thái thành phần cốt lõi</h3>
                    <span className="pill-online">Online</span>
                  </div>
                  <div className="kv-list">
                    <div><span>WebSocket Consumer</span><strong>AsyncJsonWebsocketConsumer</strong></div>
                    <div><span>Chống Brute-Force Login</span><strong>5 lần / 300s (LoginThrottle)</strong></div>
                    <div><span>Xác thực & Phiên</span><strong>PBKDF2-SHA256 • Session + CSRF</strong></div>
                    <div><span>Phân trang lịch sử</span><strong>Cursor (?before_id & ?limit)</strong></div>
                  </div>
                </section>
              </div>
            </>
          )}

          {section === 'rooms' && (
            <>
              <form className="admin-card admin-inline-create" onSubmit={handleCreateRoom}>
                <input
                  placeholder="Nhập tên phòng chat mới (tối đa 80 ký tự)..."
                  value={newRoomName}
                  onChange={e => setNewRoomName(e.target.value)}
                  maxLength={80}
                  required
                />
                <button className="btn-primary" disabled={busy || !newRoomName.trim()}>
                  + Tạo phòng mới
                </button>
              </form>

              <section className="admin-card table-card">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Tên phòng</th>
                      <th>Chủ phòng</th>
                      <th>Thành viên</th>
                      <th>Thêm thành viên</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRooms.length === 0 ? (
                      <tr><td colSpan={5} className="muted">Không tìm thấy phòng phù hợp.</td></tr>
                    ) : filteredRooms.map(room => (
                      <tr key={room.id}>
                        <td>
                          <strong>{room.name}</strong>
                          <div className="mono-xs">{room.id}</div>
                        </td>
                        <td><span className="pill-soft">{room.owner}</span></td>
                        <td>{room.members.join(', ')} ({room.members.length})</td>
                        <td>
                          {room.owner === user.username ? (
                            <div className="table-add-row">
                              <input
                                placeholder="username..."
                                value={memberInputs[room.id] || ''}
                                onChange={e => setMemberInputs(cur => ({ ...cur, [room.id]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="btn-outline sm"
                                disabled={busy || !(memberInputs[room.id] || '').trim()}
                                onClick={() => handleAddMember(room.id)}
                              >
                                Thêm
                              </button>
                            </div>
                          ) : (
                            <span className="muted-sm">Chỉ chủ phòng</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-primary sm"
                            onClick={() => onOpenRoom(room.id)}
                          >
                            Vào phòng
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}

          {section === 'accounts' && (
            <div className="admin-grid-2 accounts-split">
              <section className="admin-card table-card">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Tài khoản</th>
                      <th>Vai trò</th>
                      <th>Số phòng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccounts.map(acc => (
                      <tr
                        key={acc.username}
                        className={activeAccount?.username === acc.username ? 'row-selected' : ''}
                        onClick={() => setSelectedAccount(acc.username)}
                      >
                        <td>
                          <div className="user-cell">
                            <div className="avatar-circle sm tint">{initials(acc.username)}</div>
                            <strong>{acc.username}</strong>
                          </div>
                        </td>
                        <td>
                          <span className={acc.owned > 0 ? 'pill-soft' : 'pill-neutral'}>
                            {acc.username === user.username ? 'Phiên hiện tại' : acc.owned > 0 ? 'Chủ phòng' : 'Thành viên'}
                          </span>
                        </td>
                        <td>{acc.rooms.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section className="admin-card">
                <div className="admin-card-head">
                  <h3>Chi tiết tài khoản</h3>
                  <span className="pill-online">Hoạt động</span>
                </div>
                {activeAccount ? (
                  <div className="kv-list">
                    <div><span>Username</span><strong>{activeAccount.username}</strong></div>
                    <div><span>Số phòng làm chủ</span><strong>{activeAccount.owned}</strong></div>
                    <div><span>Phòng tham gia</span><strong>{activeAccount.rooms.length ? activeAccount.rooms.join(', ') : 'Chưa tham gia phòng nào'}</strong></div>
                    <div><span>Cơ chế mật khẩu</span><strong>PBKDF2-SHA256 (Django Auth)</strong></div>
                  </div>
                ) : (
                  <p className="muted">Chọn một tài khoản để xem thông tin.</p>
                )}
              </section>
            </div>
          )}

          {(section === 'channels' || section === 'realtime' || section === 'analytics' || section === 'network') && (
            <div className="admin-grid-2">
              <section className="admin-card">
                <div className="admin-card-head">
                  <h3>Thông số vận hành trực tiếp</h3>
                  <span className={health.status === 'online' ? 'pill-online' : 'pill-danger'}>
                    {health.status === 'online' ? 'WS / HTTP Sẵn sàng' : 'Mất kết nối'}
                  </span>
                </div>
                <div className="kv-list">
                  <div><span>Endpoint WebSocket</span><strong>{`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws/chat/<uuid>/`}</strong></div>
                  <div><span>Endpoint REST API</span><strong>{`${location.origin}/api/`}</strong></div>
                  <div><span>Độ trễ gần nhất</span><strong>{health.latencyMs ? `${health.latencyMs} ms` : 'Không đo được'}</strong></div>
                  <div><span>Số phòng đang theo dõi</span><strong>{rooms.length} phòng ({totalMemberships} lượt thành viên)</strong></div>
                  <div><span>Chu kỳ đồng bộ danh sách</span><strong>5 giây / lần</strong></div>
                </div>
              </section>

              <section className="admin-card">
                <div className="admin-card-head">
                  <h3>Chính sách bảo mật & triển khai</h3>
                  <span className="pill-soft">Cloud Ready</span>
                </div>
                <div className="kv-list">
                  <div><span>Mã hóa nội dung</span><strong>AES-256-GCM (enc:v1:, AAD=Room UUID)</strong></div>
                  <div><span>Database Production</span><strong>PostgreSQL qua DATABASE_URL (SSL)</strong></div>
                  <div><span>Channel Layer Production</span><strong>Redis qua REDIS_URL (channels-redis)</strong></div>
                  <div><span>Bảo vệ CSRF & Origin</span><strong>AllowedHostsOriginValidator + CSRF Cookie</strong></div>
                  <div><span>Giới hạn frame WebSocket</span><strong>16.000 bytes UTF-8 • 2.000 ký tự/tin</strong></div>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  )
}
