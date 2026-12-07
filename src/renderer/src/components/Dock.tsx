import { Segmented } from './Segmented'
import { ExportIcon } from './Icons'
import { InfoTip } from './InfoTip'
import {
  bitrateFor,
  dimensionsFor,
  useSifr,
  type ExportConfig
} from '../store'
import { formatEstimate } from '../lib/format'

function estimateSeconds(
  duration: number,
  width: number,
  height: number,
  fps: number
): number {
  const rate = Math.max(10, (58 * 1920 * 1080) / (width * height))
  return (duration * fps) / rate
}

export function Dock(): React.JSX.Element {
  const timeline = useSifr((state) => state.timeline)
  const artwork = useSifr((state) => state.artwork)
  const busy = useSifr((state) => state.busy)
  const aiScanning = useSifr((state) => state.aiScanning)
  const config = useSifr((state) => state.config)
  const patchConfig = useSifr((state) => state.patchConfig)
  const exporting = useSifr((state) => state.exporting)
  const plan = useSifr((state) => state.plan)
  const options = useSifr((state) => state.options)
  const ffmpeg = useSifr((state) => state.ffmpeg)
  const planError = useSifr((state) => state.planError)
  const runExport = useSifr((state) => state.runExport)
  const cancelExport = useSifr((state) => state.cancelExport)

  const { width, height } = dimensionsFor(config.aspect)
  const ready = Boolean(timeline && timeline.segments.length > 0 && artwork && !busy && !aiScanning)
  const bitrate = bitrateFor(width, height, config.fps, config.quality)
  const duration = timeline?.duration ?? 0
  const estimate = duration > 0 ? estimateSeconds(duration, width, height, config.fps) : 0
  const codecLabel = plan ? plan.label : planError ? 'No encoder available' : 'Checking encoder…'
  const needsFfmpeg =
    ffmpeg?.platform === 'linux' &&
    !ffmpeg.available &&
    !options.some((option) => option.container === 'mp4')

  return (
    <footer className="dock">
      <div className="dock-group">
        <span className="dock-label">Output</span>
        <span className="dock-readout">
          {width} × {height} · {(bitrate / 1_000_000).toFixed(0)} Mbps
        </span>
      </div>

      <div className="dock-group">
        <span className="dock-label">fps</span>
        <Segmented
          options={[
            { value: 30, label: '30' },
            { value: 60, label: '60' }
          ]}
          value={config.fps}
          onChange={(fps) => patchConfig({ fps: fps as 30 | 60 })}
          ariaLabel="Frame rate"
        />
      </div>

      <div className="dock-group">
        <span className="dock-label">Quality</span>
        <Segmented
          options={[
            { value: 'standard', label: 'Standard' },
            { value: 'high', label: 'High' }
          ]}
          value={config.quality}
          onChange={(quality) => patchConfig({ quality: quality as ExportConfig['quality'] })}
          ariaLabel="Quality"
        />
      </div>

      <div className="dock-spacer" />

      <span className="dock-readout">{codecLabel}</span>
      {needsFfmpeg && !exporting.active && (
        <span className="dock-hint">
          MP4 needs FFmpeg
          <InfoTip
            label="MP4 export"
            text="MP4 needs FFmpeg with libx264 and AAC. Ubuntu/Debian: sudo apt install ffmpeg. Fedora: install FFmpeg from RPM Fusion. Arch: sudo pacman -S ffmpeg."
          />
        </span>
      )}
      {ready && !exporting.active && (
        <span className="dock-readout">≈ {formatEstimate(estimate)} to render</span>
      )}

      {exporting.active ? (
        <div className="export-status">
          <div className="progress-track">
            <div
              className="progress-bar"
              style={{ width: `${Math.round(exporting.ratio * 100)}%` }}
            />
          </div>
          <button type="button" className="btn-ghost" onClick={cancelExport}>
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn-primary"
          onClick={() => void runExport()}
          disabled={!ready}
        >
          <ExportIcon />
          Export video
        </button>
      )}
    </footer>
  )
}
