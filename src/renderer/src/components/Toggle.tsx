import { InfoTip } from './InfoTip'

type ToggleProps = {
  label: string
  checked: boolean
  hint?: string
  onChange: (checked: boolean) => void
}

export function Toggle({ label, checked, hint, onChange }: ToggleProps): React.JSX.Element {
  return (
    <div className="toggle-row">
      <span className="control-label">
        {label}
        {hint && <InfoTip label={label} text={hint} />}
      </span>
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        aria-pressed={checked}
        onClick={() => onChange(!checked)}
      />
    </div>
  )
}
