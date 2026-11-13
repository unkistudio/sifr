import type { CSSProperties } from 'react'
import { InfoTip } from './InfoTip'

type SliderProps = {
  label: string
  value: number
  min: number
  max: number
  step: number
  format?: (value: number) => string
  hint?: string
  onChange: (value: number) => void
}

export function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  hint,
  onChange
}: SliderProps): React.JSX.Element {
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="control">
      <div className="control-head">
        <span className="control-label">
          {label}
          {hint && <InfoTip label={label} text={hint} />}
        </span>
        <span className="control-value">{format ? format(value) : value.toFixed(2)}</span>
      </div>
      <input
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--fill': `${Math.min(100, Math.max(0, fill))}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
    </div>
  )
}
