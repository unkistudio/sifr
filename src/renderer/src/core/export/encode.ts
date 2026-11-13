import {
  AudioBufferSource,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
  type StreamTargetChunk
} from 'mediabunny'
import type { Track } from '../audio/decode'
import type { Palette } from '../artwork/palette'
import type { Logo } from '../artwork/logo'
import type { FfmpegInfo } from '../../../../shared/api'
import type { VisualScene, StyleState } from '../render/scene'

export type ExportSettings = {
  width: number
  height: number
  fps: number
  bitrate: number
}

export type ExportProgress = {
  frame: number
  total: number
  ratio: number
  etaSeconds: number
  framesPerSecond: number
}

/**
 * A fully validated encoder pair. Every field here has been accepted by
 * WebCodecs for the exact resolution and bitrate we will encode at.
 */
export type EncodePlan = {
  container: 'mp4' | 'webm'
  videoCodec: 'avc' | 'vp9'
  videoCodecString: string
  videoBitrate: number
  audioCodec: 'aac' | 'opus'
  audioBitrate: number
  label: string
}

export type ExportRequest = {
  scene: VisualScene
  track: Track
  palette: Palette
  style: StyleState
  logo: Logo | null
  title: string
  artist: string
  settings: ExportSettings
  plan: EncodePlan
  destination: string
  onProgress: (progress: ExportProgress) => void
  shouldCancel: () => boolean
}

export type ExportResult = {
  path: string
  size: number
  plan: EncodePlan
}

export type ExportOption = {
  container: 'mp4' | 'webm'
  viaFfmpeg: boolean
  renderPlan: EncodePlan
  label: string
}

/**
 * Turns the native WebCodecs plans into the export choices the UI can offer.
 * On Linux, a system FFmpeg can provide the H.264/AAC MP4 that Chromium cannot.
 */
export function buildExportOptions(plans: EncodePlan[], ffmpeg: FfmpegInfo): ExportOption[] {
  const nativeMp4 = plans.find((plan) => plan.container === 'mp4')
  const webm = plans.find((plan) => plan.container === 'webm')
  const options: ExportOption[] = []

  if (nativeMp4) {
    options.push({
      container: 'mp4',
      viaFfmpeg: false,
      renderPlan: nativeMp4,
      label: nativeMp4.label
    })
  } else if (ffmpeg.available && webm) {
    options.push({
      container: 'mp4',
      viaFfmpeg: true,
      renderPlan: webm,
      label: 'MP4 · H.264 + AAC (FFmpeg)'
    })
  }

  if (webm) {
    options.push({
      container: 'webm',
      viaFfmpeg: false,
      renderPlan: webm,
      label: webm.label
    })
  }

  return options
}

export class ExportCancelled extends Error {
  constructor() {
    super('Export cancelled.')
    this.name = 'ExportCancelled'
  }
}

/** Raised before any frame is encoded, so the caller can retry cheaply. */
export class EncodeSetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EncodeSetupError'
  }
}

const H264_LOW_FPS_LEVELS = [
  { codec: 'avc1.640029', name: 'H.264 High 4.1' },
  { codec: 'avc1.4D4029', name: 'H.264 Main 4.1' },
  { codec: 'avc1.42E029', name: 'H.264 Baseline 4.1' },
  { codec: 'avc1.640028', name: 'H.264 High 4.0' },
  { codec: 'avc1.42E028', name: 'H.264 Baseline 4.0' }
]

/** 1080p60 requires level 4.2; at 30 fps a level 4.0/4.1 encoder is still valid. */
function h264Candidates(fps: number): { codec: string; name: string }[] {
  const base = [
    { codec: 'avc1.64002A', name: 'H.264 High' },
    { codec: 'avc1.4D402A', name: 'H.264 Main' },
    { codec: 'avc1.42E02A', name: 'H.264 Baseline' }
  ]
  return fps > 30 ? base : [...base, ...H264_LOW_FPS_LEVELS]
}

const VP9_CANDIDATE = { codec: 'vp09.00.10.08', name: 'VP9' }
const AAC_BITRATES = [320_000, 256_000, 192_000, 160_000]
const OPUS_BITRATES = [192_000, 128_000]
const BITRATE_SCALES = [1, 0.7]

const planCache = new Map<string, EncodePlan[]>()

function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

