import { Icon } from './Icon'

export function Brand({ compact = false, subtitle = true }) {
  return (
    <div className={`brand ${compact ? 'brand--compact' : ''}`}>
      <span className="brand__mark"><Icon name="sparkles" size={22} /></span>
      <span className="brand__copy">
        <strong>PulseChat</strong>
        {subtitle && <small>ỨNG DỤNG CHAT • REALTIME</small>}
      </span>
    </div>
  )
}
