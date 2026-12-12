import { create } from 'zustand'
import { loadTrack, type Track } from './core/audio/decode'
import { analyseTrack, type Analysis } from './core/audio/analyse'
import { detectAiTrack, verdictFor, type AiDetection } from './core/audio/ai/detect'
import { readAiHints } from './core/audio/ai/hints'
import { FAKEPRINT_MODEL_VERSION } from './core/audio/ai/model'
import { Playback } from './core/audio/playback'
import {
  buildTimeline,
  MAX_COMPILATION_SECONDS,
  type CompilationTrack,
  type Timeline
} from './core/audio/timeline'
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
  PROJECT_EXTENSION,
  type FfmpegInfo,
  type ProjectFile
} from '../../shared/api'
import {
  decodeProject,
  encodeProject,
  type ProjectSnapshot,
  type ProjectTrackEntry,
  type ProjectTrackInput
} from './core/project/format'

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

export type ExportResultInfo = {
  path: string
  size: number
  label: string
  /** Toast heading; defaults to "Export complete". */
  title?: string
}

type Busy = { label: string; ratio: number }

export type AudioFileInput = {
  name: string
  size: number
  read: () => Promise<ArrayBuffer>
}

type State = {
  mode: 'single' | 'compilation'
  singleTrack: CompilationTrack | null
  tracks: CompilationTrack[]
  timeline: Timeline | null
  compilationName: string
  gap: number
  normalise: boolean
  selectedTrackId: string | null
  activeTrackId: string | null
  playbackEpoch: number
  artwork: Artwork | null
  logo: Logo | null
  style: StyleState
  config: ExportConfig
  plan: ExportOption | null
  options: ExportOption[]
  ffmpeg: FfmpegInfo | null
  planError: string | null
  busy: Busy | null
  aiScanning: string | null
  aiProgress: number
  exporting: ExportState
  error: string | null
  result: ExportResultInfo | null

  setMode(mode: 'single' | 'compilation'): void
  setCompilationName(value: string): void
  setTrackTitle(id: string, value: string): void
  setTrackArtist(id: string, value: string): void
  setGap(value: number): void
  setNormalise(value: boolean): void
  selectTrack(id: string | null): void
  setActiveTrack(id: string | null): void
  addTracks(items: AudioFileInput[]): Promise<void>
  loadSingleTrack(items: AudioFileInput[]): Promise<void>
  checkTrackAi(id: string): Promise<void>
  removeTrack(id: string): void
  moveTrack(id: string, delta: number): void
  moveTrackTo(id: string, targetIndex: number): void
  clearTracks(): void
  patchStyle(patch: Partial<StyleState>): void
  patchConfig(patch: Partial<ExportConfig>): void
  refreshPlan(): Promise<void>
  loadImage(bytes: ArrayBuffer, name: string): Promise<void>
  loadLogo(bytes: ArrayBuffer, name: string): Promise<void>
  clearLogo(): void
  saveProject(): Promise<void>
  openProject(): Promise<void>
  loadProject(file: ProjectFile): Promise<void>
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
let trackToken = 0
let planToken = 0
let aiToken = 0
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

function toStereo(buffer: AudioBuffer): AudioBuffer {
  if (buffer.numberOfChannels === 2) return buffer
  const stereo = new AudioBuffer({
    length: buffer.length,
    sampleRate: buffer.sampleRate,
    numberOfChannels: 2
  })
  const mono = buffer.getChannelData(0)
  stereo.copyToChannel(mono, 0)
  stereo.copyToChannel(mono, 1)
  return stereo
}

function applyGain(buffer: AudioBuffer, gain: number): void {
  if (Math.abs(gain - 1) < 1e-4) return
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel)
    for (let i = 0; i < data.length; i++) data[i] *= gain
  }
}

