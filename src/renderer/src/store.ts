import { create } from 'zustand'
import { loadTrack, type Track } from './core/audio/decode'
import { analyseTrack, type Analysis } from './core/audio/analyse'
import { Playback } from './core/audio/playback'
import { loadArtwork, type Artwork } from './core/artwork/image'
import { loadLogo as readLogo, type Logo } from './core/artwork/logo'
import { DEFAULT_STYLE, VisualScene, type StyleState } from './core/render/scene'
import { ensureFonts } from './core/render/overlay'
import {
  EncodeSetupError,
  ExportCancelled,
  exportVideo,
  negotiatePlans,
  type EncodePlan
} from './core/export/encode'
import { formatBytes, safeFileName, stripExtension } from './lib/format'
import { MAX_AUDIO_BYTES, MAX_IMAGE_BYTES, MAX_LOGO_BYTES } from '../../shared/api'

export type Aspect = '16:9' | '9:16' | '1:1'
export type ExportConfig = { aspect: Aspect; fps: 30 | 60; quality: 'standard' | 'high' }
export type ExportPhase = 'idle' | 'preparing' | 'rendering' | 'finishing'

export type ExportState = {
  active: boolean
  phase: ExportPhase
  ratio: number
  etaSeconds: number
  framesPerSecond: number
}

export type ExportResultInfo = { path: string; size: number; label: string }

type Busy = { label: string; ratio: number }

type State = {
  track: Track | null
  analysis: Analysis | null
  artwork: Artwork | null
  logo: Logo | null
  title: string
  artist: string
  style: StyleState
  config: ExportConfig
  plan: EncodePlan | null
  planError: string | null
  busy: Busy | null
  exporting: ExportState
  error: string | null
  result: ExportResultInfo | null

  setTitle(value: string): void
  setArtist(value: string): void
  patchStyle(patch: Partial<StyleState>): void
  patchConfig(patch: Partial<ExportConfig>): void
  refreshPlan(): Promise<void>
  loadAudio(bytes: ArrayBuffer, name: string): Promise<void>
  loadImage(bytes: ArrayBuffer, name: string): Promise<void>
  loadLogo(bytes: ArrayBuffer, name: string): Promise<void>
  clearLogo(): void
  runExport(): Promise<void>
  cancelExport(): void
  dismissError(): void
  dismissResult(): void
  resetStyle(): void
}

const idleExport: ExportState = {
  active: false,
  phase: 'idle',
  ratio: 0,
  etaSeconds: 0,
  framesPerSecond: 0
}

let playbackInstance: Playback | null = null
let audioToken = 0
let planToken = 0
let cancelRequest: (() => void) | null = null

export function getPlayback(): Playback {
  if (!playbackInstance) playbackInstance = new Playback()
  return playbackInstance
}

export function dimensionsFor(aspect: Aspect): { width: number; height: number } {
  if (aspect === '9:16') return { width: 1080, height: 1920 }
  if (aspect === '1:1') return { width: 1080, height: 1080 }
  return { width: 1920, height: 1080 }
}

export function bitrateFor(
  width: number,
  height: number,
  fps: number,
  quality: ExportConfig['quality']
): number {
  const coefficient = quality === 'high' ? 0.145 : 0.075
  const raw = width * height * fps * coefficient
  return Math.round(Math.min(40_000_000, Math.max(4_000_000, raw)))
}

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function swapExtension(path: string, container: 'mp4' | 'webm'): string {
  if (/\.(mp4|webm)$/i.test(path)) return path.replace(/\.(mp4|webm)$/i, `.${container}`)
  return `${path}.${container}`
}

