import { MAX_PROJECT_BYTES } from '../../../../shared/api'
import { MAX_COMPILATION_SECONDS } from '../audio/timeline'
import { DEFAULT_STYLE, type StyleState } from '../render/scene'
import type { LogoPosition } from '../artwork/logo'

/**
 * Project files are a small binary container so the embedded audio and images do
 * not pay the 33% tax of base64 inside JSON.
 *
 *   "SFRP"  4-byte magic
 *   u32     manifest length (little-endian)
 *   ...     UTF-8 JSON manifest
 *   ...     blobs, each prefixed with a u32 length
 *
 * Track and media entries refer to blobs by index. Encoding keeps the exact
 * original media bytes, so a project is self-contained and can be moved.
 */

const MAGIC = [0x53, 0x46, 0x52, 0x50]
const FORMAT = 'sifr-project'
export const PROJECT_VERSION = 1

/**
 * A valid mix cannot exceed this many tracks: 90 minutes holds at most 5,400
 * one-second tracks. Bounding the manifest avoids walking a hostile entry list.
 */
const MAX_TRACK_ENTRIES = MAX_COMPILATION_SECONDS

export type ProjectConfig = {
  aspect: '16:9' | '9:16' | '1:1'
  fps: 30 | 60
  quality: 'standard' | 'high'
}

export type ProjectAiEntry = {
  probability: number
  model: string
}

export type ProjectTrackEntry = {
  id: string
  name: string
  title: string
  artist: string
  /** Gain already applied to this track's mix, including loudness normalisation. */
  gain: number
  blob: number
  /** Cached manual AI check, restored only when the model version matches. */
  ai: ProjectAiEntry | null
}

export type ProjectMediaEntry = {
  name: string
  blob: number
}

export type ProjectManifest = {
  format: typeof FORMAT
  version: number
  app: string
  savedAt: string
  mode: 'single' | 'compilation'
  compilationName: string
  gap: number
  normalise: boolean
  config: ProjectConfig
  style: StyleState
  selectedTrackId: string | null
  single: ProjectTrackEntry | null
  tracks: ProjectTrackEntry[]
  artwork: ProjectMediaEntry | null
  logo: ProjectMediaEntry | null
}

export type ProjectTrackInput = {
  id: string
  name: string
  title: string
  artist: string
  appliedGain: number
  source: Uint8Array
  ai: ProjectAiEntry | null
}

export type ProjectMediaInput = {
  name: string
  source: Uint8Array
}

export type ProjectSnapshot = {
  app: string
  mode: 'single' | 'compilation'
  compilationName: string
  gap: number
  normalise: boolean
  config: ProjectConfig
  style: StyleState
  selectedTrackId: string | null
  single: ProjectTrackInput | null
  tracks: ProjectTrackInput[]
  artwork: ProjectMediaInput | null
  logo: ProjectMediaInput | null
}

export type DecodedProject = {
  manifest: ProjectManifest
  blobs: Uint8Array[]
}

export function encodeProject(snapshot: ProjectSnapshot): Uint8Array {
  const sources: Uint8Array[] = []
  const indexOf = new Map<Uint8Array, number>()

  const blobFor = (source: Uint8Array): number => {
    const existing = indexOf.get(source)
    if (existing !== undefined) return existing
    if (source.byteLength > 0xffffffff) throw new Error('A file is too large to embed.')
    const index = sources.length
    sources.push(source)
    indexOf.set(source, index)
    return index
  }

  const trackEntry = (track: ProjectTrackInput): ProjectTrackEntry => ({
    id: track.id,
    name: track.name,
    title: track.title,
    artist: track.artist,
    gain: track.appliedGain,
    blob: blobFor(track.source),
    ai: track.ai
      ? { probability: track.ai.probability, model: track.ai.model }
      : null
  })

  const manifest: ProjectManifest = {
    format: FORMAT,
    version: PROJECT_VERSION,
    app: snapshot.app,
    savedAt: new Date().toISOString(),
    mode: snapshot.mode,
    compilationName: snapshot.compilationName,
    gap: snapshot.gap,
    normalise: snapshot.normalise,
    config: snapshot.config,
    style: snapshot.style,
    selectedTrackId: snapshot.selectedTrackId,
    single: snapshot.single ? trackEntry(snapshot.single) : null,
    tracks: snapshot.tracks.map(trackEntry),
    artwork: snapshot.artwork
      ? { name: snapshot.artwork.name, blob: blobFor(snapshot.artwork.source) }
      : null,
    logo: snapshot.logo
      ? { name: snapshot.logo.name, blob: blobFor(snapshot.logo.source) }
      : null
  }

  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest))
  let total = 8 + manifestBytes.byteLength
  for (const source of sources) total += 4 + source.byteLength
  if (total > MAX_PROJECT_BYTES) {
    throw new Error('This project is larger than 1.5 GB.')
  }

  const output = new Uint8Array(total)
  const view = new DataView(output.buffer)
  output.set(MAGIC, 0)
  view.setUint32(4, manifestBytes.byteLength, true)
  output.set(manifestBytes, 8)

  let offset = 8 + manifestBytes.byteLength
  for (const source of sources) {
    view.setUint32(offset, source.byteLength, true)
    offset += 4
    output.set(source, offset)
    offset += source.byteLength
  }
  return output
}

