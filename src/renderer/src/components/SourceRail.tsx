import { MediaSection } from './MediaSection'
import { MixSettings } from './MixSettings'
import { Segmented } from './Segmented'
import { TrackAdd } from './TrackAdd'
import { TrackDetails } from './TrackDetails'
import { YouTubeTools } from './YouTubeTools'
import { useSifr } from '../store'

export function SourceRail(): React.JSX.Element {
  const mode = useSifr((state) => state.mode)
  const setMode = useSifr((state) => state.setMode)

  return (
    <aside className="rail source-rail">
      <section className="rail-block">
        <div className="section-title">
          <span>Tracks</span>
          <div className="rail-mode">
            <Segmented
              options={[
                { value: 'single', label: 'Single' },
                { value: 'compilation', label: 'Mix' }
              ]}
              value={mode}
              onChange={(value) => setMode(value as 'single' | 'compilation')}
              ariaLabel="Track mode"
            />
          </div>
        </div>
        <TrackAdd />
        <MixSettings />
      </section>

      <TrackDetails />
      <MediaSection />
      <YouTubeTools />
    </aside>
  )
}
