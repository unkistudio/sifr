import { useRef, useState, type DragEvent } from 'react'
import { useSifr } from '../store'
import { formatClock } from '../lib/format'
import { audioInputsFromDrop } from '../lib/trackInput'
import { AiChip } from './AiChip'

export function Playlist(): React.JSX.Element | null {
  const mode = useSifr((state) => state.mode)
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const compilationName = useSifr((state) => state.compilationName)
  const selectedTrackId = useSifr((state) => state.selectedTrackId)
  const activeTrackId = useSifr((state) => state.activeTrackId)
  const busy = useSifr((state) => state.busy)
  const aiScanning = useSifr((state) => state.aiScanning)
  const addTracks = useSifr((state) => state.addTracks)
  const checkTrackAi = useSifr((state) => state.checkTrackAi)
  const removeTrack = useSifr((state) => state.removeTrack)
  const moveTrack = useSifr((state) => state.moveTrack)
  const moveTrackTo = useSifr((state) => state.moveTrackTo)
  const clearTracks = useSifr((state) => state.clearTracks)
  const selectTrack = useSifr((state) => state.selectTrack)

  const [collapsed, setCollapsed] = useState(false)
  const dragId = useRef<string | null>(null)

  if (mode !== 'compilation' || tracks.length === 0) return null

  const locked = Boolean(busy)
  const duration = timeline?.duration ?? 0

  const dropTracks = async (event: DragEvent<HTMLDivElement>): Promise<void> => {
    event.preventDefault()
    event.stopPropagation()
    if (locked) return
    const items = audioInputsFromDrop(event)
    if (items.length === 0) return
    await addTracks(items)
  }

  return (
    <section className={`playlist${collapsed ? ' is-collapsed' : ''}`}>
      <div className="playlist-head">
        <div className="playlist-title">
          <span className="playlist-eyebrow">Playlist</span>
          <span className="playlist-name">{compilationName.trim() || 'Sifr Mix'}</span>
        </div>
        <div className="playlist-actions">
          <span className="section-meta">
            {tracks.length === 1 ? '1 track' : `${tracks.length} tracks`} ·{' '}
            {formatClock(duration)}
          </span>
          <button
            type="button"
            className="track-clear"
            onClick={clearTracks}
            disabled={locked}
          >
            Clear all
          </button>
          <button
            type="button"
            className="playlist-toggle"
            aria-label={collapsed ? 'Expand playlist' : 'Collapse playlist'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? '▸' : '▾'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div
          className="playlist-rows"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => void dropTracks(event)}
        >
          {tracks.map((track, index) => {
            const selected = track.id === selectedTrackId
            const active = track.id === activeTrackId
            return (
              <div
                key={track.id}
                className={`track-row${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}`}
                draggable={!locked}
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
                  if (locked) return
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
    </section>
  )
}
