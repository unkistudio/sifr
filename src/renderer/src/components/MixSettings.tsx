import { useSifr } from '../store'
import { WARN_COMPILATION_SECONDS } from '../core/audio/timeline'
import { Slider } from './Slider'
import { Toggle } from './Toggle'

export function MixSettings(): React.JSX.Element | null {
  const mode = useSifr((state) => state.mode)
  const compilationName = useSifr((state) => state.compilationName)
  const setCompilationName = useSifr((state) => state.setCompilationName)
  const gap = useSifr((state) => state.gap)
  const normalise = useSifr((state) => state.normalise)
  const timeline = useSifr((state) => state.timeline)
  const busy = useSifr((state) => state.busy)
  const setGap = useSifr((state) => state.setGap)
  const setNormalise = useSifr((state) => state.setNormalise)

  if (mode !== 'compilation') return null

  const warning = Boolean(timeline && timeline.duration > WARN_COMPILATION_SECONDS)
  const locked = Boolean(busy)

  return (
    <div className={`mix-settings${locked ? ' is-locked' : ''}`}>
      <div className="rail-subhead">Mix settings</div>
      <label className="field">
        <span className="field-label">Mix name</span>
        <input
          className="field-input"
          value={compilationName}
          placeholder="Sifr Mix"
          onChange={(event) => setCompilationName(event.target.value)}
          spellCheck={false}
        />
      </label>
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
