import { useCallback, useState, type DragEvent, type ReactNode } from 'react'

type DropZoneProps = {
  title: string
  meta: string
  filled: boolean
  thumbnail?: string
  glyph: ReactNode
  kind: 'audio' | 'image' | 'logo'
  onPick: () => void
  onFile: (file: File) => void
}

const AUDIO_PATTERN = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|aif|aiff)$/i
const IMAGE_PATTERN = /\.(png|jpe?g|webp|avif|gif|bmp)$/i
const LOGO_PATTERN = /\.(png|webp|avif)$/i
const LOGO_TYPES = new Set(['image/png', 'image/webp', 'image/avif'])

export function DropZone({
  title,
  meta,
  filled,
  thumbnail,
  glyph,
  kind,
  onPick,
  onFile
}: DropZoneProps): React.JSX.Element {
  const [hovering, setHovering] = useState(false)
  const [rejected, setRejected] = useState(false)

  const accepts = useCallback(
    (file: File) => {
      if (kind === 'audio') {
        return file.type.startsWith('audio/') || AUDIO_PATTERN.test(file.name)
      }
      if (kind === 'logo') {
        return LOGO_TYPES.has(file.type) || LOGO_PATTERN.test(file.name)
      }
      return file.type.startsWith('image/') || IMAGE_PATTERN.test(file.name)
    },
    [kind]
  )

  const handleDragOver = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    setHovering(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setHovering(false)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    setHovering(false)
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    if (!accepts(file)) {
      setRejected(true)
      window.setTimeout(() => setRejected(false), 1400)
      return
    }
    onFile(file)
  }

  const className = [
    'dropzone',
    hovering ? 'is-active' : '',
    filled ? 'is-filled' : '',
    rejected ? 'is-rejected' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={className}
      role="button"
      tabIndex={0}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onPick()
        }
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="dropzone-glyph">
        {thumbnail ? <img src={thumbnail} alt="" /> : glyph}
      </div>
      <div className="dropzone-body">
        <div className="dropzone-title">{title}</div>
        <div className="dropzone-meta">{rejected ? 'Wrong file type' : meta}</div>
      </div>
    </div>
  )
}
