type Option<T extends string | number> = { value: T; label: string }

type SegmentedProps<T extends string | number> = {
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  tint?: boolean
  ariaLabel?: string
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  tint,
  ariaLabel
}: SegmentedProps<T>): React.JSX.Element {
  return (
    <div className={tint ? 'segmented is-tint' : 'segmented'} role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