function naturalGainFor(mono: Float32Array, peak: number): number {
  let sum = 0
  for (let i = 0; i < mono.length; i++) sum += mono[i] * mono[i]
  const rms = Math.sqrt(sum / Math.max(1, mono.length))
  let gain = 0.125 / Math.max(rms, 0.001)
  gain = Math.min(4, Math.max(0.25, gain))
  return Math.min(gain, 0.98 / Math.max(peak, 0.0001))
}

function makeCompilationTrack(
  id: string,
  track: Track,
  analysis: Analysis,
  item: AudioFileInput,
  normalise: boolean,
  source: Uint8Array
): CompilationTrack {
  const naturalGain = naturalGainFor(track.mono, track.peak)
  const buffer = toStereo(track.buffer)
  const appliedGain = normalise ? naturalGain : 1
  if (normalise) applyGain(buffer, appliedGain)

  return {
    id,
    name: item.name,
    buffer,
    analysis,
    title: track.tags.title || stripExtension(item.name),
    artist: track.tags.artist || '',
    duration: buffer.duration,
    sampleRate: track.sampleRate,
    channels: track.channels,
    naturalGain,
    appliedGain,
    source,
    ai: null
  }
}

/** Each restored track gets its own buffer so normalisation stays per-track. */
function copyAudioBuffer(buffer: AudioBuffer): AudioBuffer {
  if (buffer.numberOfChannels !== 2) return toStereo(buffer)
  const copy = new AudioBuffer({
    length: buffer.length,
    sampleRate: buffer.sampleRate,
    numberOfChannels: 2
  })
  copy.copyToChannel(buffer.getChannelData(0), 0)
  copy.copyToChannel(buffer.getChannelData(1), 1)
  return copy
}

function makeProjectTrack(
  entry: ProjectTrackEntry,
  track: Track,
  analysis: Analysis,
  source: Uint8Array,
  buffer: AudioBuffer
): CompilationTrack {
  const ai: AiDetection | null =
    entry.ai && entry.ai.model === FAKEPRINT_MODEL_VERSION
      ? {
          probability: entry.ai.probability,
          verdict: verdictFor(entry.ai.probability),
          hints: readAiHints(source, entry.name),
          model: entry.ai.model,
          checkedAt: 0
        }
      : null

  return {
    id: entry.id,
    name: entry.name,
    buffer,
    analysis,
    title: entry.title,
    artist: entry.artist,
    duration: buffer.duration,
    sampleRate: track.sampleRate,
    channels: track.channels,
    naturalGain: naturalGainFor(track.mono, track.peak),
    appliedGain: entry.gain,
    source,
    ai
  }
}

function projectTrack(track: CompilationTrack): ProjectTrackInput {
  return {
    id: track.id,
    name: track.name,
    title: track.title,
    artist: track.artist,
    appliedGain: track.appliedGain,
    source: track.source,
    ai:
      track.ai && track.ai.probability !== null
        ? { probability: track.ai.probability, model: track.ai.model }
        : null
  }
}

