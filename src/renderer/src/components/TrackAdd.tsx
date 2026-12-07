import type { DragEvent } from 'react'
import { useSifr } from '../store'
import { formatClock } from '../lib/format'
import {
  audioInputsFromDrop,
  audioInputsFromFiles,
  audioInputsFromPicked
} from '../lib/trackInput'
import { DropZone } from './DropZone'
import { MusicIcon } from './Icons'

export function TrackAdd(): React.JSX.Element {
  const mode = useSifr((state) => state.mode)
  const singleTrack = useSifr((state) => state.singleTrack)
  const busy = useSifr((state) => state.busy)
  const addTracks = useSifr((state) => state.addTracks)
  const loadSingleTrack = useSifr((state) => state.loadSingleTrack)

  const locked = Boolean(busy)

  const pickSingle = async (): Promise<void> => {
    if (locked) return
    const picked = await window.sifr.openAudio(false)
    if (picked.length === 0) return
    await loadSingleTrack(audioInputsFromPicked(picked.slice(0, 1)))
  }

  const dropSingle = async (file: File): Promise<void> => {
    if (locked) return
    await loadSingleTrack(audioInputsFromFiles([file]))
  }

  const pickTracks = async (): Promise<void> => {
    if (locked) return
    const picked = await window.sifr.openAudio(true)
    if (picked.length === 0) return
    await addTracks(audioInputsFromPicked(picked))
  }

  const dropTracks = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault()
    event.stopPropagation()
    if (locked) return
    const items = audioInputsFromDrop(event)
    if (items.length === 0) return
    await addTracks(items)
  }

  if (mode === 'single') {
    return (
      <DropZone
        kind="audio"
        title={singleTrack ? singleTrack.name : 'Drop an audio file'}
        meta={
          singleTrack
            ? `${formatClock(singleTrack.duration)} · ${(singleTrack.sampleRate / 1000).toFixed(1)} kHz · ${singleTrack.channels === 1 ? 'mono' : 'stereo'}`
            : 'MP3, WAV, FLAC, M4A, OGG'
        }
        filled={Boolean(singleTrack)}
        glyph={<MusicIcon />}
        onPick={() => void pickSingle()}
        onFile={(file) => void dropSingle(file)}
      />
    )
  }

  return (
    <div
      className={`track-add${locked ? ' is-disabled' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => {
        if (!locked) void pickTracks()
      }}
      onKeyDown={(event) => {
        if (locked) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          void pickTracks()
        }
      }}
      onDragOver={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onDrop={(event) => void dropTracks(event)}
    >
      <MusicIcon />
      <span>Add tracks — drop files or click</span>
    </div>
  )
}
