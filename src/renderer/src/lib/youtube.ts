import type { TimelineSegment } from '../core/audio/timeline'
import { stripExtension } from './format'

export type YouTubeDescriptionOptions = {
  includeName: boolean
  compilationName: string
}

/** YouTube accepts M:SS and H:MM:SS chapter timestamps. */
export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const mm = hours > 0 ? minutes.toString().padStart(2, '0') : `${minutes}`
  const ss = secs.toString().padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function trackLabel(segment: TimelineSegment): string {
  const track = segment.track
  const title = (track.title.trim() || stripExtension(track.name)).replace(/\s+/g, ' ')
  const artist = track.artist.trim().replace(/\s+/g, ' ')
  return [artist, title].filter(Boolean).join(' - ') || 'Untitled'
}

/**
 * Chapter-ready tracklist. Timestamps must stay at the start of each line;
 * YouTube uses that to build clickable chapters.
 */
export function buildYouTubeDescription(
  segments: TimelineSegment[],
  options: YouTubeDescriptionOptions
): string {
  const lines = segments.map(
    (segment) => `${formatTimestamp(segment.start)} ${trackLabel(segment)}`
  )
  const name = options.compilationName.replace(/\s+/g, ' ').trim()
  return options.includeName && name ? `${name}\n\n${lines.join('\n')}` : lines.join('\n')
}

/**
 * Returns why YouTube will not turn the tracklist into chapters, or null when
 * the current compilation satisfies its rules.
 */
export function youtubeChapterIssue(
  segments: TimelineSegment[],
  duration: number
): string | null {
  if (segments.length === 0) return 'Add tracks to build a tracklist.'
  if (segments[0].start > 0.01) return 'The first chapter must start at 0:00.'
  if (segments.length < 3) return 'YouTube chapters need at least 3 timestamps.'

  for (let index = 0; index < segments.length; index++) {
    const start = segments[index].start
    const end = index + 1 < segments.length ? segments[index + 1].start : duration
    if (end - start < 10) return 'YouTube needs each chapter to be 10 seconds or longer.'
  }

  return null
}
