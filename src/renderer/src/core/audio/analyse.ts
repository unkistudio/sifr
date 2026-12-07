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
  /** Smoothed log-band amplitudes, frame-major, 0..1 */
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

const DB_BUCKETS = 1024
const DB_RANGE_DB = 96
const DB_EPSILON = 1e-9

/**
 * Per-band level statistics. A single global gain makes compressed masters
 * look uniformly loud, so each band gets its own floor, median and ceiling.
 */
function bandStats(
  bands: Float32Array,
  frameCount: number,
  bandCount: number,
  maxValue: number
): { floorDb: Float32Array; medianDb: Float32Array; topDb: Float32Array } {
  const floorDb = new Float32Array(bandCount)
  const medianDb = new Float32Array(bandCount)
  const topDb = new Float32Array(bandCount)
  if (maxValue <= 0 || frameCount <= 0) return { floorDb, medianDb, topDb }

  const dbMax = 20 * Math.log10(maxValue)
  const dbMin = dbMax - DB_RANGE_DB
  const span = dbMax - dbMin
  const scale = (DB_BUCKETS - 1) / span
  const histograms = new Uint32Array(bandCount * DB_BUCKETS)

  for (let frame = 0; frame < frameCount; frame++) {
    const row = frame * bandCount
    for (let b = 0; b < bandCount; b++) {
      const db = 20 * Math.log10(bands[row + b] + DB_EPSILON)
      let index = Math.round((db - dbMin) * scale)
      if (index < 0) index = 0
      else if (index >= DB_BUCKETS) index = DB_BUCKETS - 1
      histograms[b * DB_BUCKETS + index]++
    }
  }

  const floorTarget = frameCount * 0.2
  const medianTarget = frameCount * 0.5
  const topTarget = frameCount * 0.98
  for (let b = 0; b < bandCount; b++) {
    const base = b * DB_BUCKETS
    let seen = 0
    let floorIndex = 0
    let medianIndex = 0
    let topIndex = DB_BUCKETS - 1
    let foundFloor = false
    let foundMedian = false
    let foundTop = false
    for (let i = 0; i < DB_BUCKETS; i++) {
      seen += histograms[base + i]
      if (!foundFloor && seen >= floorTarget) {
        floorIndex = i
        foundFloor = true
      }
      if (!foundMedian && seen >= medianTarget) {
        medianIndex = i
        foundMedian = true
      }
      if (seen >= topTarget) {
        topIndex = i
        foundTop = true
        break
      }
    }
    if (!foundFloor) floorIndex = 0
    if (!foundMedian) medianIndex = floorIndex
    if (!foundTop) topIndex = DB_BUCKETS - 1
    floorDb[b] = dbMin + (floorIndex / (DB_BUCKETS - 1)) * span
    medianDb[b] = dbMin + (medianIndex / (DB_BUCKETS - 1)) * span
    topDb[b] = dbMin + (topIndex / (DB_BUCKETS - 1)) * span
  }

  return { floorDb, medianDb, topDb }
}

/** 1-2-1 blend so neighbouring bands share a similar response curve. */
function smoothBandStats(values: Float32Array): void {
  const count = values.length
  if (count < 3) return
  let previous = values[0]
  for (let i = 1; i < count - 1; i++) {
    const current = values[i]
    const next = values[i + 1]
    values[i] = (previous + current * 2 + next) * 0.25
    previous = current
  }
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

  // Map each band around its own median: floor -> 0, median -> 0.3,
  // ceiling -> 1. A single global gain makes compressed masters look
  // uniformly loud; per-band ranges restore the shape while sustained
  // content still has a visible baseline.
  const { floorDb, medianDb, topDb } = bandStats(
    bands,
    frameCount,
    bandCount,
    maxOf(bands)
  )
  smoothBandStats(floorDb)
  smoothBandStats(medianDb)
  smoothBandStats(topDb)

  let globalTopDb = -Infinity
  for (let b = 0; b < bandCount; b++) {
    if (topDb[b] > globalTopDb) globalTopDb = topDb[b]
  }
  const gateDb = globalTopDb - 50
  const lowRangeDb = new Float32Array(bandCount)
  const highRangeDb = new Float32Array(bandCount)
  for (let b = 0; b < bandCount; b++) {
    lowRangeDb[b] = Math.max(12, medianDb[b] - floorDb[b])
    highRangeDb[b] = Math.max(12, topDb[b] - medianDb[b])
  }

  const dt = HOP_SIZE / sampleRate
  const attack = 1 - Math.exp(-dt / 0.012)
  const release = 1 - Math.exp(-dt / 0.08)
  const peakFall = 0.03
  const heldPeak = new Float32Array(bandCount)
  const previousValue = new Float32Array(bandCount)

  for (let frame = 0; frame < frameCount; frame++) {
    const row = frame * bandCount
    let bassSum = 0
    for (let b = 0; b < bandCount; b++) {
      const db = 20 * Math.log10(bands[row + b] + DB_EPSILON)
      const median = medianDb[b]
      let target: number
      if (db <= median) {
        const below = Math.min(1, Math.max(0, (median - db) / lowRangeDb[b]))
        target = 0.3 * (1 - below)
      } else {
        const above = Math.min(1, Math.max(0, (db - median) / highRangeDb[b]))
        target = 0.3 + 0.7 * above
      }
      const presence = Math.min(1, Math.max(0, (db - gateDb) / 18))
      target = Math.min(1, Math.max(0, target * presence))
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

  const bassGain = Math.min(
    2.5,
    Math.max(0.6, 0.9 / Math.max(0.08, percentileOf(bass, 0.95, maxOf(bass))))
  )
  const bassAttack = 1 - Math.exp(-dt / 0.008)
  const bassRelease = 1 - Math.exp(-dt / 0.1)
  let bassValue = 0
  for (let frame = 0; frame < frameCount; frame++) {
    const target = Math.min(1.2, bass[frame] * bassGain)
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
