/**
 * Cheap provenance hints. These are never treated as proof: a tag can be
 * stripped or forged and a filename can lie. They only add context to the
 * spectral result.
 */
const MARKERS: Array<[RegExp, string]> = [
  [/\bsuno\b/i, 'Suno'],
  [/\budio\b/i, 'Udio'],
  [/\bmusicgen\b/i, 'MusicGen'],
  [/\briffusion\b/i, 'Riffusion'],
  [/\bstable audio\b/i, 'Stable Audio'],
  [/\bace[-\s]?step\b/i, 'ACE-Step'],
  [/\bboomy\b/i, 'Boomy'],
  [/\bsoundraw\b/i, 'Soundraw'],
  [/\bloudly\b/i, 'Loudly'],
  [/\bmubert\b/i, 'Mubert'],
  [/\bbeatoven\b/i, 'Beatoven'],
  [/\bsoundful\b/i, 'Soundful'],
  [/\baiva\b/i, 'AIVA'],
  [/\bai[-\s]?generated\b/i, 'AI-generated'],
  [/\bai[-\s]?music\b/i, 'AI music']
]

const HEAD_BYTES = 512 * 1024
const TAIL_BYTES = 128 * 1024

/** Scans the metadata-heavy head and tail of a file, plus the file name. */
export function readAiHints(source: Uint8Array, name: string): string[] {
  const decoder = new TextDecoder('windows-1252')
  const head = source.subarray(0, Math.min(source.length, HEAD_BYTES))
  const tailStart = Math.max(head.length, source.length - TAIL_BYTES)
  const tail = source.subarray(tailStart)
  const text = `${decoder.decode(head)}\n${decoder.decode(tail)}\n${name}`

  const hints: string[] = []
  for (const [pattern, label] of MARKERS) {
    if (pattern.test(text) && !hints.includes(label)) hints.push(label)
  }
  return hints
}
