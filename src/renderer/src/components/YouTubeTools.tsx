import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSifr } from '../store'
import { renderThumbnail } from '../core/thumbnail'
import { formatBytes, formatClock, safeFileName, stripExtension } from '../lib/format'
import { buildYouTubeDescription, youtubeChapterIssue } from '../lib/youtube'
import { CopyIcon, ImageIcon } from './Icons'
import { Slider } from './Slider'

type Preview = { url: string; bytes: Uint8Array; size: number }

export function YouTubeTools(): React.JSX.Element {
  const mode = useSifr((state) => state.mode)
  const singleTrack = useSifr((state) => state.singleTrack)
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const compilationName = useSifr((state) => state.compilationName)
  const artwork = useSifr((state) => state.artwork)
  const logo = useSifr((state) => state.logo)
  const style = useSifr((state) => state.style)

  const [includeName, setIncludeName] = useState(false)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [generating, setGenerating] = useState(false)
  const [savedPath, setSavedPath] = useState<string | null>(null)
  const [imageCopied, setImageCopied] = useState(false)
  const [blur, setBlur] = useState(8)
  const [logoSize, setLogoSize] = useState(300)
  const [titleScale, setTitleScale] = useState(0.85)
  const thumbToken = useRef(0)
  const renderedKey = useRef<string | null>(null)
  const settingsKey = `${blur}|${logoSize}|${titleScale}|${style.backgroundRotation}`
  const upToDate = renderedKey.current === settingsKey
  const busy = generating || !upToDate

  const title =
    mode === 'single'
      ? singleTrack
        ? singleTrack.title.trim() || stripExtension(singleTrack.name) || 'Untitled'
        : ''
      : compilationName.trim() || 'Sifr Mix'
  const eyebrow = mode === 'single' ? singleTrack?.artist.trim() || 'SINGLE' : 'MIX'
  const subtitle =
    mode === 'single'
      ? ''
      : `${tracks.length} track${tracks.length === 1 ? '' : 's'} · ${formatClock(timeline?.duration ?? 0)}`
  const accentHex =
    style.paletteMode === 'custom'
      ? style.accent
      : (artwork?.palette.accentHex ?? '#d8cfc0')
  const hasContent = mode === 'single' ? Boolean(singleTrack) : tracks.length > 0
  const chapterIssue =
    mode === 'compilation' && timeline && timeline.segments.length > 0
      ? youtubeChapterIssue(timeline.segments, timeline.duration)
      : null

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
    },
    []
  )

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview.url)
    }
  }, [preview])

  const closePreview = (): void => {
    thumbToken.current += 1
    setGenerating(false)
    setPreview(null)
    setSavedPath(null)
    setImageCopied(false)
  }

  useEffect(() => {
    if (!preview) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') closePreview()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [preview])

  const copyDescription = async (): Promise<void> => {
    if (!timeline || timeline.segments.length === 0) return
    const text = buildYouTubeDescription(timeline.segments, { includeName, compilationName })
    try {
      await window.sifr.copyText(text)
      setCopied(true)
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      useSifr.setState({
        error: `Could not copy the description. ${error instanceof Error ? error.message : ''}`
      })
    }
  }

  const generate = async (): Promise<void> => {
    if (!hasContent) return
    const token = ++thumbToken.current
    const key = settingsKey
    setGenerating(true)
    try {
      const result = await renderThumbnail({
        artwork,
        logo,
        title,
        eyebrow,
        subtitle,
        accentHex,
        blur,
        backgroundRotation: style.backgroundRotation,
        logoSize,
        titleScale
      })
      if (token !== thumbToken.current) return
      const url = URL.createObjectURL(result.blob)
      setPreview({ url, bytes: result.bytes, size: result.size })
      renderedKey.current = key
      setSavedPath(null)
      setImageCopied(false)
    } catch (error) {
      if (token !== thumbToken.current) return
      useSifr.setState({
        error: `Could not generate the thumbnail. ${error instanceof Error ? error.message : ''}`
      })
    } finally {
      if (token === thumbToken.current) setGenerating(false)
    }
  }

  useEffect(() => {
    if (!preview || upToDate) return
    const timer = window.setTimeout(() => {
      void generate()
    }, 140)
    return () => window.clearTimeout(timer)
  }, [preview, settingsKey, upToDate])

  const saveThumbnail = async (): Promise<void> => {
    if (!preview) return
    const base = safeFileName(title) || 'Sifr Visualiser thumbnail'
    try {
      const result = await window.sifr.saveThumbnail(preview.bytes, `${base} - thumbnail.jpg`)
      if (result) setSavedPath(result.path)
    } catch (error) {
      useSifr.setState({
        error: `Could not save the thumbnail. ${error instanceof Error ? error.message : ''}`
      })
    }
  }

  const copyImage = async (): Promise<void> => {
    if (!preview) return
    try {
      await window.sifr.copyImage(preview.bytes)
      setImageCopied(true)
    } catch (error) {
      useSifr.setState({
        error: `Could not copy the thumbnail. ${error instanceof Error ? error.message : ''}`
      })
    }
  }

  return (
    <>
      <section>
        <div className="section-title">YouTube</div>

        <button
          type="button"
          className="youtube-generate"
          onClick={() => void generate()}
          disabled={!hasContent || generating}
        >
          <ImageIcon />
          {generating ? 'Generating…' : 'Generate thumbnail'}
        </button>

        {mode === 'compilation' && timeline && tracks.length > 0 && (
          <div className="youtube-copy">
            <div className="youtube-copy-head">
              <button
                type="button"
                className="youtube-copy-button"
                onClick={() => void copyDescription()}
              >
                <CopyIcon />
                {copied ? 'Copied!' : 'Copy YouTube description'}
              </button>
              <label className="youtube-include">
                <input
                  type="checkbox"
                  checked={includeName}
                  onChange={(event) => setIncludeName(event.target.checked)}
                />
                Include name
              </label>
            </div>
            {chapterIssue && <p className="youtube-hint">{chapterIssue}</p>}
          </div>
        )}

        <p className="hint">
          1280×720 JPG · adjust blur, logo and title in the preview.
        </p>
      </section>

      {preview &&
        createPortal(
          <div className="thumbnail-backdrop" onMouseDown={closePreview}>
            <div
              className="thumbnail-dialog"
              onMouseDown={(event) => event.stopPropagation()}
            >
              <div className="thumbnail-dialog-head">
                <span>YouTube thumbnail</span>
                <button
                  type="button"
                  className="thumbnail-close"
                  onClick={closePreview}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <img
                className="thumbnail-preview"
                src={preview.url}
                alt="YouTube thumbnail preview"
              />
              <div className="thumbnail-meta">
                1280×720 · {formatBytes(preview.size)} JPG
              </div>

              <div className="thumbnail-controls">
                <Slider
                  label="Background blur"
                  value={blur}
                  min={0}
                  max={24}
                  step={1}
                  format={(value) => `${value} px`}
                  onChange={setBlur}
                />
                {logo && (
                  <Slider
                    label="Logo size"
                    value={logoSize}
                    min={32}
                    max={400}
                    step={2}
                    format={(value) => `${value} px`}
                    onChange={setLogoSize}
                  />
                )}
                <Slider
                  label="Title size"
                  value={titleScale}
                  min={0.7}
                  max={1.3}
                  step={0.05}
                  format={(value) => `${Math.round(value * 100)}%`}
                  onChange={setTitleScale}
                />
              </div>

              {savedPath && (
                <div className="thumbnail-saved">
                  Saved.{' '}
                  <button type="button" onClick={() => void window.sifr.reveal(savedPath)}>
                    Show in folder
                  </button>
                </div>
              )}
              <div className="thumbnail-actions">
                <button type="button" className="btn-ghost" onClick={closePreview}>
                  Close
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => void copyImage()}
                  disabled={busy}
                >
                  {imageCopied ? 'Copied!' : 'Copy image'}
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void saveThumbnail()}
                  disabled={busy}
                >
                  Save JPG
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
