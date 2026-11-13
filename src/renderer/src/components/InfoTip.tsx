import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

type InfoTipProps = {
  label: string
  text: string
}

export function InfoTip({ label, text }: InfoTipProps): React.JSX.Element {
  const id = useId()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLSpanElement | null>(null)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (!open) return
    const button = buttonRef.current
    const panel = panelRef.current
    if (!button || !panel) return

    const rect = button.getBoundingClientRect()
    const width = panel.offsetWidth
    const height = panel.offsetHeight
    const margin = 12

    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin))
    const below = rect.bottom + 8
    const top = below + height + margin > window.innerHeight ? rect.top - height - 8 : below

    panel.style.left = `${left}px`
    panel.style.top = `${Math.max(margin, top)}px`
    panel.style.visibility = 'visible'
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (): void => setOpen(false)
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <span className="info-tip">
      <button
        ref={buttonRef}
        type="button"
        className="info-tip-button"
        aria-label={`About ${label}`}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      {open && (
        <span ref={panelRef} id={id} role="tooltip" className="info-tip-panel">
          {text}
        </span>
      )}
    </span>
  )
}