export function decodeProject(bytes: Uint8Array): DecodedProject {
  if (bytes.byteLength < 8) throw new Error('That file is not a Sifr Visualiser project.')
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) throw new Error('That file is not a Sifr Visualiser project.')
  }
  if (bytes.byteLength > MAX_PROJECT_BYTES) {
    throw new Error('That project is larger than 1.5 GB.')
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const manifestLength = view.getUint32(4, true)
  if (manifestLength === 0 || manifestLength > bytes.byteLength - 8) {
    throw new Error('That project file is damaged.')
  }

  let raw: unknown
  try {
    const text = new TextDecoder().decode(bytes.subarray(8, 8 + manifestLength))
    raw = JSON.parse(text)
  } catch {
    throw new Error('That project file is damaged.')
  }

  const manifest = sanitiseManifest(raw)
  const blobs: Uint8Array[] = []
  let offset = 8 + manifestLength
  while (offset < bytes.byteLength) {
    if (offset + 4 > bytes.byteLength) throw new Error('That project file is damaged.')
    const length = view.getUint32(offset, true)
    offset += 4
    if (length > bytes.byteLength - offset) throw new Error('That project file is damaged.')
    blobs.push(bytes.subarray(offset, offset + length))
    offset += length
  }

  const entries = [...manifest.tracks, ...(manifest.single ? [manifest.single] : [])]
  for (const entry of entries) {
    if (entry.blob >= blobs.length) throw new Error('That project is missing its media.')
  }
  for (const media of [manifest.artwork, manifest.logo]) {
    if (media && media.blob >= blobs.length) {
      throw new Error('That project is missing its media.')
    }
  }

  return { manifest, blobs }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, fallback: string, limit: number): string {
  if (typeof value !== 'string') return fallback
  return value.slice(0, limit)
}

function numberIn(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function integer(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return fallback
  return value
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function choice<T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T
): T {
  return options.find((option) => option === value) ?? fallback
}

function colour(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback
  const normalised = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(normalised) || /^#[0-9a-f]{6}$/.test(normalised)) {
    return normalised
  }
  return fallback
}

function sanitiseAi(raw: unknown): ProjectAiEntry | null {
  if (!isRecord(raw)) return null
  const model = text(raw.model, '', 64)
  if (!model) return null
  const probability = numberIn(raw.probability, -1, 0, 1)
  if (probability < 0) return null
  return { probability, model }
}

function sanitiseTrack(raw: unknown, index: number): ProjectTrackEntry | null {
  if (!isRecord(raw)) return null
  const blob = integer(raw.blob, -1)
  if (blob < 0) return null
  return {
    id: text(raw.id, `track-${index}`, 128),
    name: text(raw.name, `Track ${index + 1}`, 512),
    title: text(raw.title, '', 512),
    artist: text(raw.artist, '', 512),
    gain: numberIn(raw.gain, 1, 0.01, 8),
    blob,
    ai: sanitiseAi(raw.ai)
  }
}

function sanitiseMedia(raw: unknown): ProjectMediaEntry | null {
  if (!isRecord(raw)) return null
  const blob = integer(raw.blob, -1)
  if (blob < 0) return null
  return { name: text(raw.name, '', 512), blob }
}

function sanitiseConfig(raw: unknown): ProjectConfig {
  const source = isRecord(raw) ? raw : {}
  return {
    aspect: choice(source.aspect, ['16:9', '9:16', '1:1'] as const, '16:9'),
    fps: source.fps === 30 ? 30 : 60,
    quality: source.quality === 'standard' ? 'standard' : 'high'
  }
}

