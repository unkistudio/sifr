import { Slider } from './Slider'
import { Segmented } from './Segmented'
import { Toggle } from './Toggle'
import { InfoTip } from './InfoTip'
import type { LogoPosition } from '../core/artwork/logo'
import { useSifr } from '../store'

const percent = (value: number): string => `${Math.round(value * 100)}%`

const LOGO_POSITIONS: { value: LogoPosition; label: string }[] = [
  { value: 'top-left', label: 'Top left' },
  { value: 'top-right', label: 'Top right' },
  { value: 'bottom-left', label: 'Bottom left' },
  { value: 'bottom-right', label: 'Bottom right' }
]

export function StyleRail(): React.JSX.Element {
  const style = useSifr((state) => state.style)
  const logo = useSifr((state) => state.logo)
  const patch = useSifr((state) => state.patchStyle)
  const reset = useSifr((state) => state.resetStyle)

  return (
    <aside className="rail">
      <section>
        <div className="section-title">
          <span>Ring</span>
          <button type="button" className="btn-ghost" onClick={reset}>
            Reset
          </button>
        </div>

        <Slider
          label="Bars"
          value={style.density}
          min={24}
          max={128}
          step={2}
          format={(value) => `${Math.round(value)}`}
          hint="Number of frequency bands around the ring. More bands mean finer detail."
          onChange={(density) => patch({ density })}
        />
        <Slider
          label="Glow"
          value={style.glow}
          min={0}
          max={2}
          step={0.02}
          format={percent}
          hint="Brightness of the ring and its coloured edge."
          onChange={(glow) => patch({ glow })}
        />
        <Slider
          label="Bloom"
          value={style.bloom}
          min={0}
          max={2}
          step={0.02}
          format={percent}
          hint="Soft light bleeding from the brightest parts of the image."
          onChange={(bloom) => patch({ bloom })}
        />
        <Slider
          label="Reactivity"
          value={style.reactivity}
          min={0.3}
          max={2}
          step={0.02}
          format={(value) => `${value.toFixed(1)}×`}
          hint="How strongly the ring responds to the music."
          onChange={(reactivity) => patch({ reactivity })}
        />
        <div className="toggle-list">
          <Toggle
            label="Smooth ring"
            checked={style.smoothRing}
            hint="Join the bands into one continuous, gap-free waveform."
            onChange={(smoothRing) => patch({ smoothRing })}
          />
        </div>
      </section>

      <section>
        <div className="section-title">Motion</div>
        <Slider
          label="Particles"
          value={style.particles}
          min={0}
          max={1}
          step={0.02}
          format={percent}
          hint="Amount of drifting particles around the ring."
          onChange={(particles) => patch({ particles })}
        />
        <Slider
          label="Aberration"
          value={style.aberration}
          min={0}
          max={1}
          step={0.02}
          format={percent}
          hint="Colour fringing near the edges of the frame."
          onChange={(aberration) => patch({ aberration })}
        />
        <Slider
          label="Disc spin"
          value={style.discSpin}
          min={0}
          max={24}
          step={0.5}
          format={(value) => `${value.toFixed(0)}°/s`}
          hint="How fast the artwork disc rotates."
          onChange={(discSpin) => patch({ discSpin })}
        />
        <Slider
          label="Zoom"
          value={style.zoom}
          min={1}
          max={1.35}
          step={0.01}
          format={(value) => `${value.toFixed(2)}×`}
          hint="How far the background image is zoomed in."
          onChange={(zoom) => patch({ zoom })}
        />
        <Slider
          label="Rotation"
          value={style.backgroundRotation}
          min={-180}
          max={180}
          step={1}
          format={(value) => `${Math.round(value)}°`}
          hint="Rotate the background image around the frame centre."
          onChange={(backgroundRotation) => patch({ backgroundRotation })}
        />
      </section>

      <section>
        <div className="section-title">Backdrop</div>
        <Slider
          label="Blur"
          value={style.blur}
          min={0}
          max={1}
          step={0.01}
          format={percent}
          hint="Softness of the background image."
          onChange={(blur) => patch({ blur })}
        />
        <Slider
          label="Dim"
          value={style.dim}
          min={0}
          max={0.85}
          step={0.01}
          format={percent}
          hint="Darkens the background behind the ring and text."
          onChange={(dim) => patch({ dim })}
        />
        <Slider
          label="Grain"
          value={style.grain}
          min={0}
          max={0.16}
          step={0.005}
          format={(value) => `${Math.round(value * 625)}%`}
          hint="Film grain across the final image."
          onChange={(grain) => patch({ grain })}
        />
        <Slider
          label="Vignette"
          value={style.vignette}
          min={0}
          max={0.9}
          step={0.02}
          format={percent}
          hint="Darkens the edges of the frame."
          onChange={(vignette) => patch({ vignette })}
        />
      </section>

      <section>
        <div className="section-title">Colour</div>
        <div className="segmented-row">
          <Segmented
            options={[
              { value: 'auto', label: 'From artwork' },
              { value: 'custom', label: 'Custom' }
            ]}
            value={style.paletteMode}
            ariaLabel="Colour source"
            onChange={(paletteMode) => patch({ paletteMode: paletteMode as 'auto' | 'custom' })}
          />
          <InfoTip
            label="Colour source"
            text="Use colours sampled from the artwork, or choose your own pair."
          />
        </div>
        {style.paletteMode === 'custom' && (
          <div className="swatches">
            <input
              type="color"
              className="color-input"
              value={style.accent}
              title="Primary accent colour"
              onChange={(event) => patch({ accent: event.target.value })}
              aria-label="Primary colour"
            />
            <input
              type="color"
              className="color-input"
              value={style.accentAlt}
              title="Secondary accent colour"
              onChange={(event) => patch({ accentAlt: event.target.value })}
              aria-label="Secondary colour"
            />
          </div>
        )}
      </section>

      <section>
        <div className="section-title">Overlay</div>
        <div className="segmented-row">
          <Segmented
            options={[
              { value: 'bottom', label: 'Bottom' },
              { value: 'none', label: 'Off' }
            ]}
            value={style.textPosition}
            ariaLabel="Text position"
            onChange={(textPosition) =>
              patch({ textPosition: textPosition as 'bottom' | 'none' })
            }
          />
          <InfoTip
            label="Text position"
            text="Show the title and artist along the bottom, or hide the text block."
          />
        </div>
        <Slider
          label="Text size"
          value={style.textScale}
          min={0.6}
          max={1.6}
          step={0.02}
          format={percent}
          hint="Scale of the title, artist and overlay type."
          onChange={(textScale) => patch({ textScale })}
        />
        <div className="toggle-list">
          <Toggle
            label="Waveform"
            checked={style.showWaveform}
            hint="Show the track waveform above the timeline."
            onChange={(showWaveform) => patch({ showWaveform })}
          />
          <Toggle
            label="Timeline"
            checked={style.showTimeline}
            hint="Show the glowing song progress line."
            onChange={(showTimeline) => patch({ showTimeline })}
          />
        </div>
      </section>

      {logo && (
        <section>
          <div className="section-title">Logo</div>
          <div className="control">
            <div className="control-head">
              <span className="control-label">
                Position
                <InfoTip
                  label="Logo position"
                  text="Where the logo sits. Bottom positions move above the text overlay while it is on."
                />
              </span>
            </div>
            <div className="position-grid" role="group" aria-label="Logo position">
              {LOGO_POSITIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="position-cell"
                  aria-label={option.label}
                  aria-pressed={style.logoPosition === option.value}
                  onClick={() => patch({ logoPosition: option.value })}
                >
                  <span className={`position-dot is-${option.value}`} />
                </button>
              ))}
            </div>
          </div>
          <Slider
            label="Size"
            value={style.logoScale}
            min={0.04}
            max={0.25}
            step={0.005}
            format={percent}
            hint="How large the logo is relative to the frame."
            onChange={(logoScale) => patch({ logoScale })}
          />
        </section>
      )}
    </aside>
  )
}
