import { useSifr } from '../store'

export function Toasts(): React.JSX.Element | null {
  const error = useSifr((state) => state.error)
  const result = useSifr((state) => state.result)
  const dismissError = useSifr((state) => state.dismissError)
  const dismissResult = useSifr((state) => state.dismissResult)

  if (!error && !result) return null

  return (
    <div className="toast-stack">
      {result && (
        <div className="toast">
          <div className="toast-body">
            <strong>{result.title ?? 'Export complete'}</strong>
            <p>{result.label}</p>
            {result.path ? (
              <button
                type="button"
                className="toast-action"
                onClick={() => void window.sifr.reveal(result.path)}
              >
                Show in folder
              </button>
            ) : null}
          </div>
          <button type="button" onClick={dismissResult} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

      {error && (
        <div className="toast is-error">
          <div className="toast-body">
            <strong>Something went wrong</strong>
            <p>{error}</p>
          </div>
          <button type="button" onClick={dismissError} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}
    </div>
  )
}
