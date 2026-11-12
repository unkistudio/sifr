import { audioContext } from './decode'

/** Drives preview playback and reports a sample-accurate playhead. */
export class Playback {
  private readonly context: AudioContext
  private readonly gain: GainNode
  private source: AudioBufferSourceNode | null = null
  private buffer: AudioBuffer | null = null
  private startedAt = 0
  private offset = 0
  private playing = false

  constructor() {
    this.context = audioContext()
    this.gain = this.context.createGain()
    this.gain.connect(this.context.destination)
  }

  get duration(): number {
    return this.buffer?.duration ?? 0
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get time(): number {
    if (!this.playing) return this.offset
    return Math.min(this.duration, this.offset + (this.context.currentTime - this.startedAt))
  }

  load(buffer: AudioBuffer | null): void {
    this.halt()
    this.buffer = buffer
    this.offset = 0
  }

  async play(): Promise<void> {
    if (!this.buffer || this.playing) return
    if (this.context.state === 'suspended') await this.context.resume()

    const source = this.context.createBufferSource()
    source.buffer = this.buffer
    source.connect(this.gain)

    const startAt = this.offset >= this.duration - 0.03 ? 0 : this.offset
    this.offset = startAt
    this.startedAt = this.context.currentTime
    source.start(0, startAt)
    this.source = source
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
    if (this.source) {
      try {
        this.source.stop()
      } catch {
        /* already stopped */
      }
      this.source.disconnect()
      this.source = null
    }
    this.playing = false
  }
}
