import {
  computeFakeprint,
  FAKEPRINT_MAX_SECONDS,
  FAKEPRINT_SAMPLE_RATE
} from './fakeprint'
import { readAiHints } from './hints'
import { FAKEPRINT_MODEL_VERSION } from './model'

export type AiVerdict = 'ai' | 'possible' | 'human' | 'short'

export type AiDetection = {
  /** P(AI-generated), or null when the track is too short to judge. */
  probability: number | null
  verdict: AiVerdict
  /** Provenance strings found in tags or the file name. */
  hints: string[]
  model: string
  checkedAt: number
}

/** A high score is shown as "likely AI"; the model itself thresholds at 0.5. */
export const AI_THRESHOLD = 0.85
export const AI_POSSIBLE_THRESHOLD = 0.4
export const AI_MIN_SECONDS = 10

export function verdictFor(probability: number): AiVerdict {
  if (probability >= AI_THRESHOLD) return 'ai'
  if (probability >= AI_POSSIBLE_THRESHOLD) return 'possible'
  return 'human'
}

export function describeVerdict(ai: AiDetection): string {
  if (ai.verdict === 'short') return 'Too short to judge'
  if (ai.verdict === 'ai') return `Likely AI-generated (${Math.round((ai.probability ?? 0) * 100)}%)`
  if (ai.verdict === 'possible') {
    return `Possible AI — inconclusive (${Math.round((ai.probability ?? 0) * 100)}%)`
  }
  return `No AI signal (${Math.round((ai.probability ?? 0) * 100)}%)`
}

async function resampleMono(buffer: AudioBuffer, gain: number): Promise<Float32Array> {
  const seconds = Math.min(buffer.duration, FAKEPRINT_MAX_SECONDS)
  const frames = Math.max(1, Math.ceil(seconds * FAKEPRINT_SAMPLE_RATE))
  const context = new OfflineAudioContext(1, frames, FAKEPRINT_SAMPLE_RATE)
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.start(0)
  const rendered = await context.startRendering()
  const samples = rendered.getChannelData(0).slice()

  // Undo loudness normalisation so the check does not depend on the toggle.
  if (Math.abs(gain - 1) > 1e-4 && gain > 0) {
    const inverse = 1 / gain
    for (let i = 0; i < samples.length; i++) samples[i] *= inverse
  }
  return samples
}

/**
 * Resamples the first five minutes to 16 kHz mono, computes the fakeprint and
 * returns a verdict. Everything happens on the machine; nothing is uploaded.
 */
export async function detectAiTrack(
  buffer: AudioBuffer,
  source: Uint8Array,
  name: string,
  gain: number,
  onProgress?: (ratio: number) => void
): Promise<AiDetection> {
  const hints = readAiHints(source, name)
  const base = {
    hints,
    model: FAKEPRINT_MODEL_VERSION,
    checkedAt: Date.now()
  }

  if (buffer.duration < AI_MIN_SECONDS) {
    return { ...base, probability: null, verdict: 'short' }
  }

  onProgress?.(0.02)
  const samples = await resampleMono(buffer, gain)
  const result = await computeFakeprint(samples, (ratio) => {
    onProgress?.(0.05 + ratio * 0.95)
  })
  const probability = result.silent ? 0 : result.probability

  return {
    ...base,
    probability,
    verdict: verdictFor(probability)
  }
}
