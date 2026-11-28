import { useState } from 'react'
import { Avatar } from './components/Avatar'
import { Brand } from './components/Brand'
import { Icon } from './components/Icon'
import { Toggle } from './components/Toggle'
import { requestNotificationPermission } from './notifications'

export const DEFAULT_PREFS = {
  displayName: '',
  avatarUrl: '',
  language: 'Tiếng Việt',
  autoStart: true,
  desktopNotifications: true,
  notificationSound: true,
  messagePreview: true,
}

export function loadPrefs(username) {
  try {
    const raw = localStorage.getItem(`pulsechat_prefs_${username}`)
    return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : { ...DEFAULT_PREFS, displayName: username }
  } catch {
    return { ...DEFAULT_PREFS, displayName: username }
  }
}

export function savePrefs(username, prefs) {
  try {
    localStorage.setItem(`pulsechat_prefs_${username}`, JSON.stringify(prefs))
  } catch {
    // Ignore localStorage quota issues.
  }
}

const SECTIONS = [
  { id: 'general', label: 'Chung', icon: 'settings' },
  { id: 'network', label: 'Mạng', icon: 'network' },
  { id: 'notifications', label: 'Thông báo', icon: 'bell' },
  { id: 'appearance', label: 'Giao diện', icon: 'moon' },
  { id: 'about', label: 'Giới thiệu', icon: 'info' },
]

