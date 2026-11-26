export function Avatar({ initials, color = 'violet', size = 'md', online = false, imageUrl }) {
  const style = imageUrl ? { backgroundImage: `url(${imageUrl})` } : undefined
  return (
    <span className={`avatar avatar--${size} avatar--${color} ${imageUrl ? 'avatar--image' : ''}`} style={style}>
      {!imageUrl && initials}
      {online && <i className="avatar__presence" />}
    </span>
  )
}
