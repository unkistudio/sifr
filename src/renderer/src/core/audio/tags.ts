export type TrackTags = { title: string; artist: string }

function synchsafe(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] & 0x7f) << 21) |
    ((bytes[offset + 1] & 0x7f) << 14) |
    ((bytes[offset + 2] & 0x7f) << 7) |
    (bytes[offset + 3] & 0x7f)
  )
}

function be32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]
  ) >>> 0
}

function decodeFrame(bytes: Uint8Array, offset: number, length: number): string {
  if (length <= 1) return ''
  const encoding = bytes[offset]
  const start = offset + 1
  const slice = bytes.subarray(start, offset + length)
  try {
    if (encoding === 1) return new TextDecoder('utf-16').decode(slice)
    if (encoding === 2) return new TextDecoder('utf-16be').decode(slice)
    if (encoding === 3) return new TextDecoder('utf-8').decode(slice)
    return new TextDecoder('windows-1252').decode(slice)
  } catch {
    return ''
  }
}

function latin1(bytes: Uint8Array, offset: number, length: number): string {
  try {
    return new TextDecoder('windows-1252').decode(bytes.subarray(offset, offset + length))
  } catch {
    return ''
  }
}

function tidy(value: string): string {
  return value
    .replace(/\u0000+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

/** Reads ID3v2.3/2.4 and ID3v1 title and artist tags. Anything else yields blanks. */
export function readTags(bytes: Uint8Array): TrackTags {
  const tags: TrackTags = { title: '', artist: '' }

  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const version = bytes[3]
    const end = Math.min(bytes.length, 10 + synchsafe(bytes, 6))
    let offset = 10
    if (bytes[5] & 0x40) {
      const extended = version >= 4 ? synchsafe(bytes, offset) : be32(bytes, offset) + 4
      offset += Math.max(extended, 0)
    }
    while (offset + 10 <= end) {
      const id = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      )
      if (!/^[A-Z0-9]{4}$/.test(id)) break
      const size = version >= 4 ? synchsafe(bytes, offset + 4) : be32(bytes, offset + 4)
      if (size <= 0 || offset + 10 + size > end) break
      if (id === 'TIT2') tags.title ||= decodeFrame(bytes, offset + 10, size)
      else if (id === 'TPE1') tags.artist ||= decodeFrame(bytes, offset + 10, size)
      offset += 10 + size
      if (tags.title && tags.artist) break
    }
  }

  if ((!tags.title || !tags.artist) && bytes.length >= 128) {
    const base = bytes.length - 128
    if (bytes[base] === 0x54 && bytes[base + 1] === 0x41 && bytes[base + 2] === 0x47) {
      tags.title ||= latin1(bytes, base + 3, 30)
      tags.artist ||= latin1(bytes, base + 33, 30)
    }
  }

  return { title: tidy(tags.title), artist: tidy(tags.artist) }
}
