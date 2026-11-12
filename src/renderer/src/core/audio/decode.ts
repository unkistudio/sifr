import { readTags, type TrackTags } from './tags'

export type Track = {
  name: string
  buffer: AudioBuffer
  mono: Float32Array
  duration: number
  sampleRate: number
  channels: number
  peak: number
  tags: TrackTags
}

let context: AudioContext | null = null

/** One shared context so decoding and playback agree on 48 kHz. */
export function audioContext(): AudioContext {
  if (!context) {
    context = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' })
  }
  return context
}

export async function loadTrack(bytes: ArrayBuffer, name: string): Promise<Track> {
  const tags = readTags(new Uint8Array(bytes))
  // decodeAudioData detaches its input, so hand it a copy and keep the original for tags.
  const buffer = await audioContext().decodeAudioData(bytes.slice(0))

  const mono = new Float32Array(buffer.length)
  const channels = buffer.numberOfChannels
  const weight = 1 / channels
  let peak = 0
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c)
    for (let i = 0; i < mono.length; i++) mono[i] += data[i] * weight
  }
  for (let i = 0; i < mono.length; i++) {
    const value = Math.abs(mono[i])
    if (value > peak) peak = value
  }

  return {
    name,
    buffer,
    mono,
    duration: buffer.duration,
    sampleRate: buffer.sampleRate,
    channels,
    peak,
    tags
  }
}
