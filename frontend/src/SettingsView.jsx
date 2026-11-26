import { useState } from 'react'

const DEFAULT_PREFS = {
  displayName: '',
  language: 'vi',
  autoStart: true,
  desktopNotify: true,
  soundNotify: true,
  messagePreview: true,
  compactMode: false,
}

export function loadPrefs(username) {
  try {
    const raw = localStorage.getItem(`pulsechat_prefs_${username}`)
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS, displayName: username }
  } catch {
    return { ...DEFAULT_PREFS, displayName: username }
  }
}

function savePrefs(username, prefs) {
  try {
    localStorage.setItem(`pulsechat_prefs_${username}`, JSON.stringify(prefs))
  } catch {
    // Ignore storage quota errors in private mode.
  }
}

export default function SettingsView({ user, prefs, onChangePrefs, initials }) {
  const [tab, setTab] = useState('general')
  const [profileOpen, setProfileOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [draftName, setDraftName] = useState(prefs.displayName || user.username)
  const [savedNotice, setSavedNotice] = useState('')

  function update(patch) {
    const next = { ...prefs, ...patch }
    savePrefs(user.username, next)
    onChangePrefs(next)
  }

  function saveProfile(event) {
    event.preventDefault()
    const clean = draftName.trim() || user.username
    update({ displayName: clean })
    setProfileOpen(false)
    setSavedNotice('Đã lưu thay đổi hồ sơ cục bộ.')
  }

  function confirmReset() {
    const fresh = { ...DEFAULT_PREFS, displayName: user.username }
    savePrefs(user.username, fresh)
    onChangePrefs(fresh)
    setDraftName(user.username)
    setResetOpen(false)
    setSavedNotice('Đã khôi phục cài đặt mặc định.')
  }

  const navItems = [
    { id: 'general', icon: '⚙', label: 'Chung' },
    { id: 'network', icon: '⌘', label: 'Mạng & Bảo mật' },
    { id: 'notifications', icon: '🔔', label: 'Thông báo' },
    { id: 'appearance', icon: '◐', label: 'Giao diện' },
    { id: 'about', icon: 'ⓘ', label: 'Giới thiệu' },
  ]

  const shownName = prefs.displayName || user.username

  return (
    <div className="settings-layout">
      <aside className="settings-sidebar">
        <div className="settings-sidebar-head">
          <h2>Cài đặt</h2>
          <p>Tùy chỉnh trải nghiệm PulseChat</p>
        </div>
        <nav className="settings-nav">
          {navItems.map(item => (
            <button
              key={item.id}
              type="button"
              className={tab === item.id ? 'settings-nav-item active' : 'settings-nav-item'}
              onClick={() => { setTab(item.id); setSavedNotice('') }}
            >
              <span className="settings-nav-icon">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <section className="settings-main">
        {savedNotice && <p className="alert-success" role="status">{savedNotice}</p>}

        {tab === 'general' && (
          <div className="settings-section">
            <div className="settings-title">
              <h3>Cài đặt chung</h3>
              <p>Quản lý hồ sơ hiển thị, khởi động và ngôn ngữ ứng dụng.</p>
            </div>

            <div className="settings-card profile-row">
              <div className="profile-row-left">
                <div className="avatar-circle lg tint">{initials(shownName)}</div>
                <div>
                  <strong>{shownName}</strong>
                  <div className="muted-sm">Tài khoản: {user.username}</div>
                </div>
              </div>
              <button
                type="button"
                className="btn-outline"
                onClick={() => { setDraftName(shownName); setProfileOpen(true) }}
              >
                Chỉnh sửa
              </button>
            </div>

            <div className="settings-card toggle-row">
              <div>
                <strong>Tự khởi động cùng hệ thống</strong>
                <p>Mở PulseChat sẵn sàng kết nối khi truy cập lại trình duyệt.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.autoStart}
                className={prefs.autoStart ? 'toggle on' : 'toggle'}
                onClick={() => update({ autoStart: !prefs.autoStart })}
              >
                <span />
              </button>
            </div>

            <div className="settings-card select-row">
              <div>
                <strong>Ngôn ngữ giao diện</strong>
                <p>Áp dụng cho nhãn điều hướng và thông báo ứng dụng.</p>
              </div>
              <select
                aria-label="Ngôn ngữ giao diện"
                value={prefs.language}
                onChange={e => update({ language: e.target.value })}
              >
                <option value="vi">Tiếng Việt</option>
                <option value="en">English</option>
              </select>
            </div>

            <div>
              <button type="button" className="btn-outline" onClick={() => setResetOpen(true)}>
                Khôi phục mặc định
              </button>
            </div>
            <div className="settings-version">PulseChat • Phiên bản 1.0.0</div>
          </div>
        )}

        {tab === 'network' && (
          <div className="settings-section">
            <div className="settings-title">
              <h3>Mạng & Bảo mật</h3>
              <p>Thông số kết nối WebSocket và mã hóa lưu trữ hiện đang hoạt động.</p>
            </div>
            <div className="settings-card">
              <div className="kv-list">
                <div><span>Máy chủ hiện tại</span><strong>{location.host}</strong></div>
                <div><span>Giao thức Realtime</span><strong>{location.protocol === 'https:' ? 'WSS (TLS)' : 'WS (RFC 6455)'}</strong></div>
                <div><span>Mã hóa lưu trữ (DB)</span><strong>AES-256-GCM (AAD theo Room UUID)</strong></div>
                <div><span>Xác thực phiên</span><strong>Django Session Cookie + CSRF Token</strong></div>
              </div>
            </div>
          </div>
        )}

        {tab === 'notifications' && (
          <div className="settings-section">
            <div className="settings-title">
              <h3>Cài đặt thông báo</h3>
              <p>Tùy chỉnh cách PulseChat thông báo khi có tin nhắn mới.</p>
            </div>

            {[
              ['desktopNotify', 'Thông báo trên màn hình', 'Hiển thị khi có tin nhắn mới đến.'],
              ['soundNotify', 'Âm thanh thông báo', 'Phát âm thanh nhẹ khi nhận tin nhắn trong phòng.'],
              ['messagePreview', 'Xem trước nội dung tin nhắn', 'Hiển thị đoạn trích ngắn của tin nhắn mới.'],
            ].map(([key, title, desc]) => (
              <div key={key} className="settings-card toggle-row">
                <div>
                  <strong>{title}</strong>
                  <p>{desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={prefs[key]}
                  className={prefs[key] ? 'toggle on' : 'toggle'}
                  onClick={() => update({ [key]: !prefs[key] })}
                >
                  <span />
                </button>
              </div>
            ))}

            <div className="settings-note">
              <strong>Lưu ý</strong>
              <p>Thông báo trên màn hình còn phụ thuộc vào quyền thông báo của trình duyệt và hệ điều hành.</p>
            </div>
            <div className="settings-version">PulseChat • Phiên bản 1.0.0</div>
          </div>
        )}

        {tab === 'appearance' && (
          <div className="settings-section">
            <div className="settings-title">
              <h3>Giao diện</h3>
              <p>Tùy chỉnh mật độ hiển thị tin nhắn trong khung trò chuyện.</p>
            </div>
            <div className="settings-card toggle-row">
              <div>
                <strong>Chế độ hiển thị gọn (Compact)</strong>
                <p>Thu gọn khoảng cách giữa các bong bóng tin nhắn để xem nhiều nội dung hơn.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.compactMode}
                className={prefs.compactMode ? 'toggle on' : 'toggle'}
                onClick={() => update({ compactMode: !prefs.compactMode })}
              >
                <span />
              </button>
            </div>
          </div>
        )}

        {tab === 'about' && (
          <div className="settings-section">
            <div className="settings-title">
              <h3>Giới thiệu PulseChat</h3>
              <p>Ứng dụng nhắn tin realtime xây dựng bằng Django Channels, React và mã hóa AES-256-GCM.</p>
            </div>
            <div className="settings-card">
              <div className="kv-list">
                <div><span>Ứng dụng</span><strong>PulseChat — Desktop Realtime Messenger</strong></div>
                <div><span>Phiên bản</span><strong>1.0.0</strong></div>
                <div><span>Backend</span><strong>Django 5.2 • DRF • Async Channels / Daphne</strong></div>
                <div><span>Bảo mật dữ liệu</span><strong>AES-256-GCM + PBKDF2-SHA256</strong></div>
              </div>
            </div>
          </div>
        )}
      </section>

      {profileOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Chỉnh sửa hồ sơ">
          <form className="modal-card" onSubmit={saveProfile}>
            <div className="modal-head">
              <div>
                <h3>Chỉnh sửa hồ sơ</h3>
                <p>Cập nhật tên hiển thị cục bộ của bạn trên trình duyệt này.</p>
              </div>
              <button type="button" className="icon-close" onClick={() => setProfileOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              <div className="modal-avatar-row">
                <div className="avatar-circle xl tint">{initials(draftName || user.username)}</div>
                <div>
                  <strong>Ảnh đại diện chữ cái</strong>
                  <p>Tự động tạo theo tên hiển thị của bạn.</p>
                </div>
              </div>
              <label className="field">
                <span>Tên hiển thị</span>
                <input value={draftName} onChange={e => setDraftName(e.target.value)} maxLength={40} required />
                <small className="field-hint">Tên này hiển thị trong thanh hồ sơ và cài đặt của bạn.</small>
              </label>
              <label className="field">
                <span>Tên tài khoản</span>
                <input value={user.username} disabled className="locked-input" />
                <small className="field-hint">Tên tài khoản dùng để đăng nhập và định danh trên server.</small>
              </label>
            </div>
            <div className="modal-foot">
              <button type="button" className="btn-outline" onClick={() => setProfileOpen(false)}>Hủy</button>
              <button className="btn-primary">Lưu thay đổi</button>
            </div>
          </form>
        </div>
      )}

      {resetOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Khôi phục cài đặt mặc định">
          <div className="modal-card sm">
            <div className="modal-warn-icon">!</div>
            <h3>Khôi phục cài đặt mặc định?</h3>
            <p className="muted">
              Các tùy chỉnh ứng dụng sẽ được đưa về trạng thái ban đầu. Tài khoản và lịch sử trò chuyện của bạn sẽ không bị xóa.
            </p>
            <div className="modal-scope-note">
              Chỉ khôi phục cài đặt giao diện, ngôn ngữ và thông báo.
            </div>
            <div className="modal-foot">
              <button type="button" className="btn-outline" onClick={() => setResetOpen(false)}>Hủy</button>
              <button type="button" className="btn-primary" onClick={confirmReset}>Khôi phục</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
