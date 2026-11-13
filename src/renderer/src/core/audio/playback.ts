import { audioContext } from './decode'
import type { Timeline } from './timeline'

/** Drives preview playback across a compilation and reports a sample-accurate playhead. */
export class Playback {
  private readonly context: AudioContext
  private readonly gain: GainNode
  private sources: AudioBufferSourceNode[] = []
  private timeline: Timeline | null = null
  private startedAt = 0
  private offset = 0
  private playing = false

  constructor() {
    this.context = audioContext()
    this.gain = this.context.createGain()
    this.gain.connect(this.context.destination)
  }

  get duration(): number {
    return this.timeline?.duration ?? 0
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get time(): number {
    if (!this.playing) return this.offset
    return Math.min(this.duration, this.offset + (this.context.currentTime - this.startedAt))
  }

  load(timeline: Timeline | null): void {
    this.halt()
    this.timeline = timeline
    this.offset = 0
  }

  async play(): Promise<void> {
    if (!this.timeline || this.playing || this.duration <= 0) return
    if (this.context.state === 'suspended') await this.context.resume()
    if (this.offset >= this.duration - 0.03) this.offset = 0

    // `time` is offset + (currentTime - startedAt), so startedAt is the context
    // time at which the requested offset begins. Subtracting offset here would
    // count it twice and make playback jump ahead.
    const now = this.context.currentTime
    this.startedAt = now

    for (const segment of this.timeline.segments) {
      if (segment.end <= this.offset) continue
      const within = Math.max(0, this.offset - segment.start)
      if (within >= segment.end - segment.start) continue

      const source = this.context.createBufferSource()
      source.buffer = segment.track.buffer
      source.connect(this.gain)
      source.start(now + Math.max(0, segment.start - this.offset), within)
      this.sources.push(source)
    }

    this.playing = true
  }

  pause(): void {
    if (!this.playing) return
    const at = this.time
    this.halt()
    this.offset = at
  }

  seek(time: number): void {
    const target = Math.min(Math.max(0, time), this.duration)
    const wasPlaying = this.playing
    this.halt()
    this.offset = target
    if (wasPlaying) void this.play()
  }

  setVolume(value: number): void {
    this.gain.gain.value = Math.min(1, Math.max(0, value))
  }

  private halt(): void {
    for (const source of this.sources) {
      try {
        source.stop()
      } catch {
        /* already stopped */
      }
      source.disconnect()
    }
    this.sources = []
    this.playing = false
  }
}
