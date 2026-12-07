import { Segmented } from './Segmented'
import { OpenIcon, SaveIcon } from './Icons'
import { useSifr, type Aspect } from '../store'
import { formatClock } from '../lib/format'

export function TopBar(): React.JSX.Element {
  const mode = useSifr((state) => state.mode)
  const singleTrack = useSifr((state) => state.singleTrack)
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const activeTrackId = useSifr((state) => state.activeTrackId)
  const compilationName = useSifr((state) => state.compilationName)
  const aspect = useSifr((state) => state.config.aspect)
  const patchConfig = useSifr((state) => state.patchConfig)
  const busy = useSifr((state) => state.busy)
  const exporting = useSifr((state) => state.exporting.active)
  const saveProject = useSifr((state) => state.saveProject)
  const openProject = useSifr((state) => state.openProject)
  const active = tracks.find((track) => track.id === activeTrackId) ?? null
  const activeIndex = active ? tracks.findIndex((track) => track.id === active.id) : -1
  const total = formatClock(timeline?.duration ?? 0)
  const blocked = Boolean(busy) || exporting
  const canSave = Boolean(singleTrack || tracks.length > 0) && !blocked

  return (
    <header className="topbar">
      <div className="brand">
        Sifr <span>Visualiser</span>
      </div>

      <div className="project-actions">
        <button
          type="button"
          className="btn-ghost project-button"
          onClick={() => void openProject()}
          disabled={blocked}
          title="Open project (Ctrl+O)"
        >
          <OpenIcon />
          Open
        </button>
        <button
          type="button"
          className="btn-ghost project-button"
          onClick={() => void saveProject()}
          disabled={!canSave}
          title="Save project (Ctrl+S)"
        >
          <SaveIcon />
          Save
        </button>
      </div>

      <div className="topbar-status">
        {mode === 'single' ? (
          singleTrack ? (
            <>
              <span>{singleTrack.title || singleTrack.name}</span>
              <i className="status-sep" />
              <span>{total}</span>
            </>
          ) : (
            <span>No track loaded</span>
          )
        ) : tracks.length === 0 ? (
          <span>No tracks loaded</span>
        ) : (
          <>
            <span>{active ? active.title || active.name : compilationName}</span>
            <i className="status-sep" />
            <span>
              {active ? `Track ${activeIndex + 1} / ${tracks.length}` : `${tracks.length} tracks`}
            </span>
            <i className="status-sep" />
            <span>{total}</span>
          </>
        )}
      </div>

      <div className="topbar-right">
        <span className="dock-label">Aspect</span>
        <Segmented
          options={[
            { value: '16:9', label: '16:9' },
            { value: '9:16', label: '9:16' },
            { value: '1:1', label: '1:1' }
          ]}
          value={aspect}
          onChange={(value) => patchConfig({ aspect: value as Aspect })}
          ariaLabel="Aspect ratio"
        />
      </div>
    </header>
  )
}
