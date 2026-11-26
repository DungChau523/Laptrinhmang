import { useRef, useState } from 'react'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { Modal } from './Modal'

export function ProfileDialog({ profile, onClose, onSave, onChooseAvatar, onRemoveAvatar }) {
  const [name, setName] = useState(profile.displayName)
  return (
    <Modal
      title="Chỉnh sửa hồ sơ"
      subtitle="Cập nhật ảnh đại diện và tên hiển thị của bạn."
      size="lg"
      onClose={onClose}
      footer={
        <>
          <p className="modal__footnote">Thông tin hồ sơ hiển thị cục bộ trong trình duyệt này.</p>
          <div className="button-row">
            <button type="button" className="button button--secondary" onClick={onClose}>Hủy</button>
            <button type="button" className="button button--primary" onClick={() => onSave(name)}>Lưu thay đổi</button>
          </div>
        </>
      }
    >
      <div className="profile-avatar-row">
        <Avatar initials={profile.initials} size="xl" imageUrl={profile.avatarUrl} />
        <div className="profile-avatar-row__body">
          <h3>Ảnh đại diện</h3>
          <p>Chọn ảnh từ máy tính để làm ảnh đại diện.</p>
          <div className="inline-actions">
            <button type="button" className="button button--outline" onClick={onChooseAvatar}>Chọn ảnh</button>
            {profile.avatarUrl && (
              <button type="button" className="button button--text" onClick={onRemoveAvatar}>Xóa ảnh</button>
            )}
          </div>
        </div>
      </div>
      <label className="field">
        <span>Tên hiển thị</span>
        <input value={name} maxLength={40} onChange={event => setName(event.target.value)} placeholder="Nhập tên hiển thị" />
        <small>Tên này hiển thị trong thanh hồ sơ và phần cài đặt của bạn.</small>
      </label>
      <label className="field">
        <span>Tên tài khoản</span>
        <input value={profile.username} disabled />
        <small>Tên tài khoản dùng để đăng nhập và không thể thay đổi.</small>
      </label>
    </Modal>
  )
}

export function AvatarPickerDialog({ profile, onClose, onSave }) {
  const inputRef = useRef(null)
  const [preview, setPreview] = useState(profile.avatarUrl || '')
  const [fileName, setFileName] = useState('')
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')

  const readFile = file => {
    if (!file) return
    setError('')
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError('Vui lòng chọn ảnh JPG hoặc PNG có dung lượng tối đa 2 MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreview(reader.result)
        setFileName(file.name)
      }
    }
    reader.readAsDataURL(file)
  }

  return (
    <Modal
      title="Chọn ảnh đại diện"
      subtitle="Tải lên hình ảnh để cập nhật hồ sơ PulseChat."
      size="md"
      onClose={onClose}
      footer={
        <div className="button-row button-row--end">
          <button type="button" className="button button--secondary" onClick={onClose}>Hủy</button>
          <button type="button" className="button button--primary" disabled={!preview} onClick={() => onSave(preview)}>Xong</button>
        </div>
      }
    >
      <input ref={inputRef} type="file" accept="image/png,image/jpeg" hidden onChange={e => readFile(e.target.files?.[0])} />
      <div
        className={`upload-zone ${dragging ? 'upload-zone--active' : ''}`}
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); readFile(e.dataTransfer.files[0]) }}
      >
        {preview ? (
          <img className="upload-zone__preview" src={preview} alt="Xem trước ảnh đại diện" />
        ) : (
          <Avatar initials={profile.initials} size="xl" />
        )}
        <strong>{fileName || 'Kéo thả ảnh vào đây'}</strong>
        <span>JPG hoặc PNG • Tối đa 2 MB</span>
        <button className="button button--outline" onClick={() => inputRef.current?.click()} type="button">
          <Icon name="image" size={17} /> Chọn từ thiết bị
        </button>
      </div>
      {error && <p className="form-message form-message--error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <p className="dialog-hint">Ảnh đại diện hiển thị trong hồ sơ của bạn trên trình duyệt hiện tại.</p>
    </Modal>
  )
}

export function ResetDialog({ onClose, onConfirm }) {
  return (
    <Modal
      title="Khôi phục cài đặt mặc định?"
      size="sm"
      onClose={onClose}
      footer={
        <div className="button-row button-row--end">
          <button type="button" className="button button--secondary" onClick={onClose}>Hủy</button>
          <button type="button" className="button button--primary" onClick={onConfirm}>Khôi phục</button>
        </div>
      }
    >
      <div className="confirm-symbol"><Icon name="refresh" size={25} /></div>
      <p className="confirm-copy">
        Các tùy chỉnh ứng dụng sẽ được đưa về trạng thái ban đầu. Tài khoản và lịch sử trò chuyện của bạn sẽ không bị xóa.
      </p>
      <div className="notice notice--soft">Chỉ khôi phục cài đặt giao diện, ngôn ngữ và thông báo.</div>
    </Modal>
  )
}