export const useSifr = create<State>()((set, get) => ({
  track: null,
  analysis: null,
  artwork: null,
  logo: null,
  title: '',
  artist: '',
  style: DEFAULT_STYLE,
  config: { aspect: '16:9', fps: 60, quality: 'high' },
  plan: null,
  planError: null,
  busy: null,
  exporting: idleExport,
  error: null,
  result: null,

  setTitle: (value) => set({ title: value }),
  setArtist: (value) => set({ artist: value }),
  patchStyle: (patch) => set((state) => ({ style: { ...state.style, ...patch } })),
  patchConfig: (patch) => {
    set((state) => ({ config: { ...state.config, ...patch } }))
    void get().refreshPlan()
  },
  resetStyle: () => set({ style: DEFAULT_STYLE }),

  refreshPlan: async () => {
    const token = ++planToken
    const { width, height } = dimensionsFor(get().config.aspect)
    const fps = get().config.fps
    const bitrate = bitrateFor(width, height, fps, get().config.quality)
    try {
      const plans = await negotiatePlans({ width, height, fps, bitrate })
      if (token !== planToken) return
      set({ plan: plans[0], planError: null })
    } catch (error) {
      if (token !== planToken) return
      set({ plan: null, planError: describe(error) })
    }
  },

  loadAudio: async (bytes, name) => {
    const token = ++audioToken
    if (bytes.byteLength > MAX_AUDIO_BYTES) {
      set({ error: 'That file is larger than 600 MB. Try a compressed copy.' })
      return
    }

    set({ busy: { label: 'Decoding audio', ratio: 0.02 }, error: null, result: null })
    try {
      const track = await loadTrack(bytes, name)
      if (token !== audioToken) return
      if (track.duration < 1) throw new Error('That track is shorter than a second.')

      getPlayback().load(track.buffer)
      const fallbackTitle = track.tags.title || stripExtension(name)
      set({
        track,
        analysis: null,
        busy: { label: 'Analysing audio', ratio: 0.06 },
        title: fallbackTitle || get().title,
        artist: track.tags.artist || get().artist
      })

      const analysis = await analyseTrack(track.mono, track.sampleRate, (ratio) => {
        if (token !== audioToken) return
        set({ busy: { label: 'Analysing audio', ratio: 0.06 + ratio * 0.94 } })
      })
      if (token !== audioToken) return
      set({ analysis, busy: null })
    } catch (error) {
      if (token !== audioToken) return
      set({ busy: null, error: `Could not read that audio file. ${describe(error)}` })
    }
  },

  loadImage: async (bytes) => {
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      set({ error: 'That image is larger than 80 MB.' })
      return
    }
    set({ busy: { label: 'Reading artwork', ratio: 0.4 }, error: null })
    try {
      const artwork = await loadArtwork(bytes)
      set((state) => ({
        artwork,
        busy: null,
        style: {
          ...state.style,
          paletteMode: 'auto',
          accent: artwork.palette.accentHex,
          accentAlt: artwork.palette.accentAltHex
        }
      }))
    } catch (error) {
      set({ busy: null, error: `Could not read that image. ${describe(error)}` })
    }
  },

  loadLogo: async (bytes, name) => {
    if (bytes.byteLength > MAX_LOGO_BYTES) {
      set({ error: 'That logo is larger than 20 MB. Try a smaller file.' })
      return
    }
    try {
      const logo = await readLogo(bytes, name)
      set({ logo, error: null })
    } catch (error) {
      set({ error: `Could not read that logo. ${describe(error)}` })
    }
  },

  clearLogo: () => set({ logo: null }),

  runExport: async () => {
    const state = get()
    if (state.exporting.active) return
    if (!state.track || !state.analysis || !state.artwork) {
      set({ error: 'Add a track and a background image before exporting.' })
      return
    }

    await ensureFonts()

    const { width, height } = dimensionsFor(state.config.aspect)
    const fps = state.config.fps
    const bitrate = bitrateFor(width, height, fps, state.config.quality)
    const settings = { width, height, fps, bitrate }

    let plans: EncodePlan[]
    try {
      plans = await negotiatePlans(settings)
    } catch (error) {
      set({ error: describe(error), plan: null, planError: describe(error) })
      return
    }
    set({ plan: plans[0], planError: null })

    const base = safeFileName(
      [state.title || stripExtension(state.track.name), state.artist].filter(Boolean).join(' - ')
    )
    const destination = await window.sifr.chooseExportPath(
      `${base || 'sifr visualiser'}.${plans[0].container}`
    )
    if (!destination) return

    let cancelled = false
    cancelRequest = () => {
      cancelled = true
    }

    set({
      error: null,
      result: null,
      exporting: { ...idleExport, active: true, phase: 'preparing' }
    })

    const scene = VisualScene.create(width, height)
    try {
      scene.setAnalysis(state.analysis)
      scene.setArtwork(state.artwork)

      let attempt = 0
      let destinationPath = destination

      while (attempt < plans.length) {
        const plan = plans[attempt]
        try {
          const result = await exportVideo({
            scene,
            track: state.track,
            palette: state.artwork.palette,
            style: state.style,
            logo: state.logo,
            title: state.title,
            artist: state.artist,
            settings,
            plan,
            destination: destinationPath,
            shouldCancel: () => cancelled,
            onProgress: (progress) => {
              set({
                exporting: {
                  active: true,
                  phase: 'rendering',
                  ratio: progress.ratio,
                  etaSeconds: progress.etaSeconds,
                  framesPerSecond: progress.framesPerSecond
                }
              })
            }
          })

          const suffix = attempt > 0 ? ' · fallback container' : ''
          set({
            exporting: idleExport,
            result: {
              path: result.path,
              size: result.size,
              label: `${width}×${height} · ${plan.label} · ${formatBytes(result.size)}${suffix}`
            }
          })
          return
        } catch (error) {
          if (error instanceof ExportCancelled) {
            set({ exporting: idleExport })
            return
          }
          if (error instanceof EncodeSetupError && attempt + 1 < plans.length) {
            attempt += 1
            destinationPath = swapExtension(destination, plans[attempt].container)
            set({ exporting: { ...idleExport, active: true, phase: 'preparing' } })
            continue
          }
          set({ exporting: idleExport, error: `Export failed. ${describe(error)}` })
          return
        }
      }
    } catch (error) {
      set({ exporting: idleExport, error: `Export failed. ${describe(error)}` })
    } finally {
      cancelRequest = null
      scene.dispose()
    }
  },

  cancelExport: () => {
    cancelRequest?.()
  },

  dismissError: () => set({ error: null }),
  dismissResult: () => set({ result: null })
}))
