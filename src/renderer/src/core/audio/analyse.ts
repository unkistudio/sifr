import { FFT, hannWindow } from './fft'

export const FFT_SIZE = 2048
export const HOP_SIZE = 512
export const BAND_COUNT = 72

const MIN_HZ = 32
const MAX_HZ = 16000

export type Analysis = {
  duration: number
  sampleRate: number
  frameRate: number
  frameCount: number
  bandCount: number
  /** Smoothed log-band amplitudes, frame-major, 0..~1.35 */
  bands: Float32Array
  /** Decaying peak-hold track per band, same layout as bands */
  peaks: Float32Array
  bass: Float32Array
  pulse: Float32Array
  /** Peak envelope across the whole track, for the song timeline. */
  waveform: Float32Array
}

export const WAVEFORM_BUCKETS = 400

function percentileOf(values: Float32Array, ratio: number, max: number): number {
  if (max <= 0 || values.length === 0) return 0
  const buckets = 2048
  const histogram = new Uint32Array(buckets)
  const scale = (buckets - 1) / max
  for (let i = 0; i < values.length; i++) {
    let index = (values[i] * scale) | 0
    if (index < 0) index = 0
    else if (index >= buckets) index = buckets - 1
    histogram[index]++
  }
  const target = values.length * ratio
  let seen = 0
  for (let i = 0; i < buckets; i++) {
    seen += histogram[i]
    if (seen >= target) return ((i + 0.5) / buckets) * max
  }
  return max
}

function maxOf(values: Float32Array): number {
  let max = 0
  for (let i = 0; i < values.length; i++) {
    if (values[i] > max) max = values[i]
  }
  return max
}

/**
 * Turns a mono PCM buffer into the three signals the visualiser needs:
 * log-spaced band amplitudes, decaying peaks, and a beat-impulse envelope.
 *
 * Runs once per track; the render loop only ever interpolates this data.
 */
