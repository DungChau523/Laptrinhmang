import { useEffect, useState } from 'react'
import { api } from './api'
import { validateAuth } from './authValidation'

export default function AuthForm({ onLogin }) {
  const [register, setRegister] = useState(false)
  const [values, setValues] = useState({ username: '', email: '', password: '', confirmPassword: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retryAfter, setRetryAfter] = useState(0)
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
      const data = register ? { ...values, username: values.username.trim(), email: values.email.trim() } : { username: values.username.trim(), password: values.password }
      const result = await api(register ? '/auth/register/' : '/auth/login/', { method: 'POST', body: JSON.stringify(data) })
      onLogin(result.user, result.message || '')
    } catch (e) {
      setError(e.message)
      if (e.status === 429) setRetryAfter(e.retryAfter || 300)
    } finally { setBusy(false) }
  }
  return <form className="card join" onSubmit={submit} noValidate>
    <h2>{register ? 'Tạo tài khoản' : 'Đăng nhập'}</h2>
    <label>Username<input name="username" value={values.username} onChange={change} required maxLength={register ? 40 : 150} autoComplete="username" /></label>
    {register && <label>Email<input name="email" type="email" value={values.email} onChange={change} required maxLength={254} autoComplete="email" /></label>}
    <label>Mật khẩu<input name="password" value={values.password} onChange={change} type="password" required maxLength={1024} autoComplete={register ? 'new-password' : 'current-password'} /></label>
    {register && <><label>Nhập lại mật khẩu<input name="confirmPassword" value={values.confirmPassword} onChange={change} type="password" required maxLength={1024} autoComplete="new-password" /></label><small>Username 3–40 ký tự chữ không dấu, số, _ hoặc -. Mật khẩu ít nhất 8 ký tự, không phổ biến, chỉ gồm số hay giống thông tin tài khoản.</small></>}
    {error && <p className="error" role="alert">{error}</p>}
    {!register && retryAfter > 0 && <p role="status">Bạn có thể thử lại sau {retryAfter} giây.</p>}
    <button disabled={busy || missing || (!register && retryAfter > 0)}>{busy ? 'Đang xử lý...' : register ? 'Đăng ký' : 'Đăng nhập'}</button>
    <button type="button" className="secondary" disabled={busy} onClick={() => { setRegister(!register); setError(''); setValues(current => ({ ...current, password: '', confirmPassword: '' })) }}>{register ? 'Đã có tài khoản? Đăng nhập' : 'Chưa có tài khoản? Đăng ký'}</button>
  </form>
}

