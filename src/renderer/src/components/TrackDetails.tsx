import { useSifr } from '../store'
import { describeVerdict } from '../core/audio/ai/detect'
import { formatClock } from '../lib/format'
import { AiChip } from './AiChip'
import { InfoTip } from './InfoTip'

export function TrackDetails(): React.JSX.Element | null {
  const mode = useSifr((state) => state.mode)
  const singleTrack = useSifr((state) => state.singleTrack)
  const tracks = useSifr((state) => state.tracks)
  const selectedTrackId = useSifr((state) => state.selectedTrackId)
  const setTrackTitle = useSifr((state) => state.setTrackTitle)
  const setTrackArtist = useSifr((state) => state.setTrackArtist)
  const aiScanning = useSifr((state) => state.aiScanning)
  const aiProgress = useSifr((state) => state.aiProgress)
  const checkTrackAi = useSifr((state) => state.checkTrackAi)
  const busy = useSifr((state) => state.busy)

  const selected = tracks.find((track) => track.id === selectedTrackId) ?? null
  const track = mode === 'single' ? singleTrack : selected
  if (!track) return null

  const index =
    mode === 'compilation'
      ? tracks.findIndex((candidate) => candidate.id === track.id)
      : -1
  const checked = Boolean(track.ai)
  const heading =
    mode === 'compilation' && index >= 0
      ? `Track ${index + 1} · ${formatClock(track.duration)}`
      : formatClock(track.duration)

  return (
    <section className="track-details">
      <div className="section-title">
        <span>Track details</span>
        <span className="section-meta">{heading}</span>
      </div>

      <label className="field">
        <span className="field-label">
          Title
          <InfoTip
            label="Title and artist"
            text="Read from the file's tags where available. Everything stays on this machine."
          />
        </span>
        <input
          className="field-input"
          value={track.title}
          placeholder="Song title"
          onChange={(event) => setTrackTitle(track.id, event.target.value)}
          spellCheck={false}
        />
      </label>
      <label className="field">
        <span className="field-label">Artist</span>
        <input
          className="field-input"
          value={track.artist}
          placeholder="Artist"
          onChange={(event) => setTrackArtist(track.id, event.target.value)}
          spellCheck={false}
        />
      </label>

      <div className="ai-row">
        <span className="field-label">AI check</span>
        <AiChip ai={track.ai} />
        <span className="ai-spacer" />
        <button
          type="button"
          className="btn-ghost ai-check"
          disabled={Boolean(aiScanning) || Boolean(busy) || checked}
          onClick={() => void checkTrackAi(track.id)}
        >
          {aiScanning === track.id
            ? `Checking ${Math.round(aiProgress * 100)}%`
            : track.ai?.verdict === 'short'
              ? 'Too short'
              : checked
                ? 'Checked'
                : 'Check AI'}
        </button>
      </div>

      {track.ai ? (
        <p className="ai-note">
          {describeVerdict(track.ai)}
          {track.ai.hints.length > 0 ? ` · Tagged ${track.ai.hints.join(', ')}` : ''}
          <InfoTip
            label="AI detection"
            text="Runs locally on the first five minutes. It looks for spectral artifacts from Suno/Udio-class generators, can be wrong on heavily processed or acoustic music, and is an estimate — never proof."
          />
        </p>
      ) : (
        <p className="ai-note">Checks the first five minutes locally. Nothing is uploaded.</p>
      )}
    </section>
  )
}
