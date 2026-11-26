import { useEffect, useState } from 'react'
import { api } from './api'
import { validateAuth } from './authValidation'
import { Brand } from './components/Brand'
import { Icon } from './components/Icon'

export default function AuthForm({ onLogin, adminPortal = false, onExitAdmin }) {
  const [register, setRegister] = useState(false)
  const [values, setValues] = useState({ username: '', email: '', password: '', confirmPassword: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [retryAfter, setRetryAfter] = useState(0)

  useEffect(() => {
    if (adminPortal) setRegister(false)
  }, [adminPortal])

  useEffect(() => {
    if (!retryAfter) return
    const timer = setTimeout(() => setRetryAfter(value => Math.max(0, value - 1)), 1000)
    return () => clearTimeout(timer)
  }, [retryAfter])

  const required = register ? ['username', 'email', 'password', 'confirmPassword'] : ['username', 'password']
  const missing = required.some(field => !values[field].trim())

  function change(event) {
    setValues(current => ({ ...current, [event.target.name]: event.target.value }))
    setError('')
    setNotice('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy || (!register && retryAfter > 0)) return
    const invalid = validateAuth(values, register)
    if (invalid) {
      setError(invalid.message)
      event.currentTarget.elements.namedItem(invalid.field)?.focus()
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const data = register
        ? { ...values, username: values.username.trim(), email: values.email.trim() }
        : {
            username: values.username.trim(),
            password: values.password,
            ...(adminPortal ? { scope: 'admin' } : {}),
          }
      const result = await api(register ? '/auth/register/' : '/auth/login/', {
        method: 'POST',
        body: JSON.stringify(data),
      })
      onLogin(result.user, result.message || '', adminPortal && Boolean(result.user?.is_admin))
    } catch (e) {
      setError(e.message)
      if (e.status === 429) setRetryAfter(e.retryAfter || 300)
    } finally {
      setBusy(false)
    }
  }

  if (adminPortal) {
    return (
      <div className="admin-auth-page">
        <form className="admin-auth-card" onSubmit={submit} noValidate>
          <div className="admin-auth-brand">
            <span className="brand__mark"><Icon name="shield" size={22} /></span>
            <h1>LAN Chat Admin</h1>
            <p>Hệ thống quản trị mạng chat nội bộ Realtime</p>
          </div>
          <div className="admin-auth-banner">
            <strong>Khu vực chỉ dành cho quản trị viên (Staff / Superuser)</strong>
            <span>Tài khoản người dùng thông thường sẽ bị từ chối truy cập.</span>
          </div>
          <label className="field field--auth">
            <span>Tên tài khoản quản trị</span>
            <input
              name="username"
              placeholder="Nhập tài khoản admin"
              value={values.username}
              onChange={change}
              required
              maxLength={150}
              autoComplete="username"
            />
          </label>
          <label className="field field--auth">
            <span>Mật khẩu</span>
            <div className="password-wrap">
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                placeholder="Nhập mật khẩu"
                value={values.password}
                onChange={change}
                required
                maxLength={1024}
                autoComplete="current-password"
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} />
              </button>
            </div>
          </label>
          {error && <p className="alert-banner alert-banner--error" role="alert">{error}</p>}
          {retryAfter > 0 && <p className="alert-banner alert-banner--info" role="status">Thử lại sau {retryAfter} giây.</p>}
          <button className="button button--primary auth-submit" disabled={busy || missing || retryAfter > 0}>
            {busy ? 'Đang xác thực...' : 'Đăng nhập Admin Console'}
          </button>
          <div className="auth-switch">
            <button type="button" onClick={onExitAdmin}>← Quay lại đăng nhập PulseChat</button>
          </div>
          <div className="admin-auth-foot">Bảo mật lớp cục bộ (AES-256-GCM • CSRF) • Tương thích RFC 6455</div>
        </form>
      </div>
    )
  }

  return (
    <main className="auth-screen">
      <div className="auth-color-panel" aria-hidden="true"><div /></div>
      <section className="auth-content">
        <div className="auth-brand"><Brand /></div>
        <div className={`auth-form-wrap ${register ? 'auth-form-wrap--register' : ''}`}>
          <header className="auth-heading">
            <h1>{register ? 'Tạo tài khoản mới' : 'Chào mừng trở lại!'}</h1>
            <p>
              {register
                ? 'Bắt đầu trò chuyện bảo mật với mọi người trên PulseChat.'
                : 'Đăng nhập để kết nối và trò chuyện realtime cùng phòng của bạn.'}
            </p>
          </header>

          <form onSubmit={submit} className="auth-form" noValidate>
            <label className="field field--auth">
              <span>Tên tài khoản</span>
              <input
                name="username"
                value={values.username}
                onChange={change}
                placeholder={register ? 'Tạo tên tài khoản (3–40 ký tự)' : 'Nhập tên tài khoản'}
                maxLength={register ? 40 : 150}
                autoComplete="username"
                required
              />
            </label>

            {register && (
              <label className="field field--auth">
                <span>Email</span>
                <input
                  name="email"
                  type="email"
                  value={values.email}
                  onChange={change}
                  placeholder="Ví dụ: nguyenan@example.com"
                  maxLength={254}
                  autoComplete="email"
                  required
                />
              </label>
            )}

            <label className="field field--auth">
              <span>Mật khẩu</span>
              <div className="password-wrap">
                <input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={values.password}
                  onChange={change}
                  placeholder={register ? 'Tạo mật khẩu (tối thiểu 8 ký tự)' : 'Nhập mật khẩu'}
                  maxLength={1024}
                  autoComplete={register ? 'new-password' : 'current-password'}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword(value => !value)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} />
                </button>
              </div>
            </label>

            {register && (
              <>
                <label className="field field--auth">
                  <span>Xác nhận mật khẩu</span>
                  <input
                    name="confirmPassword"
                    type={showPassword ? 'text' : 'password'}
                    value={values.confirmPassword}
                    onChange={change}
                    placeholder="Nhập lại mật khẩu"
                    maxLength={1024}
                    autoComplete="new-password"
                    required
                  />
                </label>
                <small style={{ color: 'var(--pc-muted)', fontSize: 11, marginTop: -8 }}>
                  Username 3–40 ký tự chữ không dấu, số, _ hoặc -. Mật khẩu tối thiểu 8 ký tự, không phổ biến hay chỉ gồm số.
                </small>
              </>
            )}

            {!register && (
              <div className="auth-forgot-row">
                <button
                  type="button"
                  onClick={() => setNotice('Liên hệ quản trị viên để đặt lại mật khẩu tài khoản.')}
                >
                  Quên mật khẩu?
                </button>
              </div>
            )}

            {error && <p className="form-message form-message--error" role="alert">{error}</p>}
            {notice && <p className="form-message" role="status">{notice}</p>}
            {!register && retryAfter > 0 && (
              <p className="form-message" role="status">Bạn có thể thử lại sau {retryAfter} giây.</p>
            )}

            <button
              className="button button--primary auth-submit"
              type="submit"
              disabled={busy || missing || (!register && retryAfter > 0)}
            >
              {busy ? 'Đang xử lý...' : register ? 'Tạo tài khoản' : 'Đăng nhập'}
            </button>
          </form>

          <div className="auth-switch">
            <span>{register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setError('')
                setNotice('')
                setValues(current => ({ ...current, password: '', confirmPassword: '' }))
              }}
            >
              {register ? 'Đăng nhập' : 'Đăng ký ngay'}
            </button>
          </div>

          <p className="auth-footnote">
            <i />
            {register
              ? 'Tài khoản được bảo vệ bằng PBKDF2-SHA256 & mã hóa tin nhắn AES-256-GCM.'
              : 'Ứng dụng nhắn tin realtime bảo mật với WebSocket & AES-256-GCM'}
          </p>
        </div>
      </section>
    </main>
  )
}
