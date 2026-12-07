import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { VisualScene } from '../core/render/scene'
import { NEUTRAL_PALETTE } from '../core/artwork/palette'
import type { Artwork } from '../core/artwork/image'
import { findSegment, type Timeline } from '../core/audio/timeline'
import { getPlayback, useSifr, type Aspect } from '../store'
import { formatClock, formatEta } from '../lib/format'
import { PauseIcon, PlayIcon } from './Icons'
import { Playlist } from './Playlist'

function previewSize(aspect: Aspect): { width: number; height: number } {
  if (aspect === '9:16') return { width: 720, height: 1280 }
  if (aspect === '1:1') return { width: 900, height: 900 }
  return { width: 1280, height: 720 }
}

export function PreviewStage(): React.JSX.Element {
  const aspect = useSifr((state) => state.config.aspect)
  const mode = useSifr((state) => state.mode)
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const playbackEpoch = useSifr((state) => state.playbackEpoch)
  const busy = useSifr((state) => state.busy)
  const exporting = useSifr((state) => state.exporting)
  const cancelExport = useSifr((state) => state.cancelExport)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const redrawRef = useRef<() => void>(() => undefined)
  const draggingRef = useRef(false)
  const resumeRef = useRef(false)
  const [playhead, setPlayhead] = useState(0)
  const [playing, setPlaying] = useState(false)

  const size = previewSize(aspect)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    let scene: VisualScene
    try {
      scene = VisualScene.create(size.width, size.height, canvas)
    } catch (error) {
      useSifr.setState({
        error: `The preview could not start. ${error instanceof Error ? error.message : ''}`
      })
      return
    }

    let artwork: Artwork | null = useSifr.getState().artwork
    let currentTimeline: Timeline | null = useSifr.getState().timeline
    let lastActiveId: string | null = null
    scene.setArtwork(artwork)
    scene.setTimeline(currentTimeline)

    let dirty = true
    redrawRef.current = () => {
      dirty = true
    }

    const playback = getPlayback()
    const unsubscribe = useSifr.subscribe(() => {
      dirty = true
    })

    let raf = 0
    let lastUi = 0

    const tick = (now: number): void => {
      raf = requestAnimationFrame(tick)
      const state = useSifr.getState()
      if (state.exporting.active) return

      if (state.artwork !== artwork) {
        artwork = state.artwork
        scene.setArtwork(artwork)
        dirty = true
      }
      if (state.timeline !== currentTimeline) {
        currentTimeline = state.timeline
        scene.setTimeline(currentTimeline)
        dirty = true
      }

      const time = state.timeline ? playback.time : 0
      if (playback.isPlaying && time >= playback.duration - 0.02) {
        playback.pause()
        setPlaying(false)
        dirty = true
      }

      const activeId = findSegment(state.timeline, time)?.track.id ?? null
      if (activeId !== lastActiveId) {
        lastActiveId = activeId
        state.setActiveTrack(activeId)
      }

      if (dirty || playback.isPlaying) {
        scene.render({
          time,
          duration: state.timeline?.duration ?? 30,
          palette: state.artwork?.palette ?? NEUTRAL_PALETTE,
          style: state.style,
          logo: state.logo
        })
        dirty = false
      }

      if (now - lastUi > 90) {
        lastUi = now
        setPlayhead(time)
      }
    }

    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      unsubscribe()
      scene.dispose()
      redrawRef.current = () => undefined
    }
  }, [size.width, size.height])

  useEffect(() => {
    setPlayhead(0)
    setPlaying(false)
    redrawRef.current()
  }, [playbackEpoch])

  const togglePlayback = async (): Promise<void> => {
    const playback = getPlayback()
    if (!playback.duration) return
    if (playback.isPlaying) {
      playback.pause()
      setPlaying(false)
    } else {
      await playback.play()
      setPlaying(true)
    }
    redrawRef.current()
  }

  const seekTo = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const playback = getPlayback()
    if (!playback.duration) return
    const rect = event.currentTarget.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    const target = ratio * playback.duration
    playback.seek(target)
    setPlayhead(target)
    redrawRef.current()
  }

  const duration = timeline?.duration ?? 0
  const hasTracks = Boolean(timeline && timeline.segments.length > 0)
  const showPlaylist = mode === 'compilation' && tracks.length > 0
  const progress = duration > 0 ? Math.min(1, playhead / duration) : 0
  const percent = `${(progress * 100).toFixed(2)}%`

  return (
    <div className={`stage${showPlaylist ? ' has-playlist' : ''}`}>
      <div className="stage-frame">
        <div className="stage-shell">
          <canvas ref={canvasRef} className="stage-canvas" width={size.width} height={size.height} />

          {!hasTracks && !busy && (
            <div className="stage-empty">
              <div className="stage-empty-inner">
                <h2>Add tracks to begin</h2>
                <p>
                  Add one or more audio files and a background image on the left. The visualiser
                  builds itself from the audio.
                </p>
              </div>
            </div>
          )}

          {busy && (
            <div className="busy-overlay">
              <div className="busy-card">
                <p>{busy.label}</p>
                <div className="progress-track">
                  <div
                    className="progress-bar"
                    style={{ width: `${Math.round(busy.ratio * 100)}%` }}
                  />
                </div>
                <small>{Math.round(busy.ratio * 100)}%</small>
              </div>
            </div>
          )}

          {exporting.active && (
            <div className="busy-overlay">
              <div className="busy-card">
                <p>
                  {exporting.phase === 'converting' ? 'Converting to MP4' : 'Rendering'}{' '}
                  {Math.round(exporting.ratio * 100)}%
                </p>
                <div className="progress-track">
                  <div
                    className="progress-bar"
                    style={{ width: `${Math.round(exporting.ratio * 100)}%` }}
                  />
                </div>
                <small>
                  {exporting.phase === 'preparing'
                    ? 'Preparing encoder'
                    : exporting.phase === 'converting'
                      ? `Converting to MP4${exporting.etaSeconds > 0 ? ` · ${formatEta(exporting.etaSeconds)}` : ''}`
                      : `${formatEta(exporting.etaSeconds)} · ${Math.round(exporting.framesPerSecond)} fps`}
                </small>
                <button type="button" className="btn-ghost" onClick={cancelExport}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="transport">
        <button
          type="button"
          className="transport-btn is-primary"
          onClick={() => void togglePlayback()}
          disabled={!hasTracks}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>

        <div
          className="scrub"
          onPointerDown={(event) => {
            draggingRef.current = true
            const playback = getPlayback()
            resumeRef.current = playback.isPlaying
            if (playback.isPlaying) {
              playback.pause()
              setPlaying(false)
            }
            event.currentTarget.setPointerCapture(event.pointerId)
            seekTo(event)
          }}
          onPointerMove={(event) => {
            if (!draggingRef.current) return
            seekTo(event)
          }}
          onPointerUp={(event) => {
            draggingRef.current = false
            event.currentTarget.releasePointerCapture(event.pointerId)
            if (resumeRef.current) {
              resumeRef.current = false
              void getPlayback()
                .play()
                .then(() => setPlaying(true))
            }
          }}
        >
          <div className="scrub-fill" style={{ width: percent }} />
          <div className="scrub-handle" style={{ left: percent }} />
        </div>

        <div className="time">
          {formatClock(playhead)} / {formatClock(duration)}
        </div>
      </div>

      <Playlist />
    </div>
  )
}
