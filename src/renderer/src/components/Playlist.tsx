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
  const [expanded, setExpanded] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [dropBoundary, setDropBoundary] = useState<number | null>(null)
  const dragId = useRef<string | null>(null)
  const dropBoundaryRef = useRef<number | null>(null)

  if (mode !== 'compilation' || tracks.length === 0) return null

  const locked = Boolean(busy)
  const duration = timeline?.duration ?? 0

  const applyDropBoundary = (boundary: number | null): void => {
    if (dropBoundaryRef.current === boundary) return
    dropBoundaryRef.current = boundary
    setDropBoundary(boundary)
  }

  const clearDrag = (): void => {
    dragId.current = null
    setDraggingId(null)
    applyDropBoundary(null)
  }

  const updateDropBoundary = (boundary: number): void => {
    const id = dragId.current
    const from = id ? tracks.findIndex((track) => track.id === id) : -1
    // Dropping next to the dragged row is a no-op, so do not promise a move.
    if (from >= 0 && (boundary === from || boundary === from + 1)) {
      applyDropBoundary(null)
      return
    }
    applyDropBoundary(boundary)
  }

  const boundaryAtRow = (index: number, event: DragEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect()
    return event.clientY < rect.top + rect.height / 2 ? index : index + 1
  }

  const boundaryAtContainer = (event: DragEvent<HTMLDivElement>): number => {
    const rows = event.currentTarget.querySelectorAll<HTMLElement>('[data-track-index]')
    for (let index = 0; index < rows.length; index++) {
      const rect = rows[index].getBoundingClientRect()
      if (event.clientY < rect.top + rect.height / 2) return index
    }
    return rows.length
  }

  const commitInternalDrop = (): boolean => {
    const id = dragId.current
    if (!id) return false
    const from = tracks.findIndex((track) => track.id === id)
    const boundary = dropBoundaryRef.current
    clearDrag()
    if (from < 0 || boundary === null) return true
    moveTrackTo(id, boundary > from ? boundary - 1 : boundary)
    return true
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    if (locked) return
    if (commitInternalDrop()) return
    const items = audioInputsFromDrop(event)
    if (items.length === 0) return
    void addTracks(items)
  }

  return (
    <section
      className={`playlist${collapsed ? ' is-collapsed' : ''}${expanded ? ' is-expanded' : ''}`}
    >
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
            aria-label={expanded && !collapsed ? 'Restore playlist height' : 'Expand playlist'}
            aria-pressed={expanded && !collapsed}
            title={expanded && !collapsed ? 'Restore playlist height' : 'Expand playlist'}
            onClick={() => {
              if (collapsed) {
                setCollapsed(false)
                setExpanded(true)
                return
              }
              setExpanded((value) => !value)
            }}
          >
            {expanded && !collapsed ? '⤡' : '⤢'}
          </button>
          <button
            type="button"
            className="playlist-toggle"
            aria-label={collapsed ? 'Expand playlist' : 'Collapse playlist'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand playlist' : 'Collapse playlist'}
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? '▸' : '▾'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div
          className="playlist-rows"
          onDragOver={(event) => {
            event.preventDefault()
            if (locked || !dragId.current) return
            event.dataTransfer.dropEffect = 'move'
            updateDropBoundary(boundaryAtContainer(event))
          }}
          onDrop={handleDrop}
        >
          {tracks.map((track, index) => {
            const selected = track.id === selectedTrackId
            const active = track.id === activeTrackId
            const dragging = track.id === draggingId
            const dropBefore = draggingId !== null && dropBoundary === index
            const dropAfter =
              draggingId !== null &&
              dropBoundary === tracks.length &&
              index === tracks.length - 1
            const dropClass = dropBefore ? ' is-drop-before' : dropAfter ? ' is-drop-after' : ''
            return (
              <div
                key={track.id}
                data-track-index={index}
                className={`track-row${selected ? ' is-selected' : ''}${active ? ' is-active' : ''}${
                  dragging ? ' is-dragging' : ''
                }${dropClass}`}
                draggable={!locked}
                onDragStart={(event) => {
                  dragId.current = track.id
                  setDraggingId(track.id)
                  applyDropBoundary(null)
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', track.id)
                }}
                onDragEnd={clearDrag}
                onDragOver={(event) => {
                  event.preventDefault()
                  if (locked || !dragId.current) return
                  event.stopPropagation()
                  event.dataTransfer.dropEffect = 'move'
                  updateDropBoundary(boundaryAtRow(index, event))
                }}
                onDrop={handleDrop}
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
