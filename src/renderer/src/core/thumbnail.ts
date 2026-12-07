import type { Artwork } from './artwork/image'
import type { Logo } from './artwork/logo'
import { ensureFonts } from './render/overlay'

const FAMILY = `'Inter Variable', 'Segoe UI', system-ui, -apple-system, sans-serif`
const WIDTH = 1280
const HEIGHT = 720
const PAD = 64
const TITLE_MAX_WIDTH = 960

export type ThumbnailInput = {
  artwork: Artwork | null
  logo: Logo | null
  title: string
  eyebrow: string
  subtitle: string
  accentHex: string
  blur: number
  backgroundRotation: number
  logoSize: number
  titleScale: number
}

export type ThumbnailResult = {
  blob: Blob
  bytes: Uint8Array
  width: number
  height: number
  size: number
}

type TrackingContext = CanvasRenderingContext2D & { letterSpacing?: string }

function setTracking(context: CanvasRenderingContext2D, pixels: number): void {
  const target = context as TrackingContext
  if ('letterSpacing' in target) target.letterSpacing = `${pixels.toFixed(2)}px`
}

function clean(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '')
  const full =
    value.length === 3
      ? value
          .split('')
          .map((part) => part + part)
          .join('')
      : value
  const parsed = Number.parseInt(full, 16)
  if (Number.isNaN(parsed)) return `rgba(216, 207, 192, ${alpha})`
  return `rgba(${(parsed >> 16) & 255}, ${(parsed >> 8) & 255}, ${parsed & 255}, ${alpha})`
}

function truncateLine(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (context.measureText(text).width <= maxWidth) return text
  let value = text
  while (value.length > 1 && context.measureText(`${value}…`).width > maxWidth) {
    value = value.slice(0, -1)
  }
  return `${value}…`
}

function fitTitle(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number
): { size: number; lines: string[] } {
  const words = clean(text).split(' ').filter(Boolean)
  if (words.length === 0) return { size: maxSize, lines: ['Untitled'] }

  for (let size = maxSize; size >= minSize; size -= 2) {
    context.font = `650 ${size}px ${FAMILY}`
    const lines: string[] = []
    let current = ''
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (!current || context.measureText(candidate).width <= maxWidth) {
        current = candidate
      } else {
        lines.push(current)
        current = word
      }
    }
    if (current) lines.push(current)
    if (
      lines.length <= 3 &&
      lines.every((line) => context.measureText(line).width <= maxWidth)
    ) {
      return { size, lines }
    }
  }

  const size = minSize
  context.font = `650 ${size}px ${FAMILY}`
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (!current || context.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else {
      lines.push(current)
      current = word
      if (lines.length === 3) break
    }
  }
  if (current && lines.length < 3) lines.push(current)
  const clipped = lines.slice(0, 3)
  if (clipped.length > 0) {
    let last = clipped[clipped.length - 1]
    while (last.length > 1 && context.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1)
    }
    clipped[clipped.length - 1] = `${last}…`
  }
  return { size, lines: clipped }
}

function drawBackground(context: CanvasRenderingContext2D, input: ThumbnailInput): void {
  const accent = input.accentHex || '#d8cfc0'

  if (input.artwork) {
    const angle = (input.backgroundRotation * Math.PI) / 180
    const cos = Math.abs(Math.cos(angle))
    const sin = Math.abs(Math.sin(angle))
    const scale =
      Math.max(
        (WIDTH * cos + HEIGHT * sin) / input.artwork.width,
        (WIDTH * sin + HEIGHT * cos) / input.artwork.height
      ) * 1.08
    const width = input.artwork.width * scale
    const height = input.artwork.height * scale
    const blur = Math.min(24, Math.max(0, input.blur))
    context.save()
    context.filter =
      blur > 0
        ? `blur(${blur}px) brightness(0.68) saturate(0.92)`
        : 'brightness(0.68) saturate(0.92)'
    context.translate(WIDTH / 2, HEIGHT / 2)
    context.rotate(angle)
    context.drawImage(input.artwork.bitmap, -width / 2, -height / 2, width, height)
    context.restore()
  } else {
    context.fillStyle = '#08080a'
    context.fillRect(0, 0, WIDTH, HEIGHT)
  }

  const glow = context.createRadialGradient(
    WIDTH * 0.8,
    HEIGHT * 0.22,
    0,
    WIDTH * 0.8,
    HEIGHT * 0.22,
    WIDTH * 0.58
  )
  glow.addColorStop(0, withAlpha(accent, 0.16))
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  context.fillStyle = glow
  context.fillRect(0, 0, WIDTH, HEIGHT)

  const shade = context.createLinearGradient(0, HEIGHT * 0.3, 0, HEIGHT)
  shade.addColorStop(0, 'rgba(0, 0, 0, 0)')
  shade.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)')
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.9)')
  context.fillStyle = shade
  context.fillRect(0, 0, WIDTH, HEIGHT)

  const top = context.createLinearGradient(0, 0, 0, HEIGHT * 0.3)
  top.addColorStop(0, 'rgba(0, 0, 0, 0.38)')
  top.addColorStop(1, 'rgba(0, 0, 0, 0)')
  context.fillStyle = top
  context.fillRect(0, 0, WIDTH, HEIGHT)

  const vignette = context.createRadialGradient(
    WIDTH / 2,
    HEIGHT / 2,
    HEIGHT * 0.32,
    WIDTH / 2,
    HEIGHT / 2,
    WIDTH * 0.72
  )
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.42)')
  context.fillStyle = vignette
  context.fillRect(0, 0, WIDTH, HEIGHT)
}

