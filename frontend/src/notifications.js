let audioCtx = null

export function playNotificationSound() {
  try {
    const AudioContextImpl = window.AudioContext || window.webkitAudioContext
    if (!AudioContextImpl) return
    if (!audioCtx) audioCtx = new AudioContextImpl()
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    const now = audioCtx.currentTime
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(660, now)
    osc.frequency.setValueAtTime(880, now + 0.08)
    gain.gain.setValueAtTime(0.08, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24)
    osc.connect(gain)
    gain.connect(audioCtx.destination)
    osc.start(now)
    osc.stop(now + 0.25)
  } catch {
    // Ignore autoplay/browser audio restrictions.
  }
}

export function requestNotificationPermission() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {})
    }
  } catch {
    // Ignore unsupported environments.
  }
}

export function showDesktopNotification({ title, body, onClick }) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const notification = new Notification(title, { body })
    if (onClick) {
      notification.onclick = () => {
        window.focus?.()
        onClick()
        notification.close()
      }
    }
  } catch {
    // Ignore browser notification restrictions.
  }
}