function sanitiseStyle(raw: unknown): StyleState {
  const source = isRecord(raw) ? raw : {}
  return {
    density: numberIn(source.density, DEFAULT_STYLE.density, 24, 128),
    smoothRing: bool(source.smoothRing, DEFAULT_STYLE.smoothRing),
    glow: numberIn(source.glow, DEFAULT_STYLE.glow, 0, 2),
    bloom: numberIn(source.bloom, DEFAULT_STYLE.bloom, 0, 2),
    blur: numberIn(source.blur, DEFAULT_STYLE.blur, 0, 1),
    dim: numberIn(source.dim, DEFAULT_STYLE.dim, 0, 0.85),
    grain: numberIn(source.grain, DEFAULT_STYLE.grain, 0, 0.16),
    vignette: numberIn(source.vignette, DEFAULT_STYLE.vignette, 0, 0.9),
    reactivity: numberIn(source.reactivity, DEFAULT_STYLE.reactivity, 0.3, 2),
    zoom: numberIn(source.zoom, DEFAULT_STYLE.zoom, 1, 1.35),
    backgroundRotation: numberIn(source.backgroundRotation, DEFAULT_STYLE.backgroundRotation, -180, 180),
    particles: numberIn(source.particles, DEFAULT_STYLE.particles, 0, 1),
    aberration: numberIn(source.aberration, DEFAULT_STYLE.aberration, 0, 1),
    discSpin: numberIn(source.discSpin, DEFAULT_STYLE.discSpin, 0, 24),
    paletteMode: choice(source.paletteMode, ['auto', 'custom'] as const, DEFAULT_STYLE.paletteMode),
    accent: colour(source.accent, DEFAULT_STYLE.accent),
    accentAlt: colour(source.accentAlt, DEFAULT_STYLE.accentAlt),
    textPosition: choice(source.textPosition, ['bottom', 'none'] as const, DEFAULT_STYLE.textPosition),
    textScale: numberIn(source.textScale, DEFAULT_STYLE.textScale, 0.6, 1.6),
    logoPosition: choice(
      source.logoPosition,
      ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const,
      DEFAULT_STYLE.logoPosition
    ) as LogoPosition,
    logoScale: numberIn(source.logoScale, DEFAULT_STYLE.logoScale, 0.04, 0.25),
    showTitle: bool(source.showTitle, DEFAULT_STYLE.showTitle),
    showArtist: bool(source.showArtist, DEFAULT_STYLE.showArtist),
    showWaveform: bool(source.showWaveform, DEFAULT_STYLE.showWaveform),
    showTimeline: bool(source.showTimeline, DEFAULT_STYLE.showTimeline)
  }
}

function sanitiseManifest(raw: unknown): ProjectManifest {
  if (!isRecord(raw) || raw.format !== FORMAT) {
    throw new Error('That file is not a Sifr Visualiser project.')
  }
  const version = integer(raw.version, 0)
  if (version < 1) throw new Error('That project file is damaged.')
  if (version > PROJECT_VERSION) {
    throw new Error('That project needs a newer version of Sifr Visualiser.')
  }

  const rawTracks = Array.isArray(raw.tracks) ? raw.tracks : []
  if (rawTracks.length > MAX_TRACK_ENTRIES) {
    throw new Error('That project has too many tracks.')
  }

  const tracks: ProjectTrackEntry[] = []
  const seen = new Set<string>()
  for (let index = 0; index < rawTracks.length; index++) {
    const entry = sanitiseTrack(rawTracks[index], index)
    if (!entry) continue
    let id = entry.id
    let suffix = 1
    while (seen.has(id)) id = `${entry.id}-${suffix++}`
    seen.add(id)
    tracks.push({ ...entry, id })
  }

  return {
    format: FORMAT,
    version,
    app: text(raw.app, '', 64),
    savedAt: text(raw.savedAt, '', 64),
    mode: choice(raw.mode, ['single', 'compilation'] as const, 'compilation'),
    compilationName: text(raw.compilationName, 'Sifr Mix', 80),
    gap: numberIn(raw.gap, 0.5, 0, 3),
    normalise: bool(raw.normalise, false),
    config: sanitiseConfig(raw.config),
    style: sanitiseStyle(raw.style),
    selectedTrackId:
      typeof raw.selectedTrackId === 'string' ? raw.selectedTrackId.slice(0, 128) : null,
    single: sanitiseTrack(raw.single, tracks.length),
    tracks,
    artwork: sanitiseMedia(raw.artwork),
    logo: sanitiseMedia(raw.logo)
  }
}
