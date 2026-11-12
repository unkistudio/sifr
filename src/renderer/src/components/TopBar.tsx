import { Segmented } from './Segmented'
import { useSifr, type Aspect } from '../store'
import { formatClock } from '../lib/format'

export function TopBar(): React.JSX.Element {
  const track = useSifr((state) => state.track)
  const aspect = useSifr((state) => state.config.aspect)
  const patchConfig = useSifr((state) => state.patchConfig)

  return (
    <header className="topbar">
      <div className="brand">
        Sifr <span>visualiser</span>
      </div>

      <div className="topbar-status">
        {track ? (
          <>
            <span>{track.name}</span>
            <i className="status-sep" />
            <span>{formatClock(track.duration)}</span>
          </>
        ) : (
          <span>No track loaded</span>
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
