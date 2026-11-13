import type { Rgb } from '../artwork/palette'
import type { Logo, LogoPosition } from '../artwork/logo'
import { formatClock } from '../../lib/format'

const FAMILY = `'Inter Variable', 'Segoe UI', system-ui, -apple-system, sans-serif`

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export type WaveformArt = {
  dim: HTMLCanvasElement
  hot: HTMLCanvasElement
  width: number
  height: number
}

export type OverlayInput = {
  width: number
  height: number
  title: string
  artist: string
  position: 'bottom' | 'none'
  opacity: number
  /** Additional opacity for the title/artist, used when tracks change. */
  textOpacity: number
  scale: number
  progress: number
  elapsed: number
  duration: number
  accent: Rgb
  waveform: WaveformArt | null
  showWaveform: boolean
  showTimeline: boolean
  markers: number[]
}

export type LogoInput = {
  width: number
  height: number
  logo: Logo
  position: LogoPosition
  scale: number
  opacity: number
  /** Bottom positions sit above the text block while it is visible. */
  textOverlay: boolean
}

type TrackingContext = Context2D & { letterSpacing?: string }

function setTracking(context: Context2D, pixels: number): void {
  const target = context as TrackingContext
  if ('letterSpacing' in target) target.letterSpacing = `${pixels.toFixed(2)}px`
}

/** Waits for the bundled variable font so the first exported frame is not a fallback. */
export async function ensureFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  await Promise.all([
    document.fonts.load(`650 52px "Inter Variable"`),
    document.fonts.load(`500 20px "Inter Variable"`),
    document.fonts.load(`400 20px "Inter Variable"`)
  ])
  await document.fonts.ready
}

export function rgbCss(color: Rgb, alpha = 1): string {
  const channel = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255)
  return `rgba(${channel(color[0])}, ${channel(color[1])}, ${channel(color[2])}, ${alpha})`
}

function fitSize(
  context: Context2D,
  text: string,
  weight: number,
  size: number,
  tracking: number,
  maxWidth: number,
  minimum: number
): number {
  let current = size
  while (current > minimum) {
    context.font = `${weight} ${current}px ${FAMILY}`
    setTracking(context, current * tracking)
    if (context.measureText(text).width <= maxWidth) break
    current *= 0.955
  }
  return current
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/** Capsule end-caps, drawn with arcs so it works on any canvas implementation. */
function capsule(
  context: Context2D,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const radius = height / 2
  const span = Math.max(width, height)
  context.beginPath()
  context.moveTo(x + radius, y)
  context.lineTo(x + span - radius, y)
  context.arc(x + span - radius, y + radius, radius, -Math.PI / 2, Math.PI / 2)
  context.lineTo(x + radius, y + height)
  context.arc(x + radius, y + radius, radius, Math.PI / 2, (Math.PI * 3) / 2)
  context.closePath()
  context.fill()
}

function lighten(color: Rgb, amount: number): Rgb {
  return [
    Math.min(1, color[0] + (1 - color[0]) * amount),
    Math.min(1, color[1] + (1 - color[1]) * amount),
    Math.min(1, color[2] + (1 - color[2]) * amount)
  ]
}

/**
 * Two pre-rendered copies of the track waveform, so the playhead can be drawn
 * with one clipped blit instead of hundreds of rectangles per frame.
 */
export function buildWaveform(
  waveform: Float32Array,
  width: number,
  height: number,
  accent: Rgb
): WaveformArt {
  const paint = (color: string): HTMLCanvasElement => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.ceil(width))
    canvas.height = Math.max(1, Math.ceil(height))
    const context = canvas.getContext('2d')
    if (!context) return canvas

    const count = waveform.length
    const slot = canvas.width / count
    const barWidth = Math.max(1, slot * 0.55)
    const middle = canvas.height / 2
    context.fillStyle = color

    for (let i = 0; i < count; i++) {
      const amplitude = Math.max(0.035, waveform[i]) * middle * 0.96
      const x = i * slot + (slot - barWidth) / 2
      context.fillRect(x, middle - amplitude, barWidth, amplitude * 2)
    }
    return canvas
  }

  return {
    dim: paint('rgba(255,255,255,0.17)'),
    hot: paint(rgbCss(accent)),
    width: Math.ceil(width),
    height: Math.ceil(height)
  }
}

