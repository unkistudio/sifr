import type { Analysis } from './analyse'
import type { AiDetection } from './ai/detect'

export type CompilationTrack = {
  id: string
  name: string
  buffer: AudioBuffer
  analysis: Analysis
  title: string
  artist: string
  duration: number
  sampleRate: number
  channels: number
  /** Gain that would normalise this track to the target. */
  naturalGain: number
  /** Gain currently applied to the decoded buffer. */
  appliedGain: number
  /** Original encoded bytes, so the track can be written into a project file. */
  source: Uint8Array
  /** Manual AI check result, or null until the user asks for one. */
  ai: AiDetection | null
}

export type TimelineSegment = {
  track: CompilationTrack
  start: number
  end: number
}

export type Timeline = {
  duration: number
  segments: TimelineSegment[]
  /** Time-proportional waveform for the whole compilation. */
  waveform: Float32Array
  /** Start times of tracks after the first, for the overlay timeline. */
  markers: number[]
}

export const MAX_COMPILATION_SECONDS = 90 * 60
export const WARN_COMPILATION_SECONDS = 60 * 60

/** Returns the segment containing a global time, or null while in a gap. */
export function findSegment(timeline: Timeline | null, time: number): TimelineSegment | null {
  if (!timeline) return null
  for (const segment of timeline.segments) {
    if (time >= segment.start && time < segment.end) return segment
  }
  return null
}

function resampleWaveform(
  source: Float32Array,
  target: Float32Array,
  offset: number,
  length: number
): void {
  if (length <= 0 || source.length === 0) return
  for (let i = 0; i < length; i++) {
    const from = Math.floor((i / length) * source.length)
    const to = Math.max(from + 1, Math.floor(((i + 1) / length) * source.length))
    let peak = 0
    for (let j = from; j < to && j < source.length; j++) {
      if (source[j] > peak) peak = source[j]
    }
    target[offset + i] = peak
  }
}

/** Builds the ordered timeline, gap-aware waveform and track markers. */
export function buildTimeline(tracks: CompilationTrack[], gap: number): Timeline {
  const segments: TimelineSegment[] = []
  let cursor = 0
  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index]
    const start = cursor
    const end = start + track.duration
    segments.push({ track, start, end })
    cursor = end
    if (index < tracks.length - 1) cursor += gap
  }

  const duration = segments.length > 0 ? segments[segments.length - 1].end : 0
  const buckets =
    segments.length > 0 ? Math.max(1, Math.min(2400, Math.round(duration * 2))) : 0
  const waveform = new Float32Array(buckets)

  if (duration > 0) {
    let bucket = 0
    for (let index = 0; index < segments.length; index++) {
      const segment = segments[index]
      const next = segments[index + 1]
      const segmentBuckets =
        index === segments.length - 1
          ? buckets - bucket
          : Math.max(1, Math.round(((segment.end - segment.start) / duration) * buckets))
      const count = Math.max(0, Math.min(segmentBuckets, buckets - bucket))
      resampleWaveform(segment.track.analysis.waveform, waveform, bucket, count)
      bucket += count
      if (next) {
        const gapBuckets = Math.max(0, Math.round(((next.start - segment.end) / duration) * buckets))
        bucket = Math.min(buckets, bucket + gapBuckets)
      }
    }
  }

  return {
    duration,
    segments,
    waveform,
    markers: segments.slice(1).map((segment) => segment.start)
  }
}
