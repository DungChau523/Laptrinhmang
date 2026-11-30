import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { Avatar } from './components/Avatar'
import { Icon } from './components/Icon'

const NAV_GROUPS = [
  { title: 'TỔNG QUAN', items: [{ id: 'dashboard', icon: 'sparkles', label: 'Dashboard' }] },
  {
    title: 'QUẢN LÝ',
    items: [
      { id: 'rooms', icon: 'mail', label: 'Quản lý phòng chat' },
      { id: 'accounts', icon: 'users', label: 'Quản lý tài khoản' },
    ],
  },
  {
    title: 'GIÁM SÁT',
    items: [
      { id: 'channels', icon: 'network', label: 'Giám sát kênh truyền' },
      { id: 'realtime', icon: 'shield', label: 'Giám sát kết nối realtime' },
    ],
  },
  {
    title: 'HỆ THỐNG',
    items: [
      { id: 'analytics', icon: 'info', label: 'Thống kê hệ thống' },
      { id: 'network', icon: 'settings', label: 'Cấu hình mạng' },
    ],
  },
]

const TITLES = {
  dashboard: ['Bảng điều khiển quản trị mạng LAN', 'Giám sát tập trung lưu lượng WebSocket, điều phối phòng chat và kiểm soát phân quyền kết nối realtime.'],
  rooms: ['Quản lý phòng chat mạng nội bộ', 'Theo dõi toàn bộ phòng chat, tạo phòng mới và điều phối thành viên theo thời gian thực.'],
  accounts: ['Quản lý tài khoản người dùng', 'Danh sách tài khoản trong hệ thống, trạng thái trực tuyến và thông tin chi tiết phân quyền.'],
  channels: ['Giám sát kênh truyền WebSocket & Bản tin', 'Danh sách Channel Group đang vận hành (chat.<uuid>, presence.all), tầng kênh và nhật ký gói tin.'],
  realtime: ['Giám sát kết nối máy trạm Realtime', 'Người dùng đang trực tuyến theo thời gian thực, số socket hoạt động và biểu đồ độ trễ phản hồi.'],
  analytics: ['Thống kê & Phân tích hệ thống', 'Số liệu tổng hợp thực tế từ cơ sở dữ liệu: tài khoản, hội thoại nhóm/1-1, mật độ tin nhắn và tỷ lệ mã hóa.'],
  network: ['Cấu hình mạng & Thiết lập giao thức', 'Thông số kết nối HTTP/WebSocket, ALLOWED_HOSTS, CORS/CSRF, Cookie và chẩn đoán endpoint trực tiếp.'],
}