export async function analyseTrack(
  mono: Float32Array,
  sampleRate: number,
  onProgress?: (ratio: number) => void
): Promise<Analysis> {
  const fft = new FFT(FFT_SIZE)
  const window = hannWindow(FFT_SIZE)
  const frameRate = sampleRate / HOP_SIZE
  const frameCount = Math.max(1, Math.floor(Math.max(0, mono.length - FFT_SIZE) / HOP_SIZE) + 1)
  const duration = mono.length / sampleRate
  const bandCount = BAND_COUNT
  const half = FFT_SIZE >> 1

  const bands = new Float32Array(frameCount * bandCount)
  const peaks = new Float32Array(frameCount * bandCount)
  const bass = new Float32Array(frameCount)
  const pulse = new Float32Array(frameCount)

  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  const magnitudes = new Float32Array(half)
  const previous = new Float32Array(half)
  const flux = new Float32Array(frameCount)

  const binHz = sampleRate / FFT_SIZE
  const topHz = Math.min(MAX_HZ, sampleRate / 2 - binHz)
  const lo = new Int32Array(bandCount)
  const hi = new Int32Array(bandCount)
  for (let b = 0; b < bandCount; b++) {
    const start = MIN_HZ * Math.pow(topHz / MIN_HZ, b / bandCount)
    const stop = MIN_HZ * Math.pow(topHz / MIN_HZ, (b + 1) / bandCount)
    const from = Math.max(1, Math.min(Math.round(start / binHz), half - 2))
    lo[b] = from
    hi[b] = Math.max(from + 1, Math.min(Math.round(stop / binHz), half))
  }

  let bassBands = 1
  for (let b = 0; b < bandCount; b++) {
    if (MIN_HZ * Math.pow(topHz / MIN_HZ, (b + 0.5) / bandCount) <= 150) bassBands = b + 1
  }

  for (let frame = 0; frame < frameCount; frame++) {
    const offset = frame * HOP_SIZE
    const remaining = mono.length - offset
    const usable = remaining < FFT_SIZE ? Math.max(0, remaining) : FFT_SIZE
    for (let i = 0; i < usable; i++) re[i] = mono[offset + i] * window[i]
    for (let i = usable; i < FFT_SIZE; i++) re[i] = 0
    im.fill(0)

    fft.transform(re, im)

    let fluxSum = 0
    for (let k = 0; k < half; k++) {
      const real = re[k]
      const imag = im[k]
      const magnitude = Math.sqrt(real * real + imag * imag)
      magnitudes[k] = magnitude
      const delta = magnitude - previous[k]
      if (delta > 0) fluxSum += delta
      previous[k] = magnitude
    }
    flux[frame] = fluxSum / half

    const row = frame * bandCount
    for (let b = 0; b < bandCount; b++) {
      let power = 0
      for (let k = lo[b]; k < hi[b]; k++) power += magnitudes[k] * magnitudes[k]
      bands[row + b] = Math.sqrt(power / (hi[b] - lo[b]))
    }

    if (frame % 400 === 0) {
      onProgress?.(frame / frameCount)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  const p98 = percentileOf(bands, 0.98, maxOf(bands))
  const gain = Math.min(60, Math.max(0.4, p98 > 0 ? 0.92 / p98 : 1))

  const dt = HOP_SIZE / sampleRate
  const attack = 1 - Math.exp(-dt / 0.012)
  const release = 1 - Math.exp(-dt / 0.1)
  const peakFall = 0.022
  const heldPeak = new Float32Array(bandCount)
  const previousValue = new Float32Array(bandCount)

  for (let frame = 0; frame < frameCount; frame++) {
    const row = frame * bandCount
    let bassSum = 0
    for (let b = 0; b < bandCount; b++) {
      const target = Math.min(1.35, bands[row + b] * gain)
      const before = previousValue[b]
      const response = target > before ? attack : release
      const value = before + (target - before) * response
      previousValue[b] = value
      bands[row + b] = value
      const peak = Math.max(value, heldPeak[b] - peakFall)
      heldPeak[b] = peak
      peaks[row + b] = peak
      if (b < bassBands) bassSum += value
    }
    bass[frame] = bassSum / bassBands
  }

  const bassGain = Math.min(4, Math.max(0.5, 0.95 / Math.max(0.02, percentileOf(bass, 0.94, maxOf(bass)))))
  const bassAttack = 1 - Math.exp(-dt / 0.008)
  const bassRelease = 1 - Math.exp(-dt / 0.09)
  let bassValue = 0
  for (let frame = 0; frame < frameCount; frame++) {
    const target = Math.min(1.25, bass[frame] * bassGain)
    const response = target > bassValue ? bassAttack : bassRelease
    bassValue += (target - bassValue) * response
    bass[frame] = bassValue
  }

  // Onset detection: spectral flux against a half-second adaptive floor.
  const prefix = new Float64Array(frameCount + 1)
  for (let i = 0; i < frameCount; i++) prefix[i + 1] = prefix[i] + flux[i]
  const spread = Math.round(0.5 * frameRate)
  const onset = new Float32Array(frameCount)
  let onsetMax = 0
  for (let frame = 0; frame < frameCount; frame++) {
    const from = Math.max(0, frame - spread)
    const to = Math.min(frameCount, frame + spread + 1)
    const localMean = (prefix[to] - prefix[from]) / (to - from)
    const value = Math.max(0, flux[frame] - localMean * 1.45)
    onset[frame] = value
    if (value > onsetMax) onsetMax = value
  }
  const onsetGain = onsetMax > 0 ? 0.92 / Math.max(onsetMax * 0.25, percentileOf(onset, 0.96, onsetMax)) : 0
  const decay = Math.exp(-dt / 0.22)
  let envelope = 0
  for (let frame = 0; frame < frameCount; frame++) {
    const strike = Math.min(1, onset[frame] * onsetGain)
    envelope = Math.max(strike, envelope * decay)
    pulse[frame] = envelope
  }

  onProgress?.(1)

  const waveform = new Float32Array(WAVEFORM_BUCKETS)
  const chunk = mono.length / WAVEFORM_BUCKETS
  for (let i = 0; i < WAVEFORM_BUCKETS; i++) {
    const start = Math.floor(i * chunk)
    const end = Math.min(mono.length, Math.floor((i + 1) * chunk))
    let peak = 0
    for (let j = start; j < end; j++) {
      const value = Math.abs(mono[j])
      if (value > peak) peak = value
    }
    waveform[i] = peak
  }
  const waveformMax = maxOf(waveform) || 1
  for (let i = 0; i < WAVEFORM_BUCKETS; i++) {
    waveform[i] = Math.pow(waveform[i] / waveformMax, 0.7)
  }

  return {
    duration,
    sampleRate,
    frameRate,
    frameCount,
    bandCount,
    bands,
    peaks,
    bass,
    pulse,
    waveform
  }
}

export type RowSampler = {
  count: number
  index0: Uint16Array
  index1: Uint16Array
  blend: Float32Array
}

/** Precomputed band resampling map so the render loop only does linear maths. */
export function createRowSampler(count: number): RowSampler {
  const index0 = new Uint16Array(count)
  const index1 = new Uint16Array(count)
  const blend = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const position = count === 1 ? 0 : (i / (count - 1)) * (BAND_COUNT - 1)
    const lower = Math.floor(position)
    index0[i] = lower
    index1[i] = Math.min(lower + 1, BAND_COUNT - 1)
    blend[i] = position - lower
  }
  return { count, index0, index1, blend }
}

export function readRow(
  analysis: Analysis,
  data: Float32Array,
  sampler: RowSampler,
  time: number,
  out: Float32Array
): void {
  const { frameRate, frameCount, bandCount } = analysis
  const position = Math.min(Math.max(time * frameRate, 0), frameCount - 1)
  const frameA = Math.floor(position)
  const frameB = Math.min(frameA + 1, frameCount - 1)
  const between = position - frameA
  const rowA = frameA * bandCount
  const rowB = frameB * bandCount
  const { index0, index1, blend, count } = sampler

  for (let i = 0; i < count; i++) {
    const low = index0[i]
    const high = index1[i]
    const weight = blend[i]
    const a = data[rowA + low] + (data[rowA + high] - data[rowA + low]) * weight
    const b = data[rowB + low] + (data[rowB + high] - data[rowB + low]) * weight
    out[i] = a + (b - a) * between
  }
}

export function readScalar(analysis: Analysis, data: Float32Array, time: number): number {
  const position = Math.min(Math.max(time * analysis.frameRate, 0), analysis.frameCount - 1)
  const frameA = Math.floor(position)
  const frameB = Math.min(frameA + 1, analysis.frameCount - 1)
  const between = position - frameA
  return data[frameA] + (data[frameB] - data[frameA]) * between
}
