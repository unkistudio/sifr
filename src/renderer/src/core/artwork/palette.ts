export type Rgb = [number, number, number]

export type Palette = {
  /** Dominant colours, most common first, as hex. */
  swatches: string[]
  accent: Rgb
  accentAlt: Rgb
  accentHex: string
  accentAltHex: string
  /** Mean relative luminance of the artwork, 0..1. */
  luminance: number
  /** True when light text will read better on this artwork. */
  lightText: boolean
}

type Hsl = { h: number; s: number; l: number }

function rgbToHsl([r, g, b]: Rgb): Hsl {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const delta = max - min
  if (delta === 0) return { h: 0, s: 0, l }
  const s = delta / (1 - Math.abs(2 * l - 1))
  let h: number
  if (max === r) h = ((g - b) / delta) % 6
  else if (max === g) h = (b - r) / delta + 2
  else h = (r - g) / delta + 4
  h *= 60
  if (h < 0) h += 360
  return { h, s, l }
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [r + m, g + m, b + m]
}

function toHex([r, g, b]: Rgb): string {
  const part = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${part(r)}${part(g)}${part(b)}`
}

function linear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4)
}

function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

type Cluster = { center: Rgb; count: number }

/** Used before any artwork is loaded, and as a safe fallback for odd images. */
export const NEUTRAL_PALETTE: Palette = {
  swatches: ['#3a3a3a', '#5a5a5a', '#8a8a8a', '#b4b4b4', '#e0e0e0'],
  accent: [0.85, 0.84, 0.8],
  accentAlt: [0.6, 0.62, 0.66],
  accentHex: '#d8d6cd',
  accentAltHex: '#9a9ea6',
  luminance: 0.2,
  lightText: true
}

/**
 * Deterministic k-means over a downscaled copy of the artwork. The palette is
 * what makes the visualiser feel designed rather than colour-picked at random.
 */
export function extractPalette(bitmap: ImageBitmap): Palette {
  const size = 44
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  const fallback = NEUTRAL_PALETTE
  if (!context) return fallback

  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, size, size)
  const pixels = context.getImageData(0, 0, size, size).data

  const samples: Rgb[] = []
  let luminanceSum = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue
    const rgb: Rgb = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255]
    samples.push(rgb)
    luminanceSum += relativeLuminance(rgb)
  }
  if (samples.length === 0) return fallback
  const luminance = luminanceSum / samples.length

  const k = 5
  const centers: Rgb[] = []

  // Seed with the most saturated sample, then farthest-point sampling.
  let seed = samples[0]
  let bestScore = -1
  for (const sample of samples) {
    const { s, l } = rgbToHsl(sample)
    const score = s * (1 - Math.abs(l - 0.55))
    if (score > bestScore) {
      bestScore = score
      seed = sample
    }
  }
  centers.push(seed)

  while (centers.length < k) {
    let farthest: Rgb = samples[0]
    let farthestDistance = -1
    for (const sample of samples) {
      let nearest = Infinity
      for (const center of centers) {
        const dr = sample[0] - center[0]
        const dg = sample[1] - center[1]
        const db = sample[2] - center[2]
        const distance = dr * dr + dg * dg + db * db
        if (distance < nearest) nearest = distance
      }
      if (nearest > farthestDistance) {
        farthestDistance = nearest
        farthest = sample
      }
    }
    centers.push([...farthest])
  }

  const assignment = new Int32Array(samples.length)
  for (let iteration = 0; iteration < 12; iteration++) {
    for (let i = 0; i < samples.length; i++) {
      let best = 0
      let bestDistance = Infinity
      for (let c = 0; c < centers.length; c++) {
        const dr = samples[i][0] - centers[c][0]
        const dg = samples[i][1] - centers[c][1]
        const db = samples[i][2] - centers[c][2]
        const distance = dr * dr + dg * dg + db * db
        if (distance < bestDistance) {
          bestDistance = distance
          best = c
        }
      }
      assignment[i] = best
    }
    const sums = centers.map(() => [0, 0, 0, 0])
    for (let i = 0; i < samples.length; i++) {
      const bucket = sums[assignment[i]]
      bucket[0] += samples[i][0]
      bucket[1] += samples[i][1]
      bucket[2] += samples[i][2]
      bucket[3] += 1
    }
    for (let c = 0; c < centers.length; c++) {
      if (sums[c][3] === 0) continue
      centers[c] = [sums[c][0] / sums[c][3], sums[c][1] / sums[c][3], sums[c][2] / sums[c][3]]
    }
  }

  const clusters: Cluster[] = centers
    .map((center, index) => ({
      center,
      count: assignment.reduce((total, value) => total + (value === index ? 1 : 0), 0)
    }))
    .filter((cluster) => cluster.count > 0)
    .sort((a, b) => b.count - a.count)

  if (clusters.length === 0) return fallback

  const vivid = clusters
    .filter((cluster) => cluster.count / samples.length >= 0.02)
    .map((cluster) => {
      const hsl = rgbToHsl(cluster.center)
      const score = hsl.s * 0.62 + Math.min(1, cluster.count / samples.length) * 0.38
      return { cluster, hsl, score }
    })
    .sort((a, b) => b.score - a.score)

  const primary = vivid[0] ?? { cluster: clusters[0], hsl: rgbToHsl(clusters[0].center), score: 0 }
  const accentHsl: Hsl = {
    h: primary.hsl.h,
    s: Math.max(0.45, Math.min(0.95, primary.hsl.s * 1.25 + 0.18)),
    l: Math.max(0.46, Math.min(0.7, primary.hsl.l < 0.3 ? 0.58 : primary.hsl.l))
  }
  const accent = hslToRgb(accentHsl)

  const secondary = vivid.find(
    (entry) => Math.abs(((entry.hsl.h - primary.hsl.h + 540) % 360) - 180) < 150
  )
  const altHsl: Hsl = secondary
    ? {
        h: secondary.hsl.h,
        s: Math.max(0.4, Math.min(0.9, secondary.hsl.s * 1.15 + 0.12)),
        l: Math.max(0.42, Math.min(0.72, secondary.hsl.l < 0.3 ? 0.55 : secondary.hsl.l))
      }
    : { h: (accentHsl.h + 38) % 360, s: accentHsl.s * 0.85, l: Math.min(0.78, accentHsl.l + 0.12) }
  const accentAlt = hslToRgb(altHsl)

  return {
    swatches: clusters.slice(0, 5).map((cluster) => toHex(cluster.center)),
    accent,
    accentAlt,
    accentHex: toHex(accent),
    accentAltHex: toHex(accentAlt),
    luminance,
    lightText: luminance < 0.55
  }
}