async function videoSupported(
  codec: string,
  settings: ExportSettings,
  bitrate: number
): Promise<boolean> {
  try {
    const result = await VideoEncoder.isConfigSupported({
      codec,
      width: settings.width,
      height: settings.height,
      framerate: settings.fps,
      bitrate,
      latencyMode: 'quality'
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

async function audioSupported(codec: string, bitrate: number): Promise<boolean> {
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec,
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}
async function pickVideo(
  candidates: { codec: string; name: string }[],
  settings: ExportSettings
): Promise<{ codec: string; name: string; bitrate: number } | null> {
  for (const scale of BITRATE_SCALES) {
    const bitrate = Math.round(settings.bitrate * scale)
    for (const candidate of candidates) {
      if (await videoSupported(candidate.codec, settings, bitrate)) {
        return { ...candidate, bitrate }
      }
    }
  }
  return null
}

async function pickAudio(codec: string, bitrates: number[]): Promise<number | null> {
  for (const bitrate of bitrates) {
    if (await audioSupported(codec, bitrate)) return bitrate
  }
  return null
}

/**
 * Probes the exact configurations we will encode with, in order of preference.
 * Returns at least one plan, or throws when nothing at all can encode.
 */
export async function negotiatePlans(settings: ExportSettings): Promise<EncodePlan[]> {
  const key = `${settings.width}x${settings.height}@${settings.fps}:${settings.bitrate}`
  const cached = planCache.get(key)
  if (cached) return cached

  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new Error('This build of Chromium has no WebCodecs encoder.')
  }

  const plans: EncodePlan[] = []
  const h264 = await pickVideo(h264Candidates(settings.fps), settings)
  // WebCodecs needs the full codec string for AAC; 'aac' is mediabunny's short name.
  const aac = await pickAudio('mp4a.40.2', AAC_BITRATES)

  if (h264 && aac) {
    plans.push({
      container: 'mp4',
      videoCodec: 'avc',
      videoCodecString: h264.codec,
      videoBitrate: h264.bitrate,
      audioCodec: 'aac',
      audioBitrate: aac,
      label: `${h264.name} · AAC ${Math.round(aac / 1000)} kbps`
    })
  }

  const vp9 = await pickVideo([VP9_CANDIDATE], settings)
  const opus = await pickAudio('opus', OPUS_BITRATES)

  if (vp9 && opus) {
    plans.push({
      container: 'webm',
      videoCodec: 'vp9',
      videoCodecString: vp9.codec,
      videoBitrate: vp9.bitrate,
      audioCodec: 'opus',
      audioBitrate: opus,
      label: `VP9 · Opus ${Math.round(opus / 1000)} kbps`
    })
  }

  if (plans.length === 0) {
    throw new Error(
      'No H.264 or VP9 video encoder could be paired with a working audio encoder on this machine.'
    )
  }

  planCache.set(key, plans)
  return plans
}

function trimAudio(buffer: AudioBuffer, duration: number): AudioBuffer {
  const wanted = Math.round(duration * buffer.sampleRate)
  if (wanted >= buffer.length) return buffer
  const frames = Math.max(1, wanted)
  const trimmed = new AudioBuffer({
    length: frames,
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels
  })
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    trimmed.copyToChannel(buffer.getChannelData(channel).subarray(0, frames), channel)
  }
  return trimmed
}

export async function exportVideo(request: ExportRequest): Promise<ExportResult> {
  const { settings, plan } = request
  const { id } = await window.sifr.beginExport(request.destination)

  try {
    const writable = new WritableStream<StreamTargetChunk>({
      async write(chunk) {
        if (chunk.type !== 'write') return
        await window.sifr.writeExport(id, chunk.position, chunk.data)
      }
    })

    const target = new StreamTarget(writable, { chunked: true, chunkSize: 4 * 1024 * 1024 })
    const format =
      plan.container === 'mp4'
        ? new Mp4OutputFormat({ fastStart: false })
        : new WebMOutputFormat()

    const output = new Output({ format, target })

    const videoSource = new CanvasSource(request.scene.canvas, {
      codec: plan.videoCodec,
      fullCodecString: plan.videoCodecString,
      bitrate: plan.videoBitrate,
      keyFrameInterval: 2,
      latencyMode: 'quality'
    })
    output.addVideoTrack(videoSource, { frameRate: settings.fps })

    const audioSource = new AudioBufferSource({
      codec: plan.audioCodec,
      bitrate: plan.audioBitrate
    })
    output.addAudioTrack(audioSource)

    const totalFrames = Math.max(1, Math.round(request.track.duration * settings.fps))
    const videoDuration = totalFrames / settings.fps

    try {
      await output.start()
      await audioSource.add(trimAudio(request.track.buffer, videoDuration))
    } catch (error) {
      await output.cancel().catch(() => undefined)
      throw new EncodeSetupError(describe(error))
    }

    const startedAt = performance.now()

    for (let frame = 0; frame < totalFrames; frame++) {
      if (request.shouldCancel()) {
        await output.cancel()
        throw new ExportCancelled()
      }

      const time = frame / settings.fps
      request.scene.render({
        time,
        duration: request.track.duration,
        title: request.title,
        artist: request.artist,
        palette: request.palette,
        style: request.style,
        logo: request.logo
      })

      await videoSource.add(time, 1 / settings.fps)

      if (frame % 8 === 0 || frame === totalFrames - 1) {
        const elapsed = (performance.now() - startedAt) / 1000
        const rate = (frame + 1) / Math.max(elapsed, 0.001)
        request.onProgress({
          frame: frame + 1,
          total: totalFrames,
          ratio: (frame + 1) / totalFrames,
          etaSeconds: (totalFrames - frame - 1) / Math.max(rate, 0.05),
          framesPerSecond: rate
        })
      }

      // Let the window paint so progress stays live during long exports.
      if ((frame & 7) === 0) await new Promise((resolve) => setTimeout(resolve, 0))
    }

    await output.finalize()
    const result = await window.sifr.finishExport(id)
    return { path: result.path, size: result.size, plan }
  } catch (error) {
    await window.sifr.abortExport(id).catch(() => undefined)
    throw error
  }
}
