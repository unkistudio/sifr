/**
 * Minimal in-place iterative radix-2 FFT. Sized once, reused for every analysis
 * frame so the analysis pass allocates nothing inside its hot loop.
 */
export class FFT {
  readonly size: number
  private readonly cosTable: Float64Array
  private readonly sinTable: Float64Array
  private readonly reverse: Uint32Array

  constructor(size: number) {
    if (size < 2 || (size & (size - 1)) !== 0) {
      throw new Error('FFT size must be a power of two.')
    }
    this.size = size
    const levels = Math.round(Math.log2(size))
    this.reverse = new Uint32Array(size)
    for (let i = 0; i < size; i++) {
      let value = i
      let mirrored = 0
      for (let bit = 0; bit < levels; bit++) {
        mirrored = (mirrored << 1) | (value & 1)
        value >>>= 1
      }
      this.reverse[i] = mirrored
    }
    const half = size >> 1
    this.cosTable = new Float64Array(half)
    this.sinTable = new Float64Array(half)
    for (let i = 0; i < half; i++) {
      const angle = (-2 * Math.PI * i) / size
      this.cosTable[i] = Math.cos(angle)
      this.sinTable[i] = Math.sin(angle)
    }
  }

  transform(re: Float64Array, im: Float64Array): void {
    const n = this.size
    const { reverse, cosTable, sinTable } = this

    for (let i = 0; i < n; i++) {
      const j = reverse[i]
      if (j > i) {
        const tr = re[i]
        re[i] = re[j]
        re[j] = tr
        const ti = im[i]
        im[i] = im[j]
        im[j] = ti
      }
    }

    for (let span = 2; span <= n; span <<= 1) {
      const half = span >> 1
      const step = n / span
      for (let start = 0; start < n; start += span) {
        for (let k = 0, twiddle = 0; k < half; k++, twiddle += step) {
          const cos = cosTable[twiddle]
          const sin = sinTable[twiddle]
          const a = start + k
          const b = a + half
          const reB = re[b]
          const imB = im[b]
          const tr = reB * cos - imB * sin
          const ti = reB * sin + imB * cos
          re[b] = re[a] - tr
          im[b] = im[a] - ti
          re[a] += tr
          im[a] += ti
        }
      }
    }
  }
}

/** Hann window, evaluated once per analysis run. */
export function hannWindow(size: number): Float64Array {
  const window = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1))
  }
  return window
}
