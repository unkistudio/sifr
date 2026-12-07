import { FFT } from '../fft'
import { FAKEPRINT_BIAS, FAKEPRINT_WEIGHTS } from './model'

/**
 * Fakeprint analysis, as described in "A Fourier Explanation of AI-Music
 * Artifacts" (ISMIR 2025). Neural vocoders upsample with transposed
 * convolutions and leave regularly spaced peaks in the 1-8 kHz spectrum.
 *
 * The model is a logistic regression over 3,585 average-spectrum bins. It is
 * deliberately tiny, so the whole detector ships in the bundle.
 */
export const FAKEPRINT_SAMPLE_RATE = 16000
export const FAKEPRINT_MAX_SECONDS = 300

const N_FFT = 8192
const HOP = 4096
const FREQ_MIN = 1000
const FREQ_MAX = 8000
const HULL_AREA = 10
const MIN_DB = -45
const MAX_DB = 5
const SILENCE_DB = 0.01

const BIN_MIN = Math.ceil((FREQ_MIN * N_FFT) / FAKEPRINT_SAMPLE_RATE)
const BIN_MAX = Math.floor((FREQ_MAX * N_FFT) / FAKEPRINT_SAMPLE_RATE)
export const FAKEPRINT_FEATURE_SIZE = BIN_MAX - BIN_MIN + 1

const WINDOW = new Float64Array(N_FFT)
for (let i = 0; i < N_FFT; i++) {
  // Periodic Hann, matching torch.hann_window(periodic=True).
  WINDOW[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT)
}

export type FakeprintResult = {
  /** P(AI-generated), or 0 when the excerpt is silent. */
  probability: number
  /** True when there was no spectral residue to classify. */
  silent: boolean
  featureCount: number
}

/** Reflect an index like numpy's pad(..., mode='reflect'). */
function reflectIndex(index: number, length: number): number {
  if (length <= 1) return 0
  const period = 2 * (length - 1)
  let value = index % period
  if (value < 0) value += period
  return value < length ? value : period - value
}

async function meanDbSpectrum(
  samples: Float32Array,
  onProgress?: (ratio: number) => void
): Promise<Float64Array> {
  const pad = N_FFT >> 1
  const padded = new Float32Array(samples.length + N_FFT)
  for (let i = 0; i < pad; i++) {
    padded[i] = samples[reflectIndex(i - pad, samples.length)]
    padded[pad + samples.length + i] = samples[
      reflectIndex(samples.length + i, samples.length)
    ]
  }
  padded.set(samples, pad)

  const frames = 1 + Math.floor((padded.length - N_FFT) / HOP)
  const sums = new Float64Array(FAKEPRINT_FEATURE_SIZE)
  const fft = new FFT(N_FFT)
  const re = new Float64Array(N_FFT)
  const im = new Float64Array(N_FFT)

  for (let frame = 0; frame < frames; frame++) {
    const offset = frame * HOP
    for (let i = 0; i < N_FFT; i++) re[i] = padded[offset + i] * WINDOW[i]
    im.fill(0)
    fft.transform(re, im)

    for (let bin = BIN_MIN; bin <= BIN_MAX; bin++) {
      const power = re[bin] * re[bin] + im[bin] * im[bin]
      sums[bin - BIN_MIN] += power > 1e-10 ? 10 * Math.log10(power) : -100
    }

    if ((frame & 31) === 0) {
      onProgress?.(frame / frames)
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }

  onProgress?.(1)
  for (let i = 0; i < FAKEPRINT_FEATURE_SIZE; i++) sums[i] /= frames
  return sums
}

/** Rolling minimum with the same window and edge handling as scipy. */
function lowerHull(spectrum: Float64Array): Float32Array {
  const hull = new Float32Array(spectrum.length)
  const half = HULL_AREA >> 1
  for (let i = 0; i < spectrum.length; i++) {
    const from = Math.max(0, i - half)
    const to = Math.min(spectrum.length, i - half + HULL_AREA)
    let minimum = spectrum[from]
    for (let j = from + 1; j < to; j++) {
      if (spectrum[j] < minimum) minimum = spectrum[j]
    }
    hull[i] = minimum > MIN_DB ? minimum : MIN_DB
  }
  return hull
}

/**
 * Computes the fakeprint of a 16 kHz mono excerpt and classifies it.
 * Pass at most FAKEPRINT_MAX_SECONDS of audio.
 */
export async function computeFakeprint(
  samples: Float32Array,
  onProgress?: (ratio: number) => void
): Promise<FakeprintResult> {
  const spectrum = await meanDbSpectrum(samples, onProgress)
  const hull = lowerHull(spectrum)
  const residue = new Float32Array(spectrum.length)
  let max = 0
  for (let i = 0; i < spectrum.length; i++) {
    let value = spectrum[i] - hull[i]
    if (value < 0) value = 0
    else if (value > MAX_DB) value = MAX_DB
    residue[i] = value
    if (value > max) max = value
  }

  if (max < SILENCE_DB) {
    return { probability: 0, silent: true, featureCount: FAKEPRINT_FEATURE_SIZE }
  }

  const scale = 1 / max
  let logit = FAKEPRINT_BIAS
  for (let i = 0; i < residue.length; i++) {
    const value = residue[i] * scale
    residue[i] = value
    logit += value * FAKEPRINT_WEIGHTS[i]
  }

  return {
    probability: 1 / (1 + Math.exp(-logit)),
    silent: false,
    featureCount: FAKEPRINT_FEATURE_SIZE
  }
}
