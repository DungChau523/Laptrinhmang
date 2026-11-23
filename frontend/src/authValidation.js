export function validateAuth(values, register) {
  const required = register ? ['username', 'email', 'password', 'confirmPassword'] : ['username', 'password']
  for (const field of required) {
    if (!values[field]?.trim()) return { field, message: 'Vui lòng điền đầy đủ thông tin bắt buộc.' }
  }
  if (register && !/^[a-zA-Z0-9_-]{3,40}$/.test(values.username.trim())) return { field: 'username', message: 'Tên đăng nhập phải từ 3–40 ký tự (chữ không dấu, số, _, -).' }
  // Keep login compatible with accounts created before the new registration rules.
  if (!register && values.username.trim().length > 150) return { field: 'username', message: 'Tên đăng nhập quá dài.' }
  if (register && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) return { field: 'email', message: 'Địa chỉ email không hợp lệ.' }
  if (register && values.password.length < 8) return { field: 'password', message: 'Mật khẩu phải có ít nhất 8 ký tự.' }
  if (values.password.length > 1024) return { field: 'password', message: 'Mật khẩu quá dài.' }
  if (register && values.password !== values.confirmPassword) return { field: 'confirmPassword', message: 'Mật khẩu xác nhận không khớp.' }
  return null
}

