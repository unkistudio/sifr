import { useRef, type DragEvent } from 'react'
import { useSifr, type AudioFileInput } from '../store'
import { WARN_COMPILATION_SECONDS } from '../core/audio/timeline'
import { formatClock } from '../lib/format'
import { readPickedFile } from '../lib/files'
import { Slider } from './Slider'
import { Toggle } from './Toggle'
import { MusicIcon } from './Icons'
import { AiChip } from './AiChip'

const AUDIO_PATTERN = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|aif|aiff)$/i

export function TrackList(): React.JSX.Element {
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const selectedTrackId = useSifr((state) => state.selectedTrackId)
  const activeTrackId = useSifr((state) => state.activeTrackId)
  const gap = useSifr((state) => state.gap)
  const normalise = useSifr((state) => state.normalise)
  const busy = useSifr((state) => state.busy)
  const aiScanning = useSifr((state) => state.aiScanning)
  const addTracks = useSifr((state) => state.addTracks)
  const checkTrackAi = useSifr((state) => state.checkTrackAi)
  const removeTrack = useSifr((state) => state.removeTrack)
  const moveTrack = useSifr((state) => state.moveTrack)
  const moveTrackTo = useSifr((state) => state.moveTrackTo)
  const clearTracks = useSifr((state) => state.clearTracks)
  const selectTrack = useSifr((state) => state.selectTrack)
  const setGap = useSifr((state) => state.setGap)
  const setNormalise = useSifr((state) => state.setNormalise)
  const dragId = useRef<string | null>(null)

  const pickTracks = async (): Promise<void> => {
    const picked = await window.sifr.openAudio(true)
    if (picked.length === 0) return
    const items: AudioFileInput[] = picked.map((file) => ({
      name: file.name,
      size: file.size,
      read: () => readPickedFile(file.path)
    }))
    await addTracks(items)
  }

  const dropTracks = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault()
    event.stopPropagation()
    const files = Array.from(event.dataTransfer.files).filter(
      (file) => file.type.startsWith('audio/') || AUDIO_PATTERN.test(file.name)
    )
    if (files.length === 0) return
    const items: AudioFileInput[] = files.map((file) => ({
      name: file.name,
      size: file.size,
      read: () => file.arrayBuffer()
    }))
    await addTracks(items)
  }

  const warning = Boolean(timeline && timeline.duration > WARN_COMPILATION_SECONDS)
  const locked = Boolean(busy)

  return (
    <div className={`track-list${locked ? ' is-locked' : ''}`}>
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

      {tracks.length > 0 && (
        <div className="track-rows">
          {tracks.map((track, index) => {
            const selected = track.id === selectedTrackId
            const active = track.id === activeTrackId
            return (
              <div
                key={track.id}
                className={`track-row${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}`}
                draggable
                onDragStart={(event) => {
                  dragId.current = track.id
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', track.id)
                }}
                onDragEnd={() => {
                  dragId.current = null
                }}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  if (dragId.current) {
                    moveTrackTo(dragId.current, index)
                    dragId.current = null
                    return
                  }
                  void dropTracks(event)
                }}
                onClick={() => selectTrack(track.id)}
              >
                <span className="track-index">{active ? '▶' : index + 1}</span>
                <div className="track-info">
                  <div className="track-title">{track.title || track.name}</div>
                  <div className="track-artist">{track.artist || '—'}</div>
                </div>
                <AiChip ai={track.ai} />
                <span className="track-duration">{formatClock(track.duration)}</span>
                <div className="track-actions">
                  {!track.ai && (
                    <button
                      type="button"
                      className="track-action track-action--ai"
                      aria-label={`Check ${track.title || track.name} for AI`}
                      disabled={locked || Boolean(aiScanning)}
                      onClick={(event) => {
                        event.stopPropagation()
                        selectTrack(track.id)
                        void checkTrackAi(track.id)
                      }}
                    >
                      {aiScanning === track.id ? '…' : 'AI'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="track-action"
                    aria-label="Move up"
                    disabled={locked || index === 0}
                    onClick={(event) => {
                      event.stopPropagation()
                      moveTrack(track.id, -1)
                    }}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="track-action"
                    aria-label="Move down"
                    disabled={locked || index === tracks.length - 1}
                    onClick={(event) => {
                      event.stopPropagation()
                      moveTrack(track.id, 1)
                    }}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="track-action is-remove"
                    aria-label={`Remove ${track.title || track.name}`}
                    disabled={locked}
                    onClick={(event) => {
                      event.stopPropagation()
                      removeTrack(track.id)
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {tracks.length > 0 && (
        <button type="button" className="track-clear" onClick={clearTracks}>
          Clear all tracks
        </button>
      )}

      <Slider
        label="Gap"
        value={gap}
        min={0}
        max={3}
        step={0.1}
        format={(value) => `${value.toFixed(1)} s`}
        hint="Silence between tracks. Set to 0 for a hard cut."
        onChange={setGap}
      />
      <div className="toggle-list">
        <Toggle
          label="Normalise loudness"
          checked={normalise}
          hint="Even out volume differences between tracks."
          onChange={setNormalise}
        />
      </div>

      {warning && (
        <p className="compilation-warning">
          Long mix: over 45 minutes. Loading, previewing and exporting will use a lot of
          memory and take a long time.
        </p>
      )}
    </div>
  )
}