export async function renderThumbnail(input: ThumbnailInput): Promise<ThumbnailResult> {
  await ensureFonts()

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D is unavailable.')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'

  const accent = input.accentHex || '#d8cfc0'
  const logoSize = Math.min(400, Math.max(32, input.logoSize))
  const titleScale = Math.min(1.3, Math.max(0.7, input.titleScale))
  drawBackground(context, input)

  if (input.logo) {
    const maxLogoWidth = Math.min(logoSize * 3.9, WIDTH - PAD * 2)
    const scale = Math.min(logoSize / input.logo.height, maxLogoWidth / input.logo.width)
    const width = input.logo.width * scale
    const logoHeight = input.logo.height * scale
    context.save()
    context.shadowColor = 'rgba(0, 0, 0, 0.45)'
    context.shadowBlur = 18
    context.shadowOffsetY = 4
    context.drawImage(input.logo.bitmap, PAD, PAD, width, logoHeight)
    context.restore()
  }

  const fitted = fitTitle(
    context,
    input.title,
    TITLE_MAX_WIDTH,
    Math.round(86 * titleScale),
    Math.round(42 * titleScale)
  )
  const titleLineHeight = fitted.size * 1.06
  const titleHeight = fitted.lines.length * titleLineHeight
  const subtitleSize = 22
  const subtitleLine = input.subtitle ? subtitleSize * 1.25 : 0
  const titleBottom = HEIGHT - PAD - (input.subtitle ? subtitleLine + 14 : 0)
  const titleTop = titleBottom - titleHeight
  const eyebrowSize = 20
  const eyebrowTop = titleTop - eyebrowSize - 24
  const subtitleTop = HEIGHT - PAD - subtitleLine

  context.fillStyle = accent
  context.fillRect(PAD, eyebrowTop + 4, 3, eyebrowSize - 8)

  context.save()
  context.font = `600 ${eyebrowSize}px ${FAMILY}`
  setTracking(context, 3)
  context.fillStyle = accent
  context.textBaseline = 'top'
  const eyebrow = truncateLine(
    context,
    clean(input.eyebrow).toUpperCase() || 'SINGLE',
    TITLE_MAX_WIDTH - 12
  )
  context.fillText(eyebrow, PAD + 12, eyebrowTop)
  context.restore()

  context.save()
  context.font = `650 ${fitted.size}px ${FAMILY}`
  setTracking(context, -fitted.size * 0.02)
  context.fillStyle = '#ffffff'
  context.textBaseline = 'top'
  context.shadowColor = 'rgba(0, 0, 0, 0.65)'
  context.shadowBlur = 22
  context.shadowOffsetY = 4
  fitted.lines.forEach((line, index) => {
    context.fillText(line, PAD, titleTop + index * titleLineHeight)
  })
  context.restore()

  if (input.subtitle) {
    context.save()
    context.font = `500 ${subtitleSize}px ${FAMILY}`
    setTracking(context, 1.5)
    context.fillStyle = 'rgba(255, 255, 255, 0.68)'
    context.textBaseline = 'top'
    context.fillText(
      truncateLine(context, clean(input.subtitle), TITLE_MAX_WIDTH),
      PAD,
      subtitleTop
    )
    context.restore()
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.92)
  })
  if (!blob) throw new Error('Could not create the thumbnail.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { blob, bytes, width: WIDTH, height: HEIGHT, size: bytes.byteLength }
}
