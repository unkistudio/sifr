export function PlayIcon(): React.JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <path d="M3.2 1.6v8.8L10.2 6z" />
    </svg>
  )
}

export function PauseIcon(): React.JSX.Element {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <rect x="2.6" y="1.7" width="2.5" height="8.6" rx="0.6" />
      <rect x="6.9" y="1.7" width="2.5" height="8.6" rx="0.6" />
    </svg>
  )
}

export function MusicIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M6.2 12.1a1.9 1.9 0 1 1-1.5-1.86V4.1l7.1-1.6v6.4"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="10.8" cy="11.2" r="1.9" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

export function ImageIcon(): React.JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3" width="12" height="10" rx="1.6" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="5.9" cy="6.3" r="1.1" fill="currentColor" />
      <path
        d="M2.6 11.6l3-2.9 2.6 2.4 2-1.8 3.2 2.9"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ExportIcon(): React.JSX.Element {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.2v8.1M4.7 5.5L8 2.2l3.3 3.3M2.6 11.2v1.4a1.2 1.2 0 0 0 1.2 1.2h8.4a1.2 1.2 0 0 0 1.2-1.2v-1.4"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CopyIcon(): React.JSX.Element {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="5.2"
        y="5.2"
        width="8"
        height="8"
        rx="1.4"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M10.8 5.2V4A1.4 1.4 0 0 0 9.4 2.6H4A1.4 1.4 0 0 0 2.6 4v5.4A1.4 1.4 0 0 0 4 10.8h1.2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function OpenIcon(): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2 4.6c0-.9.7-1.6 1.6-1.6h2.7l1.4 1.6h4.7c.9 0 1.6.7 1.6 1.6v5.2c0 .9-.7 1.6-1.6 1.6H3.6c-.9 0-1.6-.7-1.6-1.6V4.6Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SaveIcon(): React.JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.6 2.5h6.6l2.3 2.3v7.1c0 .9-.7 1.6-1.6 1.6H3.6c-.9 0-1.6-.7-1.6-1.6V4.1c0-.9.7-1.6 1.6-1.6Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M5.2 2.7h4.4v3.1H5.2zM5.2 9.2h5.6v4.1H5.2z" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

export function SpinnerIcon(): React.JSX.Element {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      className="spin"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.6" />
      <path
        d="M8 2.4a5.6 5.6 0 0 1 5.6 5.6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}
