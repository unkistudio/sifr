type ToggleProps = {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

export function Toggle({ label, checked, onChange }: ToggleProps): React.JSX.Element {
  return (
    <div className="toggle-row">
      <span className="control-label">{label}</span>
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
