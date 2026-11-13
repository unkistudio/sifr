import { create } from 'zustand'
import { loadTrack, type Track } from './core/audio/decode'
import { analyseTrack, type Analysis } from './core/audio/analyse'
import { Playback } from './core/audio/playback'
import { loadArtwork, type Artwork } from './core/artwork/image'
import { loadLogo as readLogo, type Logo } from './core/artwork/logo'
import { DEFAULT_STYLE, VisualScene, type StyleState } from './core/render/scene'
import { ensureFonts } from './core/render/overlay'
import {
  buildExportOptions,
  EncodeSetupError,
  ExportCancelled,
  exportVideo,
  negotiatePlans,
  type ExportOption
} from './core/export/encode'
import { formatBytes, safeFileName, stripExtension } from './lib/format'
import {
  MAX_AUDIO_BYTES,
  MAX_IMAGE_BYTES,
  MAX_LOGO_BYTES,
  type FfmpegInfo
} from '../../shared/api'

export type Aspect = '16:9' | '9:16' | '1:1'
export type ExportConfig = { aspect: Aspect; fps: 30 | 60; quality: 'standard' | 'high' }
export type ExportPhase = 'idle' | 'preparing' | 'rendering' | 'converting' | 'finishing'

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
  plan: ExportOption | null
  options: ExportOption[]
  ffmpeg: FfmpegInfo | null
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
  options: [],
  ffmpeg: null,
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
      let ffmpeg: FfmpegInfo = {
        available: false,
        hasH264: false,
        hasAac: false,
        version: null,
        platform: 'unknown'
      }
      try {
        ffmpeg = await window.sifr.ffmpegInfo()
      } catch {
        /* keep native plans if the probe fails */
      }
      if (token !== planToken) return
      const options = buildExportOptions(plans, ffmpeg)
      set({ plan: options[0] ?? null, options, ffmpeg, planError: null })
    } catch (error) {
      if (token !== planToken) return
      set({ plan: null, options: [], planError: describe(error) })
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

    let options: ExportOption[]
    let ffmpeg: FfmpegInfo
    try {
      const plans = await negotiatePlans(settings)
      try {
        ffmpeg = await window.sifr.ffmpegInfo()
      } catch {
        ffmpeg = {
          available: false,
          hasH264: false,
          hasAac: false,
          version: null,
          platform: 'unknown'
        }
      }
      options = buildExportOptions(plans, ffmpeg)
    } catch (error) {
      set({ error: describe(error), plan: null, options: [], planError: describe(error) })
      return
    }

    if (options.length === 0) {
      const message = 'No export format is available.'
      set({ error: message, plan: null, options: [], planError: message })
      return
    }

    const preferred = options[0]
    set({ plan: preferred, options, ffmpeg, planError: null })

    const base = safeFileName(
      [state.title || stripExtension(state.track.name), state.artist].filter(Boolean).join(' - ')
    )
    const containers = [...new Set(options.map((option) => option.container))]
    const destination = await window.sifr.chooseExportPath(
      `${base || 'sifr visualiser'}.${preferred.container}`,
      containers
    )
    if (!destination) return

    const extension = destination.toLowerCase().endsWith('.mp4') ? 'mp4' : 'webm'
    const selected = options.find((option) => option.container === extension) ?? preferred
    set({ plan: selected })

    let cancelled = false
    let transcodeJob: string | null = null
    cancelRequest = () => {
      cancelled = true
      if (transcodeJob) void window.sifr.cancelTranscode(transcodeJob)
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

      const renderProgress = (progress: {
        ratio: number
        etaSeconds: number
        framesPerSecond: number
      }): void => {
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

      if (selected.viaFfmpeg) {
        const temp = await window.sifr.createTempExportPath('webm')
        await exportVideo({
          scene,
          track: state.track,
          palette: state.artwork.palette,
          style: state.style,
          logo: state.logo,
          title: state.title,
          artist: state.artist,
          settings,
          plan: selected.renderPlan,
          destination: temp,
          shouldCancel: () => cancelled,
          onProgress: renderProgress
        })

        if (cancelled) {
          set({ exporting: idleExport })
          return
        }

        const jobId = `${Date.now()}-${Math.random().toString(36).slice(2)}`
        transcodeJob = jobId
        const startedAt = performance.now()
        const subscriptionId = window.sifr.onTranscodeProgress((progress) => {
          if (progress.jobId !== jobId) return
          const elapsed = (performance.now() - startedAt) / 1000
          const etaSeconds =
            progress.ratio > 0.001
              ? Math.max(0, (elapsed / progress.ratio) * (1 - progress.ratio))
              : 0
          set({
            exporting: {
              active: true,
              phase: 'converting',
              ratio: progress.ratio,
              etaSeconds,
              framesPerSecond: 0
            }
          })
        })

        set({ exporting: { ...idleExport, active: true, phase: 'converting' } })
        try {
          const converted = await window.sifr.transcodeToMp4(
            temp,
            destination,
            state.track.duration,
            jobId
          )
          if (cancelled) {
            set({ exporting: idleExport })
            return
          }
          set({
            exporting: idleExport,
            result: {
              path: converted.path,
              size: converted.size,
              label: `${width}×${height} · ${selected.label} · ${formatBytes(converted.size)}`
            }
          })
          return
        } finally {
          window.sifr.offTranscodeProgress(subscriptionId)
          transcodeJob = null
        }
      }

      let option = selected
      let destinationPath = destination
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
          plan: option.renderPlan,
          destination: destinationPath,
          shouldCancel: () => cancelled,
          onProgress: renderProgress
        })
        set({
          exporting: idleExport,
          result: {
            path: result.path,
            size: result.size,
            label: `${width}×${height} · ${option.label} · ${formatBytes(result.size)}`
          }
        })
        return
      } catch (error) {
        const webm = options.find(
          (candidate) => candidate.container === 'webm' && !candidate.viaFfmpeg
        )
        if (error instanceof EncodeSetupError && option.container === 'mp4' && webm) {
          option = webm
          destinationPath = swapExtension(destination, 'webm')
          set({ plan: webm, exporting: { ...idleExport, active: true, phase: 'preparing' } })
          const result = await exportVideo({
            scene,
            track: state.track,
            palette: state.artwork.palette,
            style: state.style,
            logo: state.logo,
            title: state.title,
            artist: state.artist,
            settings,
            plan: webm.renderPlan,
            destination: destinationPath,
            shouldCancel: () => cancelled,
            onProgress: renderProgress
          })
          set({
            exporting: idleExport,
            result: {
              path: result.path,
              size: result.size,
              label: `${width}×${height} · ${option.label} · ${formatBytes(result.size)} · fallback container`
            }
          })
          return
        }
        throw error
      }
    } catch (error) {
      if (cancelled || error instanceof ExportCancelled) {
        set({ exporting: idleExport })
        return
      }
      set({ exporting: idleExport, error: `Export failed. ${describe(error)}` })
    } finally {
      cancelRequest = null
      transcodeJob = null
      scene.dispose()
    }
  },

  cancelExport: () => {
    cancelRequest?.()
  },

  dismissError: () => set({ error: null }),
  dismissResult: () => set({ result: null })
}))