function nowClock() {
  return new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function TelemetryWaveChart({ samples }) {
  const pts = samples.length >= 2
    ? samples
    : [
        { time: '--:--', ms: 12, ok: true },
        { time: '--:--', ms: 16, ok: true },
        { time: '--:--', ms: 14, ok: true },
        { time: '--:--', ms: 18, ok: true },
      ]
  const maxVal = Math.max(25, ...pts.map(p => p.ms || 0))
  const w = 560
  const h = 140
  const coords = pts.map((p, i) => {
    const x = pts.length === 1 ? w / 2 : (i / (pts.length - 1)) * w
    const y = h - Math.max(8, ((p.ms || 0) / maxVal) * (h - 24)) - 8
    return { x, y, ...p }
  })
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`

  return (
    <div className="telemetry-svg-wrap">
      <svg className="telemetry-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        <defs>
          <linearGradient id="adminAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="0" y1={h * 0.25} x2={w} y2={h * 0.25} stroke="#ede9fe" strokeDasharray="4 4" />
        <line x1="0" y1={h * 0.55} x2={w} y2={h * 0.55} stroke="#ede9fe" strokeDasharray="4 4" />
        <line x1="0" y1={h * 0.85} x2={w} y2={h * 0.85} stroke="#ede9fe" strokeDasharray="4 4" />
        <path d={areaPath} fill="url(#adminAreaGrad)" />
        <path d={linePath} fill="none" stroke="#4f46e5" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {coords.map((c, idx) => (
          <circle
            key={`${c.time}-${idx}`}
            cx={c.x}
            cy={c.y}
            r="3.8"
            fill={c.ok ? '#4f46e5' : '#dc2626'}
            stroke="#fff"
            strokeWidth="1.5"
          />
        ))}
      </svg>
      <div className="telemetry-axis">
        <span>{pts[0]?.time}</span>
        <span>{pts[Math.floor(pts.length / 2)]?.time}</span>
        <span>{pts[pts.length - 1]?.time}</span>
      </div>
    </div>
  )
}

export default function AdminConsole({
  user,
  rooms,
  onlineUsers = new Set(),
  presenceConnected = false,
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
  const [latencyLog, setLatencyLog] = useState([])
  const [overview, setOverview] = useState(null)
  const [diagResults, setDiagResults] = useState([])
  const [diagBusy, setDiagBusy] = useState(false)
  const [showDiagModal, setShowDiagModal] = useState(false)
  const [showOnlineDrawer, setShowOnlineDrawer] = useState(false)
  const [selectedAccount, setSelectedAccount] = useState(null)
  const [newRoomName, setNewRoomName] = useState('')
  const [memberInputs, setMemberInputs] = useState({})
  const [feedback, setFeedback] = useState({ type: '', text: '' })
  const [busy, setBusy] = useState(false)

  const refreshTelemetry = useCallback(async () => {
    const start = performance.now()
    try {
      const [healthRes, overviewRes] = await Promise.all([
        api('/health/'),
        api('/admin/overview/').catch(() => null),
      ])
      const latencyMs = Math.max(1, Math.round(performance.now() - start))
      const status = healthRes?.status === 'ok' ? 'online' : 'degraded'
      setHealth({ status, latencyMs })
      setLatencyLog(cur => [...cur.slice(-11), { time: nowClock(), ms: latencyMs, ok: status === 'online' }])
      if (overviewRes) setOverview(overviewRes)
    } catch {
      setHealth({ status: 'offline', latencyMs: 0 })
      setLatencyLog(cur => [...cur.slice(-11), { time: nowClock(), ms: 0, ok: false }])
    }
  }, [])

  useEffect(() => {
    if (!user?.is_admin) return
    refreshTelemetry()
    const id = setInterval(refreshTelemetry, 10000)
    return () => clearInterval(id)
  }, [user?.is_admin, refreshTelemetry])

  const mergedOnline = useMemo(() => {
    const set = new Set(onlineUsers)
    for (const name of overview?.presence?.online_users || []) set.add(name)
    return set
  }, [onlineUsers, overview?.presence?.online_users])

  const allRooms = overview?.rooms || rooms
  const myRoomIds = useMemo(() => new Set(rooms.map(r => r.id)), [rooms])

  const accounts = useMemo(() => {
    const map = new Map()
    for (const room of allRooms) {
      for (const username of room.members) {
        const entry = map.get(username) || { username, rooms: [], owned: 0 }
        entry.rooms.push(room.name)
        if (room.owner === username) entry.owned += 1
        map.set(username, entry)
      }
    }
    for (const username of mergedOnline) {
      if (!map.has(username)) map.set(username, { username, rooms: [], owned: 0 })
    }
    if (user?.username && !map.has(user.username)) {
      map.set(user.username, { username: user.username, rooms: [], owned: 0 })
    }
    return [...map.values()].sort(
      (a, b) => Number(mergedOnline.has(b.username)) - Number(mergedOnline.has(a.username)) || b.owned - a.owned || a.username.localeCompare(b.username),
    )
  }, [allRooms, mergedOnline, user?.username])

  if (!user?.is_admin) return null

  const q = search.trim().toLowerCase()
  const filteredRooms = rooms.filter(r =>
    !q || r.name.toLowerCase().includes(q) || r.owner.toLowerCase().includes(q) || r.id.toLowerCase().includes(q),
  )
  const filteredAllRooms = allRooms.filter(r =>
    !q || r.name.toLowerCase().includes(q) || r.owner.toLowerCase().includes(q) || r.id.toLowerCase().includes(q),
  )
  const filteredAccounts = accounts.filter(a => !q || a.username.toLowerCase().includes(q))

  const ownedCount = rooms.filter(r => r.owner === user.username).length
  const totalMemberships = rooms.reduce((sum, r) => sum + r.members.length, 0)
  const avgMembers = rooms.length ? (totalMemberships / rooms.length).toFixed(1) : '0.0'
  const [pageTitle, pageDesc] = TITLES[section]

  const totals = overview?.totals || {
    users: accounts.length,
    active_users: accounts.length,
    staff_users: 1,
    rooms_group: rooms.filter(r => !r.is_direct).length,
    rooms_direct: rooms.filter(r => r.is_direct).length,
    messages: 0,
    encrypted_messages: 0,
    friendships_accepted: 0,
    friendships_pending: 0,
  }
  const sys = overview?.system || {
    debug: false,
    db_engine: 'sqlite3',
    channel_layer: 'InMemoryChannelLayer',
    encryption: 'AES-256-GCM (enc:v1:, Nonce 12B, AAD=Room UUID)',
    allowed_hosts: [location.hostname],
    cors_origins: [],
    csrf_trusted_origins: [location.origin],
    cookie_samesite: 'Lax',
    cookie_secure: location.protocol === 'https:',
    time_zone: 'Asia/Ho_Chi_Minh',
  }
  const totalRoomsCount = totals.rooms_group + totals.rooms_direct
  const encryptedPct = totals.messages ? Math.round((totals.encrypted_messages / totals.messages) * 100) : 100
  const okSamples = latencyLog.filter(s => s.ok).map(s => s.ms)
  const minMs = okSamples.length ? Math.min(...okSamples) : 0
  const maxMs = okSamples.length ? Math.max(...okSamples) : 0
  const avgMs = okSamples.length ? Math.round(okSamples.reduce((a, b) => a + b, 0) / okSamples.length) : 0
  const onlineList = [...mergedOnline].sort()
  const activeSockets = overview?.presence?.active_connections ?? onlineList.length

  const groupPct = totalRoomsCount ? Math.round((totals.rooms_group / totalRoomsCount) * 100) : 50
  const directPct = 100 - groupPct
  const donutC = 2 * Math.PI * 44
  const groupDash = (groupPct / 100) * donutC

  async function handleCreateRoom(event) {
    event.preventDefault()
    if (!newRoomName.trim() || busy) return
    setBusy(true)
    setFeedback({ type: '', text: '' })
    try {
      await onCreateRoom(newRoomName.trim())
      setNewRoomName('')
      setFeedback({ type: 'success', text: 'Đã tạo phòng chat mới thành công.' })
      refreshTelemetry()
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
      refreshTelemetry()
    } catch (e) {
      setFeedback({ type: 'error', text: e.message })
    } finally {
      setBusy(false)
    }
  }

  async function runNetworkDiagnostics(openModal = false) {
    setDiagBusy(true)
    const probes = [
      { name: 'GET /api/health/', path: '/health/' },
      { name: 'GET /api/auth/session/', path: '/auth/session/' },
      { name: 'GET /api/presence/', path: '/presence/' },
      { name: 'GET /api/admin/overview/', path: '/admin/overview/' },
    ]
    const results = []
    for (const probe of probes) {
      const t0 = performance.now()
      try {
        await api(probe.path)
        results.push({ name: probe.name, ok: true, ms: Math.max(1, Math.round(performance.now() - t0)), detail: '200 OK' })
      } catch (e) {
        results.push({ name: probe.name, ok: false, ms: Math.max(1, Math.round(performance.now() - t0)), detail: e.message })
      }
    }
    setDiagResults(results)
    setDiagBusy(false)
    if (openModal) setShowDiagModal(true)
    refreshTelemetry()
  }

  const activeAccount = selectedAccount
    ? accounts.find(a => a.username === selectedAccount) || null
    : null

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-brand">
          <span className="brand__mark"><Icon name="shield" size={20} /></span>
          <div>
            <strong>LAN Chat / Admin</strong>
            <small>Enterprise Core • AdminSF</small>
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
                  <Icon name={item.icon} size={17} />
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="admin-sidebar-foot">
          <div className="admin-server-pill">
            <span className="connection-status">
              <i className={health.status === 'online' ? '' : 'dot--danger'} />
              Server: {health.status === 'online' ? `Online (${health.latencyMs}ms)` : health.status}
            </span>
          </div>
          <button type="button" className="button button--outline button--sm button--full" onClick={onBackToChat}>
            ← Về PulseChat
          </button>
          <button type="button" className="button button--danger button--sm button--full" onClick={onLogout}>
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
            <button type="button" className="admin-net-chip" onClick={() => setShowOnlineDrawer(true)}>
              <span>{onlineList.length} online</span>
              <span>•</span>
              <span>AES-256-GCM</span>
            </button>
            <input
              className="admin-search"
              placeholder="Tìm phòng, tài khoản, UUID..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <div className="admin-user-chip">
              <Avatar initials={initials(user.username)} color="violet" size="sm" online={presenceConnected} />
              <div>
                <strong>{user.username}</strong>
                <small>SysAdmin</small>
              </div>
            </div>
          </div>
        </header>

        <main className="admin-main">
          {section !== 'dashboard' && (
            <div className="admin-page-head">
              <div>
                <h1>{pageTitle}</h1>
                <p>{pageDesc}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="button button--outline button--sm" onClick={refreshTelemetry}>
                  Làm mới số liệu
                </button>
                <button type="button" className="button button--primary button--sm" onClick={onBackToChat}>
                  Mở PulseChat
                </button>
              </div>
            </div>
          )}

          {feedback.text && (
            <p className={`alert-banner ${feedback.type === 'error' ? 'alert-banner--error' : 'alert-banner--success'}`} role="status">
              {feedback.text}
            </p>
          )}

          {section === 'dashboard' && (
            <>
              <section className="admin-hero-banner">
                <div>
                  <div className="admin-hero-badge">
                    <span className="admin-hero-dot" />
                    LAN CORE CLUSTER ACTIVE • {location.host}
                  </div>
                  <h2>{pageTitle}</h2>
                  <p>{pageDesc}</p>
                </div>
                <div className="admin-hero-stats">
                  <div className="admin-hero-stat">
                    <span>WebSocket Protocol</span>
                    <strong>{presenceConnected ? 'RFC 6455 • Ổn định' : 'Đang nối lại'}</strong>
                  </div>
                  <div className="admin-hero-stat">
                    <span>Độ trễ /health</span>
                    <strong>{health.latencyMs ? `${health.latencyMs} ms` : '--'}</strong>
                  </div>
                </div>
              </section>

              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-card-top">
                    <span>Tổng số tài khoản</span>
                    <span className="kpi-icon"><Icon name="users" size={16} /></span>
                  </div>
                  <strong>{totals.users}</strong>
                  <small>{totals.active_users} kích hoạt • {totals.staff_users} quản trị viên</small>
                </div>

                <button type="button" className="kpi-card kpi-card--interactive" onClick={() => setShowOnlineDrawer(true)}>
                  <div className="kpi-card-top">
                    <span>Người dùng Online</span>
                    <span className="kpi-icon kpi-icon--green"><Icon name="shield" size={16} /></span>
                  </div>
                  <strong>{onlineList.length} / {totals.users}</strong>
                  <small>{activeSockets} kết nối đồng thời • Xem danh sách →</small>
                </button>

                <div className="kpi-card">
                  <div className="kpi-card-top">
                    <span>Phòng chat hoạt động</span>
                    <span className="kpi-icon"><Icon name="mail" size={16} /></span>
                  </div>
                  <strong>{totalRoomsCount}</strong>
                  <small>{totals.rooms_group} nhóm • {totals.rooms_direct} chat 1-1 ({ownedCount} bạn làm chủ)</small>
                </div>

                <div className="kpi-card">
                  <div className="kpi-card-top">
                    <span>Tin nhắn đã mã hóa</span>
                    <span className="kpi-icon"><Icon name="network" size={16} /></span>
                  </div>
                  <strong>{totals.encrypted_messages} / {totals.messages}</strong>
                  <small>AES-256-GCM ({encryptedPct}% • AAD Room)</small>
                </div>
              </div>

              <div className="admin-grid-asym">
                <div className="admin-col-stack">
                  <section className="admin-card">
                    <div className="admin-card-head">
                      <h3>Lưu lượng & độ trễ truyền tin Realtime</h3>
                      <span className="pill-online">TB {avgMs || health.latencyMs} ms • {latencyLog.length} mẫu</span>
                    </div>
                    <TelemetryWaveChart samples={latencyLog} />
                  </section>

                  <section className="admin-card">
                    <div className="admin-card-head">
                      <h3>Phím tắt quản lý nhanh</h3>
                      <span className="pill-soft">4 phân hệ chính</span>
                    </div>
                    <div className="admin-shortcut-grid">
                      {[
                        { id: 'accounts', title: 'Quản lý tài khoản', desc: `${totals.users} tài khoản • ${onlineList.length} online` },
                        { id: 'rooms', title: 'Quản lý phòng chat', desc: `${totalRoomsCount} hội thoại • TB ${avgMembers}/phòng` },
                        { id: 'realtime', title: 'Giám sát kết nối', desc: `${activeSockets} socket • Ping ${avgMs || health.latencyMs}ms` },
                        { id: 'network', title: 'Cấu hình mạng', desc: `${sys.channel_layer} • ${sys.db_engine}` },
                      ].map(item => (
                        <button key={item.id} type="button" className="admin-shortcut-card" onClick={() => setSection(item.id)}>
                          <div>
                            <strong>{item.title}</strong>
                            <small>{item.desc}</small>
                          </div>
                          <span className="pill-soft">Vào →</span>
                        </button>
                      ))}
                    </div>
                  </section>
                </div>

                <div className="admin-col-stack">
                  <section className="admin-card">
                    <div className="admin-card-head">
                      <h3>Trạng thái thành phần cốt lõi</h3>
                      <span className={health.status === 'online' ? 'pill-online' : 'pill-danger'}>
                        {health.status === 'online' ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <div className="kv-list">
                      <div><span>WebSocket Consumers</span><strong>ChatConsumer + PresenceConsumer</strong></div>
                      <div><span>Online Presence</span><strong>/ws/presence/ • Backoff 1s–15s</strong></div>
                      <div><span>Xác thực & Phiên</span><strong>PBKDF2-SHA256 • Session + CSRF</strong></div>
                      <div><span>Tầng dữ liệu & Kênh</span><strong>{sys.db_engine} • {sys.channel_layer}</strong></div>
                    </div>
                  </section>

                  <section className="admin-card">
                    <div className="admin-card-head">
                      <h3>Phân bố thành viên theo phòng</h3>
                      <span className="pill-soft">TB {avgMembers}/phòng</span>
                    </div>
                    {allRooms.length === 0 ? (
                      <p style={{ color: 'var(--pc-muted)', fontSize: 13 }}>Chưa có phòng chat nào.</p>
                    ) : (
                      <div className="bar-chart">
                        {allRooms.slice(0, 5).map(room => {
                          const max = Math.max(1, ...allRooms.map(r => r.members.length))
                          const pct = Math.max(12, Math.round((room.members.length / max) * 100))
                          return (
                            <div key={room.id} className="bar-row">
                              <span className="bar-label">{room.is_direct ? `[1-1] ${room.name}` : room.name}</span>
                              <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
                              <strong>{room.members.length}</strong>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </section>
                </div>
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
                <button className="button button--primary button--sm" disabled={busy || !newRoomName.trim()}>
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
                      <tr><td colSpan={5} style={{ color: 'var(--pc-muted)' }}>Không tìm thấy phòng phù hợp.</td></tr>
                    ) : filteredRooms.map(room => (
                      <tr key={room.id}>
                        <td>
                          <strong>{room.name}</strong>
                          <div className="mono-xs">{room.id}</div>
                        </td>
                        <td><span className="pill-soft">{room.owner}</span></td>
                        <td>{room.members.join(', ')} ({room.members.length})</td>
                        <td>
                          {room.owner === user.username && !room.is_direct ? (
                            <div className="table-add-row">
                              <input
                                placeholder="username..."
                                value={memberInputs[room.id] || ''}
                                onChange={e => setMemberInputs(cur => ({ ...cur, [room.id]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="button button--outline button--sm"
                                disabled={busy || !(memberInputs[room.id] || '').trim()}
                                onClick={() => handleAddMember(room.id)}
                              >
                                Thêm
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--pc-muted)', fontSize: 12 }}>
                              {room.is_direct ? 'Chat 1-1' : 'Chỉ chủ phòng'}
                            </span>
                          )}
                        </td>
                        <td>
                          <button type="button" className="button button--primary button--sm" onClick={() => onOpenRoom(room.id)}>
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
            <section className="admin-card table-card">
              <div className="admin-card-head" style={{ padding: '18px 20px 0', marginBottom: 12 }}>
                <h3>Danh bạ tài khoản hệ thống ({filteredAccounts.length})</h3>
                <span className="pill-soft">Bấm vào dòng để mở bảng chi tiết</span>
              </div>
              <table className="admin-table">
                <thead>
                  <tr><th>Tài khoản</th><th>Trạng thái</th><th>Vai trò</th><th>Số phòng</th><th>Chi tiết</th></tr>
                </thead>
                <tbody>
                  {filteredAccounts.map(acc => {
                    const isOnline = mergedOnline.has(acc.username)
                    return (
                      <tr
                        key={acc.username}
                        className={selectedAccount === acc.username ? 'row-selected' : ''}
                        onClick={() => setSelectedAccount(acc.username)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>
                          <div className="user-cell">
                            <Avatar initials={initials(acc.username)} color="soft" size="sm" online={isOnline} />
                            <strong>{acc.username}</strong>
                          </div>
                        </td>
                        <td>
                          <span className={isOnline ? 'pill-online' : 'pill-neutral'}>
                            {isOnline ? 'Trực tuyến' : 'Ngoại tuyến'}
                          </span>
                        </td>
                        <td>
                          <span className={acc.owned > 0 ? 'pill-soft' : 'pill-neutral'}>
                            {acc.username === user.username ? 'Admin (Hiện tại)' : acc.owned > 0 ? 'Chủ phòng' : 'Thành viên'}
                          </span>
                        </td>
                        <td>{acc.rooms.length}</td>
                        <td>
                          <button type="button" className="button button--outline button--sm" onClick={e => { e.stopPropagation(); setSelectedAccount(acc.username) }}>
                            Xem hồ sơ
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}

          {section === 'channels' && (
            <>
              <div className="admin-kpi-3">
                <div className="kpi-card">
                  <span>Channel Layer Backend</span>
                  <strong style={{ fontSize: 20 }}>{sys.channel_layer}</strong>
                  <small>Giao thức {location.protocol === 'https:' ? 'WSS (TLS)' : 'WS (RFC 6455)'} • Giới hạn 16 KB/frame</small>
                </div>
                <div className="kpi-card">
                  <span>Kênh phòng đang định tuyến</span>
                  <strong>{allRooms.length}</strong>
                  <small>Nhóm phát chat.&lt;room_uuid&gt; + presence.all</small>
                </div>
                <div className="kpi-card">
                  <span>Mức phủ mã hóa kênh lưu trữ</span>
                  <strong>{encryptedPct}%</strong>
                  <small>{totals.encrypted_messages} / {totals.messages} tin chuẩn enc:v1:</small>
                </div>
              </div>

              <section className="admin-card">
                <div className="admin-card-head">
                  <h3>Biểu đồ giám sát thông lượng & độ trễ WebSocket</h3>
                  <span className="pill-online">Live Telemetry</span>
                </div>
                <TelemetryWaveChart samples={latencyLog} />
              </section>

              <div className="admin-grid-asym">
                <section className="admin-card table-card">
                  <div className="admin-card-head" style={{ padding: '18px 20px 0', marginBottom: 12 }}>
                    <h3>Danh sách kênh truyền phòng chat (Channel Groups)</h3>
                    <span className="pill-soft">Mã hóa AAD = Room UUID</span>
                  </div>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Kênh / Phòng</th>
                        <th>Loại</th>
                        <th>Online / TV</th>
                        <th>Tin nhắn</th>
                        <th>Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>
                          <strong>Kênh trạng thái toàn hệ thống</strong>
                          <div className="mono-xs">group: presence.all • /ws/presence/</div>
                        </td>
                        <td><span className="pill-online">Hệ thống</span></td>
                        <td>{onlineList.length} user ({activeSockets} socket)</td>
                        <td>Snapshot</td>
                        <td><span className={presenceConnected ? 'pill-online' : 'pill-danger'}>{presenceConnected ? 'Đang nghe' : 'Đang nối lại'}</span></td>
                      </tr>
                      {filteredAllRooms.length === 0 ? (
                        <tr><td colSpan={5} style={{ color: 'var(--pc-muted)' }}>Không có kênh phòng phù hợp bộ lọc.</td></tr>
                      ) : filteredAllRooms.map(room => {
                        const onlineInRoom = room.members.filter(m => mergedOnline.has(m)).length
                        return (
                          <tr key={room.id}>
                            <td>
                              <strong>{room.name}</strong>
                              <div className="mono-xs">group: chat.{room.id}</div>
                            </td>
                            <td>
                              <span className={room.is_direct ? 'pill-online' : 'pill-soft'}>
                                {room.is_direct ? 'DM 1-1' : 'Phòng nhóm'}
                              </span>
                            </td>
                            <td>{onlineInRoom} / {room.members.length}</td>
                            <td><strong>{room.messages_count ?? '—'}</strong></td>
                            <td>
                              {myRoomIds.has(room.id) ? (
                                <button type="button" className="button button--outline button--sm" onClick={() => onOpenRoom(room.id)}>
                                  Mở phòng
                                </button>
                              ) : (
                                <span style={{ color: 'var(--pc-muted)', fontSize: 12 }}>Cách ly</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </section>

                <section className="admin-card admin-card--dark">
                  <div className="admin-card-head">
                    <h3>Nhật ký luồng gói tin (Stream Logs)</h3>
                    <span className="stream-tag stream-tag--ws">LIVE</span>
                  </div>
                  <div className="stream-log">
                    {latencyLog.slice().reverse().map((s, idx) => (
                      <div key={`${s.time}-${idx}`} className="stream-log-row">
                        <span style={{ color: '#94a3b8' }}>{s.time}</span>
                        <span className={`stream-tag ${s.ok ? 'stream-tag--ok' : 'stream-tag--err'}`}>
                          {s.ok ? '200 OK' : 'ERR'}
                        </span>
                        <span>GET /api/health/ • presence.all</span>
                        <strong style={{ color: '#a5b4fc' }}>{s.ok ? `${s.ms}ms` : 'timeout'}</strong>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {section === 'realtime' && (
            <>
              <div className="admin-kpi-3">
                <div className="kpi-card">
                  <span>Kết nối WebSocket Presence</span>
                  <strong style={{ fontSize: 22 }}>{presenceConnected ? 'Đã kết nối' : 'Đang nối lại'}</strong>
                  <small>Tự động reconnect backoff 1s → 15s</small>
                </div>
                <div className="kpi-card">
                  <span>Người dùng / Socket hoạt động</span>
                  <strong>{onlineList.length} / {activeSockets}</strong>
                  <small>Đếm tham chiếu đa tab trên máy chủ</small>
                </div>
                <div className="kpi-card">
                  <span>Độ trễ Ping (Min / TB / Max)</span>
                  <strong style={{ fontSize: 22 }}>{okSamples.length ? `${minMs} / ${avgMs} / ${maxMs} ms` : '--'}</strong>
                  <small>Đo tự động mỗi 10 giây ({latencyLog.length} mẫu)</small>
                </div>
              </div>

              <div className="admin-grid-2">
                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Người dùng đang trực tuyến ({onlineList.length})</h3>
                    <button type="button" className="button button--primary button--sm" disabled={diagBusy} onClick={() => runNetworkDiagnostics(true)}>
                      {diagBusy ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}
                    </button>
                  </div>
                  {onlineList.length === 0 ? (
                    <p style={{ color: 'var(--pc-muted)', fontSize: 13 }}>Hiện chưa có phiên WebSocket nào đang mở.</p>
                  ) : (
                    <div className="kv-list">
                      {onlineList.map(username => {
                        const acc = accounts.find(a => a.username === username)
                        return (
                          <div key={username}>
                            <span className="user-cell">
                              <Avatar initials={initials(username)} color="soft" size="sm" online />
                              <strong>{username === user.username ? `${username} (Bạn)` : username}</strong>
                            </span>
                            <span className="pill-online">
                              {acc ? `${acc.rooms.length} hội thoại` : 'Đang hoạt động'}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Biểu đồ độ trễ phản hồi gần nhất</h3>
                    <span className="pill-soft">{latencyLog.length} mẫu gần nhất</span>
                  </div>
                  {latencyLog.length === 0 ? (
                    <p style={{ color: 'var(--pc-muted)', fontSize: 13 }}>Đang thu thập mẫu đo...</p>
                  ) : (
                    <div className="bar-chart">
                      {latencyLog.map((sample, idx) => {
                        const ceil = Math.max(20, maxMs)
                        const pct = sample.ok ? Math.max(8, Math.round((sample.ms / ceil) * 100)) : 100
                        return (
                          <div key={`${sample.time}-${idx}`} className="bar-row">
                            <span className="bar-label mono-xs">{sample.time}</span>
                            <div className="bar-track">
                              <div
                                className="bar-fill"
                                style={{ width: `${pct}%`, background: sample.ok ? undefined : '#dc2626' }}
                              />
                            </div>
                            <strong>{sample.ok ? `${sample.ms}ms` : 'ERR'}</strong>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {section === 'analytics' && (
            <>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <span>Tổng tài khoản DB</span>
                  <strong>{totals.users}</strong>
                  <small>{totals.active_users} kích hoạt • {totals.staff_users} quản trị viên</small>
                </div>
                <div className="kpi-card">
                  <span>Tổng cuộc trò chuyện</span>
                  <strong>{totalRoomsCount}</strong>
                  <small>{totals.rooms_group} phòng nhóm • {totals.rooms_direct} chat 1-1</small>
                </div>
                <div className="kpi-card">
                  <span>Tổng tin nhắn lưu trữ</span>
                  <strong>{totals.messages}</strong>
                  <small>{totals.encrypted_messages} bản mã AES-256-GCM ({encryptedPct}%)</small>
                </div>
                <div className="kpi-card">
                  <span>Quan hệ bạn bè</span>
                  <strong>{totals.friendships_accepted}</strong>
                  <small>{totals.friendships_pending} lời mời đang chờ phản hồi</small>
                </div>
              </div>

              <div className="admin-grid-2">
                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Top hội thoại theo lưu lượng tin nhắn</h3>
                    <span className="pill-soft">Thống kê DB thực</span>
                  </div>
                  {allRooms.length === 0 ? (
                    <p style={{ color: 'var(--pc-muted)', fontSize: 13 }}>Chưa có dữ liệu hội thoại.</p>
                  ) : (
                    <div className="bar-chart">
                      {allRooms.slice(0, 8).map(room => {
                        const maxMsg = Math.max(1, ...allRooms.map(r => r.messages_count || 0))
                        const count = room.messages_count || 0
                        const pct = count ? Math.max(10, Math.round((count / maxMsg) * 100)) : 4
                        return (
                          <div key={room.id} className="bar-row">
                            <span className="bar-label">{room.is_direct ? `[1-1] ${room.name}` : room.name}</span>
                            <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
                            <strong>{count}</strong>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Tỷ lệ phân bổ hội thoại & bảo mật</h3>
                    <span className="pill-online">Toàn hệ thống</span>
                  </div>
                  <div className="donut-wrap">
                    <svg className="donut-svg" viewBox="0 0 120 120">
                      <circle cx="60" cy="60" r="44" fill="none" stroke="#e0e7ff" strokeWidth="14" />
                      <circle
                        cx="60"
                        cy="60"
                        r="44"
                        fill="none"
                        stroke="#4f46e5"
                        strokeWidth="14"
                        strokeDasharray={`${groupDash} ${donutC}`}
                        transform="rotate(-90 60 60)"
                        strokeLinecap="round"
                      />
                      <text x="60" y="57" textAnchor="middle" fontSize="18" fontWeight="700" fill="#1b1747">{totalRoomsCount}</text>
                      <text x="60" y="73" textAnchor="middle" fontSize="10" fill="#6b6880">Hội thoại</text>
                    </svg>
                    <div className="donut-legend">
                      <div className="donut-legend-row">
                        <span><i className="donut-swatch" style={{ background: '#4f46e5' }} />Phòng nhóm</span>
                        <strong>{totals.rooms_group} ({groupPct}%)</strong>
                      </div>
                      <div className="donut-legend-row">
                        <span><i className="donut-swatch" style={{ background: '#c7d2fe' }} />Chat riêng 1-1</span>
                        <strong>{totals.rooms_direct} ({directPct}%)</strong>
                      </div>
                      <div className="donut-legend-row">
                        <span><i className="donut-swatch" style={{ background: '#10b981' }} />Tin mã hóa enc:v1:</span>
                        <strong>{encryptedPct}%</strong>
                      </div>
                      <div className="donut-legend-row">
                        <span><i className="donut-swatch" style={{ background: '#8b5cf6' }} />User đang online</span>
                        <strong>{onlineList.length}/{totals.users}</strong>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </>
          )}

          {section === 'network' && (
            <>
              <div className="admin-status-ribbon">
                <span>Cấu hình hiện tại: Đã áp dụng (Active) • {location.host} ({location.protocol.replace(':', '').toUpperCase()})</span>
                <span className="pill-online">{sys.debug ? 'DEV MODE' : 'PRODUCTION'}</span>
              </div>

              <div className="admin-grid-2">
                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Cấu hình máy chủ & bảo mật đang chạy</h3>
                    <span className={sys.debug ? 'pill-soft' : 'pill-online'}>
                      {sys.debug ? 'DEBUG = True (Dev)' : 'Production (DEBUG=False)'}
                    </span>
                  </div>
                  <div className="kv-list">
                    <div><span>Frontend Host / Giao thức</span><strong>{location.host} ({location.protocol.replace(':', '').toUpperCase()})</strong></div>
                    <div><span>Database Engine</span><strong>{sys.db_engine}</strong></div>
                    <div><span>Channel Layer</span><strong>{sys.channel_layer}</strong></div>
                    <div><span>Mã hóa lưu trữ</span><strong>{sys.encryption}</strong></div>
                    <div><span>Session / CSRF Cookie</span><strong>SameSite={sys.cookie_samesite} • Secure={String(sys.cookie_secure)}</strong></div>
                    <div><span>Múi giờ máy chủ</span><strong>{sys.time_zone}</strong></div>
                    <div>
                      <span>ALLOWED_HOSTS</span>
                      <strong className="mono-xs">{sys.allowed_hosts.join(', ') || '—'}</strong>
                    </div>
                    <div>
                      <span>CSRF_TRUSTED_ORIGINS</span>
                      <strong className="mono-xs">{sys.csrf_trusted_origins.join(', ') || '—'}</strong>
                    </div>
                    <div>
                      <span>CORS_ALLOWED_ORIGINS</span>
                      <strong className="mono-xs">{sys.cors_origins.length ? sys.cors_origins.join(', ') : 'Same-origin / Proxy'}</strong>
                    </div>
                  </div>
                </section>

                <section className="admin-card">
                  <div className="admin-card-head">
                    <h3>Chẩn đoán kết nối API & WebSocket</h3>
                    <button type="button" className="button button--primary button--sm" disabled={diagBusy} onClick={() => runNetworkDiagnostics(false)}>
                      {diagBusy ? 'Đang kiểm tra...' : 'Chạy kiểm tra ngay'}
                    </button>
                  </div>
                  <p style={{ color: 'var(--pc-muted)', fontSize: 12, marginTop: 0, marginBottom: 14 }}>
                    Kiểm tra trực tiếp phản hồi HTTP, phiên đăng nhập, trạng thái trực tuyến và quyền quản trị của máy chủ hiện tại.
                  </p>
                  <div className="kv-list">
                    <div>
                      <span>WebSocket Presence (/ws/presence/)</span>
                      <span className={presenceConnected ? 'pill-online' : 'pill-danger'}>
                        {presenceConnected ? 'Connected' : 'Reconnecting'}
                      </span>
                    </div>
                    {diagResults.map(item => (
                      <div key={item.name}>
                        <span className="mono-xs">{item.name}</span>
                        <span className={item.ok ? 'pill-online' : 'pill-danger'}>
                          {item.ok ? `${item.detail} (${item.ms}ms)` : item.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}
        </main>
      </div>

      {showOnlineDrawer && (
        <div className="admin-drawer-backdrop" onClick={() => setShowOnlineDrawer(false)}>
          <aside className="admin-drawer" onClick={e => e.stopPropagation()}>
            <div className="admin-drawer-head">
              <div>
                <h3>Người dùng đang Online ({onlineList.length})</h3>
                <div className="mono-xs">{activeSockets} kết nối socket hoạt động</div>
              </div>
              <button type="button" className="button button--outline button--sm" onClick={() => setShowOnlineDrawer(false)}>
                Đóng
              </button>
            </div>
            <div className="admin-drawer-body">
              {onlineList.length === 0 ? (
                <p style={{ color: 'var(--pc-muted)', fontSize: 13 }}>Chưa có người dùng nào đang trực tuyến.</p>
              ) : (
                <div className="kv-list">
                  {onlineList.map(username => {
                    const acc = accounts.find(a => a.username === username)
                    return (
                      <div key={username}>
                        <span className="user-cell">
                          <Avatar initials={initials(username)} color="soft" size="sm" online />
                          <strong>{username === user.username ? `${username} (Bạn)` : username}</strong>
                        </span>
                        <span className="pill-online">{acc ? `${acc.rooms.length} phòng` : 'Online'}</span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="admin-drawer-foot">
              <button type="button" className="button button--primary button--sm" onClick={() => { setShowOnlineDrawer(false); setSection('realtime') }}>
                Mở Giám sát Realtime
              </button>
            </div>
          </aside>
        </div>
      )}

      {activeAccount && (
        <div className="admin-drawer-backdrop" onClick={() => setSelectedAccount(null)}>
          <aside className="admin-drawer" onClick={e => e.stopPropagation()}>
            <div className="admin-drawer-head">
              <div className="user-cell">
                <Avatar initials={initials(activeAccount.username)} color="violet" size="sm" online={mergedOnline.has(activeAccount.username)} />
                <div>
                  <h3>{activeAccount.username}</h3>
                  <div className="mono-xs">{mergedOnline.has(activeAccount.username) ? 'Đang trực tuyến' : 'Ngoại tuyến'}</div>
                </div>
              </div>
              <button type="button" className="button button--outline button--sm" onClick={() => setSelectedAccount(null)}>
                Đóng
              </button>
            </div>
            <div className="admin-drawer-body">
              <div className="kv-list">
                <div><span>Username</span><strong>{activeAccount.username}</strong></div>
                <div>
                  <span>Vai trò</span>
                  <strong>{activeAccount.username === user.username ? 'Admin (Hiện tại)' : activeAccount.owned > 0 ? 'Chủ phòng' : 'Thành viên'}</strong>
                </div>
                <div><span>Số phòng làm chủ</span><strong>{activeAccount.owned}</strong></div>
                <div><span>Phòng tham gia</span><strong>{activeAccount.rooms.length ? activeAccount.rooms.join(', ') : 'Chưa tham gia phòng nào'}</strong></div>
                <div><span>Cơ chế mật khẩu</span><strong>PBKDF2-SHA256 (Django Auth)</strong></div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {showDiagModal && (
        <div className="admin-modal-backdrop" onClick={() => setShowDiagModal(false)}>
          <div className="admin-modal" onClick={e => e.stopPropagation()}>
            <div className="admin-modal-head">
              <h3>Kết quả kiểm tra trạng thái truyền tin</h3>
              <span className={diagResults.every(r => r.ok) ? 'pill-online' : 'pill-danger'}>
                {diagResults.every(r => r.ok) ? 'Ổn định' : 'Có cảnh báo'}
              </span>
            </div>
            <div className="admin-modal-body">
              <div className="kv-list">
                <div>
                  <span>WebSocket Presence (/ws/presence/)</span>
                  <span className={presenceConnected ? 'pill-online' : 'pill-danger'}>
                    {presenceConnected ? 'Connected' : 'Reconnecting'}
                  </span>
                </div>
                {diagResults.map(item => (
                  <div key={item.name}>
                    <span className="mono-xs">{item.name}</span>
                    <span className={item.ok ? 'pill-online' : 'pill-danger'}>
                      {item.ok ? `${item.detail} (${item.ms}ms)` : item.detail}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="admin-modal-foot">
              <button type="button" className="button button--outline button--sm" onClick={() => runNetworkDiagnostics(true)} disabled={diagBusy}>
                Kiểm tra lại
              </button>
              <button type="button" className="button button--primary button--sm" onClick={() => setShowDiagModal(false)}>
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