export const useSifr = create<State>()((set, get) => ({
  mode: 'single',
  singleTrack: null,
  tracks: [],
  timeline: null,
  compilationName: 'Sifr Mix',
  gap: 0.5,
  normalise: false,
  selectedTrackId: null,
  activeTrackId: null,
  playbackEpoch: 0,
  artwork: null,
  logo: null,
  style: DEFAULT_STYLE,
  config: { aspect: '16:9', fps: 60, quality: 'high' },
  plan: null,
  options: [],
  ffmpeg: null,
  planError: null,
  busy: null,
  aiScanning: null,
  aiProgress: 0,
  exporting: idleExport,
  error: null,
  result: null,

  setMode: (mode) => {
    const state = get()
    if (state.mode === mode || state.busy) return

    if (mode === 'compilation') {
      let tracks = state.tracks
      let selectedTrackId = state.selectedTrackId
      if (tracks.length === 0 && state.singleTrack) {
        tracks = [state.singleTrack]
        selectedTrackId = state.singleTrack.id
      }
      const timeline = buildTimeline(tracks, state.gap)
      getPlayback().load(timeline)
      set({
        mode: 'compilation',
        tracks,
        selectedTrackId,
        timeline,
        activeTrackId: null,
        playbackEpoch: state.playbackEpoch + 1
      })
      return
    }

    let singleTrack = state.singleTrack
    if (state.tracks.length > 0) {
      singleTrack =
        state.tracks.find((track) => track.id === state.selectedTrackId) ?? state.tracks[0]
    }
    const timeline = buildTimeline(singleTrack ? [singleTrack] : [], 0)
    getPlayback().load(timeline)
    set({
      mode: 'single',
      singleTrack,
      timeline,
      activeTrackId: null,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  setCompilationName: (value) => set({ compilationName: value }),

  setTrackTitle: (id, value) => {
    const state = get()
    if (state.mode === 'single') {
      if (!state.singleTrack || state.singleTrack.id !== id) return
      const singleTrack = { ...state.singleTrack, title: value }
      const tracks = state.tracks.map((track) =>
        track.id === singleTrack.id ? singleTrack : track
      )
      set({ singleTrack, tracks, timeline: buildTimeline([singleTrack], 0) })
      return
    }
    const tracks = state.tracks.map((track) =>
      track.id === id ? { ...track, title: value } : track
    )
    set({ tracks, timeline: buildTimeline(tracks, state.gap) })
  },

  setTrackArtist: (id, value) => {
    const state = get()
    if (state.mode === 'single') {
      if (!state.singleTrack || state.singleTrack.id !== id) return
      const singleTrack = { ...state.singleTrack, artist: value }
      const tracks = state.tracks.map((track) =>
        track.id === singleTrack.id ? singleTrack : track
      )
      set({ singleTrack, tracks, timeline: buildTimeline([singleTrack], 0) })
      return
    }
    const tracks = state.tracks.map((track) =>
      track.id === id ? { ...track, artist: value } : track
    )
    set({ tracks, timeline: buildTimeline(tracks, state.gap) })
  },

  setGap: (value) => {
    const state = get()
    if (state.busy || state.mode !== 'compilation') return
    if (state.tracks.length < 2) {
      set({ gap: value })
      return
    }
    const sum = state.tracks.reduce((total, track) => total + track.duration, 0)
    const maxGap = Math.max(0, (MAX_COMPILATION_SECONDS - sum) / (state.tracks.length - 1))
    const gap = Math.min(Math.max(0, value), Math.min(3, maxGap))
    if (Math.abs(gap - state.gap) < 1e-6) return
    const timeline = buildTimeline(state.tracks, gap)
    getPlayback().load(timeline)
    set({
      gap,
      timeline,
      activeTrackId: null,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  setNormalise: (value) => {
    const state = get()
    if (state.busy || state.mode !== 'compilation' || value === state.normalise) return

    // Restored tracks can share a buffer when they came from the same media,
    // so apply the gain once per buffer rather than once per playlist row.
    const buffers = new Map<AudioBuffer, { applied: number; target: number }>()
    for (const track of state.tracks) {
      if (buffers.has(track.buffer)) continue
      buffers.set(track.buffer, {
        applied: track.appliedGain,
        target: value ? track.naturalGain : 1
      })
    }
    for (const [buffer, { applied, target }] of buffers) {
      const delta = target / (applied || 1)
      if (Math.abs(delta - 1) > 1e-4) applyGain(buffer, delta)
    }

    const update = (track: CompilationTrack): CompilationTrack => ({
      ...track,
      appliedGain: buffers.get(track.buffer)?.target ?? track.appliedGain
    })
    const tracks = state.tracks.map(update)
    const singleTrack = state.singleTrack ? update(state.singleTrack) : null
    const timeline = buildTimeline(tracks, state.gap)
    getPlayback().load(timeline)
    set({
      normalise: value,
      tracks,
      singleTrack,
      timeline,
      activeTrackId: null,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  selectTrack: (id) => set({ selectedTrackId: id }),
  setActiveTrack: (id) => set({ activeTrackId: id }),

  checkTrackAi: async (id) => {
    const state = get()
    if (state.aiScanning || state.busy || state.exporting.active) return
    const track =
      (state.singleTrack?.id === id ? state.singleTrack : null) ??
      state.tracks.find((candidate) => candidate.id === id) ??
      null
    if (!track) return
    if (track.ai && track.ai.verdict !== 'short') return

    const token = ++aiToken
    set({ aiScanning: id, aiProgress: 0, error: null })
    try {
      const ai = await detectAiTrack(
        track.buffer,
        track.source,
        track.name,
        track.appliedGain,
        (ratio) => {
          if (token !== aiToken) return
          set({ aiProgress: ratio })
        }
      )
      if (token !== aiToken) return

      const current = get()
      const stillThere =
        current.singleTrack?.id === id || current.tracks.some((candidate) => candidate.id === id)
      if (!stillThere) {
        set({ aiScanning: null, aiProgress: 0 })
        return
      }

      const patch = (candidate: CompilationTrack): CompilationTrack =>
        candidate.id === id ? { ...candidate, ai } : candidate
      set({
        singleTrack: current.singleTrack ? patch(current.singleTrack) : null,
        tracks: current.tracks.map(patch),
        aiScanning: null,
        aiProgress: 0
      })
    } catch (error) {
      if (token !== aiToken) return
      set({
        aiScanning: null,
        aiProgress: 0,
        error: `Could not check “${track.name}”. ${describe(error)}`
      })
    }
  },

  addTracks: async (items) => {
    if (items.length === 0 || get().busy || get().mode !== 'compilation') return
    const token = ++trackToken
    const state = get()
    const gap = state.gap
    const tracks = [...state.tracks]
    let added = 0
    let total = state.timeline?.duration ?? 0

    set({ error: null, result: null })
    for (let index = 0; index < items.length; index++) {
      if (token !== trackToken) return
      const item = items[index]
      if (item.size > MAX_AUDIO_BYTES) {
        set({ error: `“${item.name}” is larger than 600 MB and was skipped.` })
        continue
      }

      set({
        busy: {
          label: `Reading track ${index + 1} of ${items.length}`,
          ratio: (index + 0.05) / items.length
        }
      })

      try {
        const bytes = await item.read()
        if (token !== trackToken) return
        if (bytes.byteLength > MAX_AUDIO_BYTES) {
          throw new Error('That file is larger than 600 MB.')
        }

        const track = await loadTrack(bytes, item.name)
        if (token !== trackToken) return
        if (track.duration < 1) throw new Error('That track is shorter than a second.')

        const projected = total + (tracks.length > 0 ? gap : 0) + track.duration
        if (projected > MAX_COMPILATION_SECONDS) {
          set({
            error: `Mixes are limited to 90 minutes. “${item.name}” was not added.`
          })
          break
        }

        set({
          busy: {
            label: `Analysing track ${index + 1} of ${items.length}`,
            ratio: (index + 0.1) / items.length
          }
        })

        const analysis = await analyseTrack(track.mono, track.sampleRate, (ratio) => {
          if (token !== trackToken) return
          set({
            busy: {
              label: `Analysing track ${index + 1} of ${items.length}`,
              ratio: (index + 0.1 + ratio * 0.85) / items.length
            }
          })
        })
        if (token !== trackToken) return

        tracks.push(
          makeCompilationTrack(
            `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
            track,
            analysis,
            item,
            state.normalise,
            new Uint8Array(bytes)
          )
        )
        total = projected
        added += 1
      } catch (error) {
        set({ error: `Could not read “${item.name}”. ${describe(error)}` })
      }
    }

    if (token !== trackToken) return
    if (added === 0) {
      set({ busy: null })
      return
    }

    const finalGap = get().gap
    const timeline = buildTimeline(tracks, finalGap)
    getPlayback().load(timeline)
    const firstNew = tracks[state.tracks.length]
    set({
      tracks,
      timeline,
      selectedTrackId: firstNew?.id ?? state.selectedTrackId ?? tracks[0]?.id ?? null,
      activeTrackId: null,
      playbackEpoch: get().playbackEpoch + 1,
      busy: null
    })
  },

  loadSingleTrack: async (items) => {
    const item = items[0]
    if (!item || get().busy || get().mode !== 'single') return
    const token = ++trackToken
    set({ error: null, result: null })

    if (item.size > MAX_AUDIO_BYTES) {
      set({ error: `“${item.name}” is larger than 600 MB and was skipped.` })
      return
    }

    set({ busy: { label: 'Reading track', ratio: 0.05 } })
    try {
      const bytes = await item.read()
      if (token !== trackToken) return
      if (bytes.byteLength > MAX_AUDIO_BYTES) {
        throw new Error('That file is larger than 600 MB.')
      }

      const track = await loadTrack(bytes, item.name)
      if (token !== trackToken) return
      if (track.duration < 1) throw new Error('That track is shorter than a second.')

      set({ busy: { label: 'Analysing track', ratio: 0.1 } })
      const analysis = await analyseTrack(track.mono, track.sampleRate, (ratio) => {
        if (token !== trackToken) return
        set({ busy: { label: 'Analysing track', ratio: 0.1 + ratio * 0.88 } })
      })
      if (token !== trackToken) return

      const singleTrack = makeCompilationTrack(
        `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        track,
        analysis,
        item,
        false,
        new Uint8Array(bytes)
      )
      const timeline = buildTimeline([singleTrack], 0)
      getPlayback().load(timeline)
      set({
        singleTrack,
        timeline,
        activeTrackId: null,
        playbackEpoch: get().playbackEpoch + 1,
        busy: null
      })
    } catch (error) {
      if (token !== trackToken) return
      set({ busy: null, error: `Could not read that audio file. ${describe(error)}` })
    }
  },

  removeTrack: (id) => {
    const state = get()
    if (state.busy || state.mode !== 'compilation') return
    const cancelsAi = state.aiScanning === id
    if (cancelsAi) aiToken += 1
    const tracks = state.tracks.filter((track) => track.id !== id)
    const timeline = buildTimeline(tracks, state.gap)
    getPlayback().load(timeline)
    set({
      tracks,
      timeline,
      selectedTrackId:
        state.selectedTrackId === id ? (tracks[0]?.id ?? null) : state.selectedTrackId,
      activeTrackId: null,
      aiScanning: cancelsAi ? null : state.aiScanning,
      aiProgress: cancelsAi ? 0 : state.aiProgress,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  moveTrack: (id, delta) => {
    const state = get()
    if (state.busy || state.mode !== 'compilation') return
    const index = state.tracks.findIndex((track) => track.id === id)
    if (index < 0) return
    const target = index + delta
    if (target < 0 || target >= state.tracks.length) return
    const tracks = [...state.tracks]
    const [track] = tracks.splice(index, 1)
    tracks.splice(target, 0, track)
    const timeline = buildTimeline(tracks, state.gap)
    getPlayback().load(timeline)
    set({
      tracks,
      timeline,
      activeTrackId: null,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  moveTrackTo: (id, targetIndex) => {
    const state = get()
    if (state.busy || state.mode !== 'compilation') return
    const index = state.tracks.findIndex((track) => track.id === id)
    if (index < 0) return
    const target = Math.min(Math.max(0, targetIndex), state.tracks.length - 1)
    if (target === index) return
    const tracks = [...state.tracks]
    const [track] = tracks.splice(index, 1)
    tracks.splice(target, 0, track)
    const timeline = buildTimeline(tracks, state.gap)
    getPlayback().load(timeline)
    set({
      tracks,
      timeline,
      activeTrackId: null,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

  clearTracks: () => {
    const state = get()
    if (state.busy || state.mode !== 'compilation') return
    if (state.aiScanning) aiToken += 1
    const timeline = buildTimeline([], state.gap)
    getPlayback().load(timeline)
    set({
      tracks: [],
      timeline,
      selectedTrackId: null,
      activeTrackId: null,
      aiScanning: null,
      aiProgress: 0,
      playbackEpoch: state.playbackEpoch + 1
    })
  },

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

  loadImage: async (bytes, name) => {
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      set({ error: 'That image is larger than 80 MB.' })
      return
    }
    set({ busy: { label: 'Reading artwork', ratio: 0.4 }, error: null })
    try {
      const artwork = await loadArtwork(bytes, name)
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

  saveProject: async () => {
    const state = get()
    if (state.busy || state.exporting.active) return
    if (!state.singleTrack && state.tracks.length === 0) {
      set({ error: 'Add a track before saving a project.' })
      return
    }

    set({ busy: { label: 'Building project', ratio: 0.35 }, error: null, result: null })
    try {
      let appVersion = 'unknown'
      try {
        appVersion = (await window.sifr.info()).version
      } catch {
        /* the version is informational only */
      }

      const snapshot: ProjectSnapshot = {
        app: appVersion,
        mode: state.mode,
        compilationName: state.compilationName,
        gap: state.gap,
        normalise: state.normalise,
        config: state.config,
        style: state.style,
        selectedTrackId: state.selectedTrackId,
        single: state.singleTrack ? projectTrack(state.singleTrack) : null,
        tracks: state.tracks.map(projectTrack),
        artwork: state.artwork
          ? { name: state.artwork.name, source: state.artwork.source }
          : null,
        logo: state.logo ? { name: state.logo.name, source: state.logo.source } : null
      }

      const bytes = encodeProject(snapshot)
      set({ busy: { label: 'Saving project', ratio: 0.75 } })

      const first = state.timeline?.segments[0]?.track
      const base =
        state.mode === 'single' && first
          ? [first.title || stripExtension(first.name), first.artist]
              .filter(Boolean)
              .join(' - ')
          : state.compilationName || 'Sifr Mix'
      const name = `${safeFileName(base) || 'sifr-visualiser'}.${PROJECT_EXTENSION}`

      const saved = await window.sifr.saveProject(bytes, name)
      if (!saved) {
        set({ busy: null })
        return
      }
      const fileName = saved.path.split(/[\\/]/).pop() ?? name
      set({
        busy: null,
        result: {
          title: 'Project saved',
          path: saved.path,
          size: saved.size,
          label: `${fileName} · ${formatBytes(saved.size)}`
        }
      })
    } catch (error) {
      set({ busy: null, error: `Could not save that project. ${describe(error)}` })
    }
  },

  openProject: async () => {
    if (get().busy || get().exporting.active) return
    set({ error: null, result: null })
    try {
      const file = await window.sifr.openProject()
      if (!file) return
      await get().loadProject(file)
    } catch (error) {
      set({ error: `Could not open that project. ${describe(error)}` })
    }
  },

  loadProject: async (file) => {
    const state = get()
    if (state.busy || state.exporting.active) return
    if (
      (state.singleTrack || state.tracks.length > 0) &&
      !window.confirm('Open this project and replace the current session?')
    ) {
      return
    }

    if (state.aiScanning) {
      aiToken += 1
      set({ aiScanning: null, aiProgress: 0 })
    }

    set({ busy: { label: 'Opening project', ratio: 0.02 }, error: null, result: null })
    try {
      const { manifest, blobs } = decodeProject(file.bytes)

      if (manifest.artwork && blobs[manifest.artwork.blob].byteLength > MAX_IMAGE_BYTES) {
        throw new Error('The artwork in that project is larger than 80 MB.')
      }
      if (manifest.logo && blobs[manifest.logo.blob].byteLength > MAX_LOGO_BYTES) {
        throw new Error('The logo in that project is larger than 20 MB.')
      }

      const entries = [...manifest.tracks, ...(manifest.single ? [manifest.single] : [])]
      const firstEntry = new Map<number, ProjectTrackEntry>()
      const uniqueBlobs: number[] = []
      for (const entry of entries) {
        if (firstEntry.has(entry.blob)) continue
        if (blobs[entry.blob].byteLength > MAX_AUDIO_BYTES) {
          throw new Error('A track in that project is larger than 600 MB.')
        }
        firstEntry.set(entry.blob, entry)
        uniqueBlobs.push(entry.blob)
      }

      const tracksByBlob = new Map<number, Track>()
      const analysisByBlob = new Map<number, Analysis>()
      const sourceByBlob = new Map<number, Uint8Array>()
      const share = 0.72 / Math.max(1, uniqueBlobs.length)

      for (let index = 0; index < uniqueBlobs.length; index++) {
        const blobIndex = uniqueBlobs[index]
        const entry = firstEntry.get(blobIndex)
        if (!entry) continue
        const start = 0.04 + index * share
        set({
          busy: {
            label: `Reading track ${index + 1} of ${uniqueBlobs.length}`,
            ratio: start
          }
        })
        // Copy the blob so the track does not retain the whole project buffer.
        const source = blobs[blobIndex].slice()
        sourceByBlob.set(blobIndex, source)
        const track = await loadTrack(source.buffer as ArrayBuffer, entry.name)
        if (track.duration < 1) throw new Error(`“${entry.name}” is shorter than a second.`)

        set({
          busy: {
            label: `Analysing track ${index + 1} of ${uniqueBlobs.length}`,
            ratio: start + share * 0.05
          }
        })
        const analysis = await analyseTrack(track.mono, track.sampleRate, (ratio) => {
          set({
            busy: {
              label: `Analysing track ${index + 1} of ${uniqueBlobs.length}`,
              ratio: start + share * (0.05 + ratio * 0.9)
            }
          })
        })
        tracksByBlob.set(blobIndex, track)
        analysisByBlob.set(blobIndex, analysis)
      }

      // Reject an over-long mix before turning repeated references into buffers.
      const mixDuration = manifest.tracks.reduce(
        (total, entry) => total + (tracksByBlob.get(entry.blob)?.duration ?? 0),
        0
      )
      if (mixDuration > MAX_COMPILATION_SECONDS) {
        throw new Error('That mix is longer than 90 minutes.')
      }

      const built = new Map<string, CompilationTrack>()
      const variants = new Map<string, AudioBuffer>()
      const primaryGains = new Map<number, number>()
      const primaryBuffers = new Map<number, AudioBuffer>()
      const build = (entry: ProjectTrackEntry): CompilationTrack => {
        const key = `${entry.blob}:${entry.id}`
        const cached = built.get(key)
        if (cached) return cached

        const base = tracksByBlob.get(entry.blob)!
        let primaryGain = primaryGains.get(entry.blob)
        let primaryBuffer = primaryBuffers.get(entry.blob)
        if (!primaryBuffer) {
          // The first entry takes over the decoded buffer; other gains get a copy.
          primaryGain = entry.gain
          primaryBuffer = toStereo(base.buffer)
          if (primaryGain !== 1) applyGain(primaryBuffer, primaryGain)
          primaryGains.set(entry.blob, primaryGain)
          primaryBuffers.set(entry.blob, primaryBuffer)
          variants.set(`${entry.blob}:${primaryGain}`, primaryBuffer)
        }

        const variantKey = `${entry.blob}:${entry.gain}`
        let buffer = variants.get(variantKey)
        if (!buffer) {
          buffer = copyAudioBuffer(primaryBuffer)
          applyGain(buffer, entry.gain / (primaryGain ?? 1))
          variants.set(variantKey, buffer)
        }

        const track = makeProjectTrack(
          entry,
          base,
          analysisByBlob.get(entry.blob)!,
          sourceByBlob.get(entry.blob)!,
          buffer
        )
        built.set(key, track)
        return track
      }

      const tracks = manifest.tracks.map(build)
      const single = manifest.single ? build(manifest.single) : (tracks[0] ?? null)

      let artwork: Artwork | null = null
      if (manifest.artwork) {
        set({ busy: { label: 'Reading artwork', ratio: 0.8 } })
        const source = blobs[manifest.artwork.blob].slice()
        artwork = await loadArtwork(source.buffer as ArrayBuffer, manifest.artwork.name)
      }

      let logo: Logo | null = null
      if (manifest.logo) {
        set({ busy: { label: 'Reading logo', ratio: 0.86 } })
        const source = blobs[manifest.logo.blob].slice()
        logo = await readLogo(source.buffer as ArrayBuffer, manifest.logo.name)
      }

      const maxGap =
        tracks.length > 1
          ? Math.max(0, (MAX_COMPILATION_SECONDS - mixDuration) / (tracks.length - 1))
          : manifest.gap
      const gap = Math.min(Math.min(3, maxGap), manifest.gap)
      const timeline = buildTimeline(
        manifest.mode === 'single' ? (single ? [single] : []) : tracks,
        manifest.mode === 'single' ? 0 : gap
      )

      getPlayback().load(timeline)
      const trackCount = timeline.segments.length
      set({
        mode: manifest.mode,
        singleTrack: single,
        tracks,
        timeline,
        compilationName: manifest.compilationName,
        gap: manifest.mode === 'compilation' ? gap : manifest.gap,
        normalise: manifest.normalise,
        selectedTrackId:
          manifest.selectedTrackId && tracks.some((track) => track.id === manifest.selectedTrackId)
            ? manifest.selectedTrackId
            : (tracks[0]?.id ?? null),
        activeTrackId: null,
        artwork,
        logo,
        style: manifest.style,
        config: manifest.config,
        busy: null,
        playbackEpoch: get().playbackEpoch + 1,
        result: {
          title: 'Project opened',
          path: file.path,
          size: file.size,
          label: `${file.name} · ${trackCount === 1 ? '1 track' : `${trackCount} tracks`}`
        }
      })
      void get().refreshPlan()
    } catch (error) {
      set({ busy: null, error: `Could not open that project. ${describe(error)}` })
    }
  },

  runExport: async () => {
    const state = get()
    if (state.exporting.active || state.busy || state.aiScanning) return
    if (!state.timeline || state.timeline.segments.length === 0 || !state.artwork) {
      set({ error: 'Add a track and a background image before exporting.' })
      return
    }

    await ensureFonts()

    const timeline = state.timeline
    const trackLabel = timeline.segments.length === 1 ? '1 track' : `${timeline.segments.length} tracks`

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

    const firstTrack = timeline.segments[0]?.track
    const base =
      state.mode === 'single' && firstTrack
        ? safeFileName(
            [firstTrack.title || stripExtension(firstTrack.name), firstTrack.artist]
              .filter(Boolean)
              .join(' - ')
          )
        : safeFileName(state.compilationName || 'Sifr Mix')
    const containers = [...new Set(options.map((option) => option.container))]
    const destination = await window.sifr.chooseExportPath(
      `${base || 'sifr-visualiser'}.${preferred.container}`,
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
      scene.setTimeline(timeline)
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
          timeline,
          palette: state.artwork.palette,
          style: state.style,
          logo: state.logo,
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
            timeline.duration,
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
              label: `${trackLabel} · ${width}×${height} · ${selected.label} · ${formatBytes(converted.size)}`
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
          timeline,
          palette: state.artwork.palette,
          style: state.style,
          logo: state.logo,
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
            label: `${trackLabel} · ${width}×${height} · ${option.label} · ${formatBytes(result.size)}`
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
            timeline,
            palette: state.artwork.palette,
            style: state.style,
            logo: state.logo,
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
              label: `${trackLabel} · ${width}×${height} · ${option.label} · ${formatBytes(result.size)} · fallback container`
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
