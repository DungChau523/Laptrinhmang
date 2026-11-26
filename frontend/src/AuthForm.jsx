import { useEffect, useState } from 'react'
import { api } from './api'
import { validateAuth } from './authValidation'

export default function AuthForm({ onLogin, initialMode = 'login', adminPortal = false, onTogglePortal }) {
  const [register, setRegister] = useState(initialMode === 'register' && !adminPortal)
  const [values, setValues] = useState({ username: '', email: '', password: '', confirmPassword: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
    try {
      const data = register
        ? { ...values, username: values.username.trim(), email: values.email.trim() }
        : { username: values.username.trim(), password: values.password }
      const result = await api(register ? '/auth/register/' : '/auth/login/', {
        method: 'POST',
        body: JSON.stringify(data),
      })
      onLogin(result.user, result.message || '', adminPortal)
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
            <div className="brand-mark lg">✦</div>
            <h1>LAN Chat Admin</h1>
            <p className="muted">Hệ thống quản trị mạng chat nội bộ Realtime</p>
            <small className="muted">(LAN WebSocket Protocol Server)</small>
          </div>
          <div className="admin-auth-banner">
            <strong>Khu vực quản trị viên</strong>
            <span>Đăng nhập bằng tài khoản để vào Bảng điều khiển AdminSF.</span>
          </div>
          <label className="field">
            <span>Tên tài khoản</span>
            <input
              name="username"
              placeholder="Nhập tài khoản quản trị"
              value={values.username}
              onChange={change}
              required
              maxLength={150}
              autoComplete="username"
            />
          </label>
          <label className="field">
            <span>Mật khẩu</span>
            <input
              name="password"
              type="password"
              placeholder="Nhập mật khẩu"
              value={values.password}
              onChange={change}
              required
              maxLength={1024}
              autoComplete="current-password"
            />
          </label>
          {error && <p className="alert-error" role="alert">{error}</p>}
          {retryAfter > 0 && <p className="alert-info" role="status">Bạn có thể thử lại sau {retryAfter} giây.</p>}
          <button className="btn-primary full" disabled={busy || missing || retryAfter > 0}>
            {busy ? 'Đang xác thực...' : 'Đăng nhập Admin Console'}
          </button>
          <div className="auth-switch">
            <button type="button" className="btn-link" onClick={onTogglePortal}>
              ← Quay lại đăng nhập PulseChat
            </button>
          </div>
          <div className="admin-auth-foot">
            Bảo mật lớp cục bộ (AES-256-GCM • CSRF) • Tương thích RFC 6455
          </div>
        </form>
      </div>
    )
  }

  return (
    <div className="auth-shell">
      <aside className="auth-hero" aria-hidden="true">
        <div className="hero-block-side" />
        <div className="hero-block-bottom" />
        <div className="hero-content">
          <div className="hero-pill">
            <span className="status-dot online" />
            <span>Mạng nội bộ • Realtime WebSocket</span>
          </div>
          <h2>Kết nối nhanh chóng, bảo mật từng tin nhắn.</h2>
          <p>
            PulseChat mang lại trải nghiệm trò chuyện nhóm realtime với mã hóa AES-256-GCM khi lưu trữ và xác thực phiên an toàn.
          </p>
          <ul className="hero-features">
            <li><span>✦</span> Phát tin tức thì qua Async Django Channels</li>
            <li><span>✦</span> Mã hóa AES-256-GCM theo từng phòng chat</li>
            <li><span>✦</span> Phân quyền thành viên & chống brute-force</li>
          </ul>
        </div>
      </aside>

      <section className="auth-panel">
        <form className="auth-card" onSubmit={submit} noValidate>
          <div className="brand-row">
            <div className="brand-mark lg">✦</div>
            <div>
              <div className="brand-title">PulseChat</div>
              <div className="brand-sub">NHẮN TIN TRỰC TIẾP QUA MẠNG LAN</div>
            </div>
          </div>

          <div className="auth-heading">
            <h1>{register ? 'Tạo tài khoản mới' : 'Chào mừng trở lại!'}</h1>
            <p>
              {register
                ? 'Bắt đầu trò chuyện với mọi người trong mạng của bạn.'
                : 'Đăng nhập để kết nối và trò chuyện cùng các phòng chat realtime.'}
            </p>
          </div>

          <div className="auth-fields">
            <label className="field">
              <span>Tên tài khoản</span>
              <input
                name="username"
                placeholder={register ? 'Tạo tên tài khoản (3–40 ký tự)' : 'Nhập tên tài khoản'}
                value={values.username}
                onChange={change}
                required
                maxLength={register ? 40 : 150}
                autoComplete="username"
              />
            </label>

            {register && (
              <label className="field">
                <span>Email</span>
                <input
                  name="email"
                  type="email"
                  placeholder="Ví dụ: nguyenan@example.com"
                  value={values.email}
                  onChange={change}
                  required
                  maxLength={254}
                  autoComplete="email"
                />
              </label>
            )}

            <label className="field">
              <span>Mật khẩu</span>
              <input
                name="password"
                type="password"
                placeholder={register ? 'Tạo mật khẩu (tối thiểu 8 ký tự)' : 'Nhập mật khẩu'}
                value={values.password}
                onChange={change}
                required
                maxLength={1024}
                autoComplete={register ? 'new-password' : 'current-password'}
              />
            </label>

            {register && (
              <>
                <label className="field">
                  <span>Xác nhận mật khẩu</span>
                  <input
                    name="confirmPassword"
                    type="password"
                    placeholder="Nhập lại mật khẩu"
                    value={values.confirmPassword}
                    onChange={change}
                    required
                    maxLength={1024}
                    autoComplete="new-password"
                  />
                </label>
                <small className="field-hint">
                  Username 3–40 ký tự không dấu, số, _ hoặc -. Mật khẩu tối thiểu 8 ký tự, không phổ biến hay chỉ gồm số.
                </small>
              </>
            )}
          </div>

          {error && <p className="alert-error" role="alert">{error}</p>}
          {!register && retryAfter > 0 && (
            <p className="alert-info" role="status">Bạn có thể thử lại sau {retryAfter} giây.</p>
          )}

          <button className="btn-primary full" disabled={busy || missing || (!register && retryAfter > 0)}>
            {busy ? 'Đang xử lý...' : register ? 'Tạo tài khoản' : 'Đăng nhập'}
          </button>

          <div className="auth-switch">
            <span>{register ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}</span>
            <button
              type="button"
              className="btn-link"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setError('')
                setValues(current => ({ ...current, password: '', confirmPassword: '' }))
              }}
            >
              {register ? 'Đăng nhập' : 'Đăng ký ngay'}
            </button>
          </div>

          <div className="network-badge-card">
            <span className="status-dot brand" />
            <span>Ứng dụng hoạt động bảo mật • Mã hóa tin nhắn AES-256-GCM</span>
            {onTogglePortal && (
              <button type="button" className="btn-link compact" onClick={onTogglePortal}>
                Admin Console →
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  )
}