/** Title, artist, waveform and song timeline — drawn crisp, after all post-processing. */
export function drawOverlay(context: Context2D, input: OverlayInput): void {
  if (input.position === 'none' || input.opacity <= 0.001) return

  const { width, height } = input
  const unit = Math.min(width, height) / 1080
  const pad = unit * 78
  const available = width - pad * 2
  const accentCss = rgbCss(input.accent)

  const titleText = input.title.trim()
  const artistText = input.artist.trim()

  let titleSize = 52 * unit * input.scale
  let artistSize = 14 * unit * input.scale
  if (titleText) titleSize = fitSize(context, titleText, 650, titleSize, -0.02, available, 15 * unit)
  if (artistText) {
    artistSize = fitSize(context, artistText.toUpperCase(), 500, artistSize, 0.18, available, 8 * unit)
  }

  const showWaveform = input.showWaveform && Boolean(input.waveform)
  const titleBaseline = height - (showWaveform ? 232 : 178) * unit
  const artistBaseline = height - (showWaveform ? 200 : 146) * unit
  const waveformTop = height - 176 * unit
  const waveformHeight = 52 * unit
  const trackY = height - 100 * unit
  const timesBaseline = height - 74 * unit

  const fade = clamp01(input.opacity)
  const rise = (1 - fade) * unit * 14

  context.save()
  context.globalAlpha = fade
  context.textBaseline = 'alphabetic'

  const scrimTop = height - 330 * unit
  const scrim = context.createLinearGradient(0, scrimTop, 0, height)
  scrim.addColorStop(0, 'rgba(0,0,0,0)')
  scrim.addColorStop(0.5, 'rgba(0,0,0,0.34)')
  scrim.addColorStop(1, 'rgba(0,0,0,0.8)')
  context.fillStyle = scrim
  context.fillRect(0, scrimTop, width, 330 * unit)

  context.globalAlpha = fade * clamp01(input.textOpacity)

  if (titleText) {
    context.textAlign = 'left'
    context.font = `650 ${titleSize}px ${FAMILY}`
    setTracking(context, titleSize * -0.02)
    context.fillStyle = 'rgba(255,255,255,0.98)'
    context.shadowColor = 'rgba(0,0,0,0.62)'
    context.shadowBlur = titleSize * 0.5
    context.shadowOffsetY = titleSize * 0.03
    context.fillText(titleText, pad, titleBaseline + rise)
  }

  if (artistText) {
    context.textAlign = 'left'
    context.font = `500 ${artistSize}px ${FAMILY}`
    setTracking(context, artistSize * 0.18)
    context.fillStyle = 'rgba(255,255,255,0.6)'
    context.fillText(artistText.toUpperCase(), pad, artistBaseline + rise)
  }

  context.shadowBlur = 0
  context.shadowOffsetY = 0
  context.globalAlpha = fade

  if (showWaveform && input.waveform) {
    const y = waveformTop + rise
    context.globalAlpha = fade * 0.6
    context.drawImage(input.waveform.dim, pad, y, available, waveformHeight)

    const played = clamp01(input.progress)
    if (played > 0.001) {
      context.save()
      context.beginPath()
      context.rect(pad, y, available * played, waveformHeight)
      context.clip()
      context.globalAlpha = fade
      context.drawImage(input.waveform.hot, pad, y, available, waveformHeight)
      context.restore()
    }
    context.globalAlpha = fade
  }

  if (input.showTimeline) {
    const y = trackY + rise
    const thickness = Math.max(2, 4 * unit)
    const radius = thickness / 2

    context.fillStyle = 'rgba(255,255,255,0.13)'
    capsule(context, pad, y - radius, available, thickness)

    context.fillStyle = 'rgba(255,255,255,0.12)'
    for (const fraction of [0.25, 0.5, 0.75]) {
      const x = pad + available * fraction
      context.fillRect(
        x - Math.max(0.5, unit * 0.5),
        y - 4 * unit,
        Math.max(1, unit),
        8 * unit
      )
    }

    const played = clamp01(input.progress)
    const fillWidth = available * played

    if (fillWidth > 0.5) {
      const fill = context.createLinearGradient(0, y - radius, 0, y + radius)
      fill.addColorStop(0, rgbCss(lighten(input.accent, 0.32)))
      fill.addColorStop(1, accentCss)
      context.fillStyle = fill
      context.shadowColor = accentCss
      context.shadowBlur = 22 * unit
      capsule(context, pad, y - radius, Math.max(thickness, fillWidth), thickness)
      context.shadowBlur = 0
    }

    const headRadius = 6 * unit
    const headX = pad + Math.max(headRadius, Math.min(fillWidth, available - headRadius))
    context.shadowColor = accentCss
    context.shadowBlur = 22 * unit
    context.fillStyle = accentCss
    context.beginPath()
    context.arc(headX, y, headRadius, 0, Math.PI * 2)
    context.fill()
    context.shadowBlur = 0
    context.fillStyle = 'rgba(255,255,255,0.92)'
    context.beginPath()
    context.arc(headX, y, 2.5 * unit, 0, Math.PI * 2)
    context.fill()

    context.fillStyle = 'rgba(255,255,255,0.32)'
    for (const marker of input.markers) {
      if (marker <= 0 || marker >= input.duration) continue
      const markerX = pad + available * (marker / input.duration)
      context.fillRect(
        markerX - Math.max(0.5, unit * 0.5),
        y - 6 * unit,
        Math.max(1, unit),
        12 * unit
      )
    }

    context.font = `500 ${13 * unit}px ${FAMILY}`
    setTracking(context, 0)
    context.textAlign = 'left'
    context.fillStyle = 'rgba(255,255,255,0.85)'
    context.fillText(formatClock(input.elapsed), pad, timesBaseline + rise)
    context.textAlign = 'right'
    context.fillStyle = 'rgba(255,255,255,0.38)'
    context.fillText(formatClock(input.duration), width - pad, timesBaseline + rise)
  }

  context.restore()
}

/** Draws the uploaded logo in one corner, on top of the text overlay. */
export function drawLogo(context: Context2D, input: LogoInput): void {
  if (input.opacity <= 0.001) return

  const { width, height } = input
  const unit = Math.min(width, height) / 1080
  const pad = unit * 78
  const maxHeight = Math.min(width, height) * input.scale
  const maxWidth = width * 0.22
  const factor = Math.min(maxHeight / input.logo.height, maxWidth / input.logo.width)
  const logoWidth = Math.max(1, input.logo.width * factor)
  const logoHeight = Math.max(1, input.logo.height * factor)
  const bottomInset = input.textOverlay ? 330 * unit + pad * 0.35 : pad
  const x = input.position.endsWith('left') ? pad : width - pad - logoWidth
  const y = input.position.startsWith('bottom') ? height - bottomInset - logoHeight : pad

  context.save()
  context.globalAlpha = Math.min(1, Math.max(0, input.opacity))
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.shadowColor = 'rgba(0, 0, 0, 0.35)'
  context.shadowBlur = 18 * unit
  context.shadowOffsetY = 4 * unit
  context.drawImage(input.logo.bitmap, x, y, logoWidth, logoHeight)
  context.restore()
}