export default function SettingsView({
  user,
  profile,
  preferences,
  online = true,
  onlineCount = 1,
  onPreferenceChange,
  onEditProfile,
  onReset,
  onBackToChats,
  onOpenAdmin,
  onLogout,
  busy,
}) {
  const [section, setSection] = useState('general')
  const [languageOpen, setLanguageOpen] = useState(false)
  const [autoDiscover, setAutoDiscover] = useState(true)

  const activeSection = SECTIONS.find(item => item.id === section) || SECTIONS[0]
  const subtitle =
    section === 'general'
      ? 'Quản lý hồ sơ, khởi động và ngôn ngữ ứng dụng.'
      : section === 'notifications'
        ? 'Tùy chỉnh cách PulseChat thông báo khi có tin nhắn mới.'
        : section === 'network'
          ? 'Theo dõi trạng thái kết nối WebSocket và mã hóa AES-256-GCM.'
          : section === 'appearance'
            ? 'Tùy chỉnh cách PulseChat hiển thị trên thiết bị.'
            : 'Thông tin về ứng dụng PulseChat.'

  return (
    <main className="settings-screen">
      <header className="app-topbar">
        <button
          type="button"
          style={{ padding: 0, border: 0, background: 'transparent' }}
          onClick={onBackToChats}
          aria-label="Quay lại tin nhắn"
        >
          <Brand subtitle={false} />
        </button>
        <div className="app-topbar__right">
          <span className={`connection-status ${online ? '' : 'connection-status--warn'}`}>
            <i className={online ? '' : 'dot--warn'} />
            {online ? `Trực tuyến • ${onlineCount} đang online` : 'Đang kết nối lại...'}
          </span>
          <button type="button" className="topbar-profile-btn" onClick={onEditProfile} title="Hồ sơ cá nhân">
            <Avatar initials={profile.initials} imageUrl={profile.avatarUrl} size="sm" />
            <span>{profile.displayName}</span>
          </button>
          <button type="button" className="icon-button" disabled={busy} onClick={onLogout} title="Đăng xuất" aria-label="Đăng xuất">
            <Icon name="log-out" size={19} />
          </button>
        </div>
      </header>

      <div className="settings-layout">
        <nav className="app-rail" aria-label="Điều hướng chính">
          <div className="app-rail__main">
            <button type="button" onClick={onBackToChats} title="Tin nhắn"><Icon name="mail" size={21} /></button>
            <button type="button" onClick={onBackToChats} title="Phòng chat"><Icon name="users" size={21} /></button>
          </div>
          <div className="app-rail__bottom">
            {user.is_admin && (
              <button type="button" onClick={onOpenAdmin} title="AdminSF Console"><Icon name="shield" size={21} /></button>
            )}
            <button type="button" className="is-active" title="Cài đặt"><Icon name="settings" size={21} /></button>
            <button type="button" className="rail-profile" onClick={onEditProfile} title="Hồ sơ cá nhân">
              <Avatar initials={profile.initials} imageUrl={profile.avatarUrl} size="sm" />
            </button>
          </div>
        </nav>

        <aside className="settings-sidebar">
          <h1>Cài đặt</h1>
          <p>Tùy chỉnh trải nghiệm PulseChat</p>
          <div className="settings-nav">
            {SECTIONS.map(item => (
              <button
                key={item.id}
                type="button"
                className={section === item.id ? 'is-active' : ''}
                onClick={() => { setSection(item.id); setLanguageOpen(false) }}
              >
                <Icon name={item.icon} size={18} />
                {item.label}
              </button>
            ))}
          </div>
        </aside>

        <section className="settings-main">
          <header className="settings-main__heading">
            <h2>
              {section === 'general'
                ? 'Cài đặt chung'
                : section === 'notifications'
                  ? 'Cài đặt thông báo'
                  : `Cài đặt ${activeSection.label.toLowerCase()}`}
            </h2>
            <p>{subtitle}</p>
          </header>

          {section === 'general' && (
            <div className="settings-content">
              <article className="settings-card profile-settings-card">
                <Avatar initials={profile.initials} imageUrl={profile.avatarUrl} size="xl" />
                <div>
                  <strong>{profile.displayName}</strong>
                  <small>Tài khoản: {profile.username}{user.is_admin ? ' • Quản trị viên' : ''}</small>
                </div>
                <button type="button" className="button button--outline button--sm" onClick={onEditProfile}>
                  Chỉnh sửa
                </button>
              </article>

              <article className="settings-card preference-card">
                <div>
                  <strong>Tự khởi động cùng hệ thống</strong>
                  <small>Mở PulseChat sẵn sàng khi truy cập lại trình duyệt.</small>
                </div>
                <Toggle
                  checked={preferences.autoStart}
                  onChange={value => onPreferenceChange('autoStart', value)}
                  label="Tự khởi động cùng hệ thống"
                />
              </article>

              <article className="settings-card preference-card">
                <strong>Ngôn ngữ giao diện</strong>
                <div className="language-select-wrap">
                  <button
                    type="button"
                    className="language-select"
                    aria-expanded={languageOpen}
                    onClick={() => setLanguageOpen(open => !open)}
                  >
                    {preferences.language}
                    <Icon name={languageOpen ? 'chevron-up' : 'chevron-down'} size={15} />
                  </button>
                  {languageOpen && (
                    <div className="language-menu">
                      {['Tiếng Việt', 'English'].map(value => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => { onPreferenceChange('language', value); setLanguageOpen(false) }}
                        >
                          {value}
                          {preferences.language === value && <Icon name="check" size={16} />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </article>

              <button type="button" className="button button--outline button--sm restore-button" onClick={onReset}>
                Khôi phục mặc định
              </button>
            </div>
          )}

          {section === 'notifications' && (
            <div className="settings-content">
              <article className="settings-card preference-card">
                <div>
                  <strong>Thông báo trên màn hình</strong>
                  <small>Hiển thị thông báo nổi khi có tin nhắn mới.</small>
                </div>
                <Toggle
                  checked={preferences.desktopNotifications}
                  onChange={value => {
                    if (value) requestNotificationPermission()
                    onPreferenceChange('desktopNotifications', value)
                  }}
                  label="Thông báo trên màn hình"
                />
              </article>
              <article className="settings-card preference-card">
                <div>
                  <strong>Âm thanh thông báo</strong>
                  <small>Phát âm thanh khi nhận được tin nhắn mới.</small>
                </div>
                <Toggle
                  checked={preferences.notificationSound}
                  onChange={value => onPreferenceChange('notificationSound', value)}
                  label="Âm thanh thông báo"
                />
              </article>
              <article className="settings-card preference-card">
                <div>
                  <strong>Xem trước nội dung tin nhắn</strong>
                  <small>Hiển thị đoạn trích ngắn của tin nhắn trong thông báo.</small>
                </div>
                <Toggle
                  checked={preferences.messagePreview}
                  onChange={value => onPreferenceChange('messagePreview', value)}
                  label="Xem trước nội dung tin nhắn"
                />
              </article>
              <div className="notice notice--soft">
                <strong>Lưu ý</strong>
                <p>Thông báo trên màn hình còn phụ thuộc vào quyền thông báo của trình duyệt và hệ điều hành.</p>
              </div>
            </div>
          )}

          {section === 'network' && (
            <div className="settings-content">
              <article className="settings-card">
                <div className="network-symbol"><Icon name="network" size={24} /></div>
                <div>
                  <strong>Đã kết nối bảo mật</strong>
                  <small>WebSocket realtime kết hợp mã hóa AES-256-GCM khi lưu trữ.</small>
                  <span className="connection-status" style={{ marginTop: 4 }}><i />Kết nối ổn định</span>
                </div>
              </article>
              <article className="settings-card preference-card">
                <div>
                  <strong>Đồng bộ danh sách phòng tự động</strong>
                  <small>Tự động kiểm tra phòng mới mỗi 5 giây.</small>
                </div>
                <Toggle checked={autoDiscover} onChange={setAutoDiscover} label="Đồng bộ danh sách phòng tự động" />
              </article>
              <article className="settings-card network-info-card">
                <div><span>Giao thức</span><strong>{location.protocol === 'https:' ? 'HTTPS / WSS' : 'HTTP / WS'}</strong></div>
                <div><span>Mã hóa DB</span><strong>AES-256-GCM</strong></div>
                <div><span>Trạng thái</span><strong className="text-success">Sẵn sàng</strong></div>
              </article>
            </div>
          )}

          {section === 'appearance' && (
            <div className="settings-content">
              <article className="settings-card preference-card">
                <div>
                  <strong>Chủ đề giao diện</strong>
                  <small>Thiết kế PulseChat hiện sử dụng chế độ sáng chuẩn Figma.</small>
                </div>
                <span className="static-choice"><Icon name="sun" size={16} />Sáng</span>
              </article>
            </div>
          )}

          {section === 'about' && (
            <div className="settings-content">
              <article className="settings-card about-card">
                <Brand subtitle={false} />
                <h3>PulseChat</h3>
                <p>Nhắn tin realtime bảo mật với Django Channels & React</p>
              </article>
              <article className="settings-card about-row"><span>Phiên bản</span><strong>1.0.0</strong></article>
              <article className="settings-card about-row"><span>Mã hóa lưu trữ</span><strong>AES-256-GCM (AAD theo Room UUID)</strong></article>
            </div>
          )}

          <footer className="settings-version">PulseChat • Phiên bản 1.0.0</footer>
        </section>
      </div>
    </main>
  )
}
