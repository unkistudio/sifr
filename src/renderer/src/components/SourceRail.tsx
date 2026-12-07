import { DropZone } from './DropZone'
import { ImageIcon, MusicIcon } from './Icons'
import { Segmented } from './Segmented'
import { TrackList } from './TrackList'
import { YouTubeTools } from './YouTubeTools'
import { AiChip } from './AiChip'
import { InfoTip } from './InfoTip'
import { useSifr } from '../store'
import { describeVerdict } from '../core/audio/ai/detect'
import { formatClock } from '../lib/format'
import { readPickedFile } from '../lib/files'

export function SourceRail(): React.JSX.Element {
  const mode = useSifr((state) => state.mode)
  const singleTrack = useSifr((state) => state.singleTrack)
  const setMode = useSifr((state) => state.setMode)
  const loadSingleTrack = useSifr((state) => state.loadSingleTrack)
  const tracks = useSifr((state) => state.tracks)
  const timeline = useSifr((state) => state.timeline)
  const selectedTrackId = useSifr((state) => state.selectedTrackId)
  const compilationName = useSifr((state) => state.compilationName)
  const setCompilationName = useSifr((state) => state.setCompilationName)
  const setTrackTitle = useSifr((state) => state.setTrackTitle)
  const setTrackArtist = useSifr((state) => state.setTrackArtist)
  const artwork = useSifr((state) => state.artwork)
  const logo = useSifr((state) => state.logo)
  const loadImage = useSifr((state) => state.loadImage)
  const loadLogo = useSifr((state) => state.loadLogo)
  const clearLogo = useSifr((state) => state.clearLogo)
  const aiScanning = useSifr((state) => state.aiScanning)
  const aiProgress = useSifr((state) => state.aiProgress)
  const checkTrackAi = useSifr((state) => state.checkTrackAi)
  const busy = useSifr((state) => state.busy)

  const selectedTrack = tracks.find((track) => track.id === selectedTrackId) ?? null
  const selectedIndex = selectedTrack
    ? tracks.findIndex((track) => track.id === selectedTrack.id)
    : -1
  const editingTrack = mode === 'single' ? singleTrack : selectedTrack
  const editingIndex = editingTrack && mode === 'compilation' ? selectedIndex : -1
  const aiChecked = Boolean(editingTrack?.ai)

  const pickSingle = async (): Promise<void> => {
    const picked = await window.sifr.openAudio(false)
    const file = picked[0]
    if (!file) return
    await loadSingleTrack([
      { name: file.name, size: file.size, read: () => readPickedFile(file.path) }
    ])
  }

  const dropSingle = async (file: File): Promise<void> => {
    await loadSingleTrack([
      { name: file.name, size: file.size, read: () => file.arrayBuffer() }
    ])
  }

  const pickImage = async (): Promise<void> => {
    const picked = await window.sifr.openImage()
    if (!picked) return
    await loadImage(await readPickedFile(picked.path), picked.name)
  }

  const dropImage = async (file: File): Promise<void> => {
    await loadImage(await file.arrayBuffer(), file.name)
  }

  const pickLogo = async (): Promise<void> => {
    const picked = await window.sifr.openLogo()
    if (!picked) return
    await loadLogo(await readPickedFile(picked.path), picked.name)
  }

  const dropLogo = async (file: File): Promise<void> => {
    await loadLogo(await file.arrayBuffer(), file.name)
  }

  return (
    <aside className="rail">
      <section>
        <div className="section-title">
          <span>Tracks</span>
          <span className="section-meta">
            {mode === 'single'
              ? singleTrack
                ? formatClock(singleTrack.duration)
                : 'None'
              : tracks.length > 0
                ? `${tracks.length} · ${formatClock(timeline?.duration ?? 0)}`
                : 'None'}
          </span>
        </div>
        <div className="mode-switch">
          <Segmented
            options={[
              { value: 'single', label: 'Single' },
              { value: 'compilation', label: 'Mix' }
            ]}
            value={mode}
            onChange={(value) => setMode(value as 'single' | 'compilation')}
            ariaLabel="Track mode"
          />
        </div>
        {mode === 'single' ? (
          <DropZone
            kind="audio"
            title={singleTrack ? singleTrack.name : 'Drop an audio file'}
            meta={
              singleTrack
                ? `${formatClock(singleTrack.duration)} · ${(singleTrack.sampleRate / 1000).toFixed(1)} kHz · ${singleTrack.channels === 1 ? 'mono' : 'stereo'}`
                : 'MP3, WAV, FLAC, M4A, OGG'
            }
            filled={Boolean(singleTrack)}
            glyph={<MusicIcon />}
            onPick={() => void pickSingle()}
            onFile={(file) => void dropSingle(file)}
          />
        ) : (
          <TrackList />
        )}
      </section>

      <section>
        <div className="section-title">Artwork</div>
        <DropZone
          kind="image"
          title={artwork ? 'Background image' : 'Drop a background image'}
          meta={artwork ? `${artwork.width} × ${artwork.height}` : 'PNG, JPG, WebP'}
          filled={Boolean(artwork)}
          thumbnail={artwork?.thumb}
          glyph={<ImageIcon />}
          onPick={() => void pickImage()}
          onFile={(file) => void dropImage(file)}
        />
        {artwork && (
          <div className="swatches">
            {artwork.palette.swatches.map((swatch, index) => (
              <div
                key={`${swatch}-${index}`}
                className="swatch"
                style={{ background: swatch }}
                title={swatch}
              />
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-title">
          <span>Logo</span>
          {logo && (
            <button type="button" className="btn-ghost" onClick={clearLogo}>
              Remove
            </button>
          )}
        </div>
        <DropZone
          kind="logo"
          title={logo ? logo.name : 'Drop a logo'}
          meta={logo ? `${logo.width} × ${logo.height}` : 'PNG, WebP, AVIF'}
          filled={Boolean(logo)}
          thumbnail={logo?.thumb}
          glyph={<ImageIcon />}
          onPick={() => void pickLogo()}
          onFile={(file) => void dropLogo(file)}
        />
      </section>

      <section>
        <div className="section-title">Text</div>

        {mode === 'compilation' && (
          <label className="field">
            <span className="field-label">Mix name</span>
            <input
              className="field-input"
              value={compilationName}
              placeholder="Sifr Mix"
              onChange={(event) => setCompilationName(event.target.value)}
              spellCheck={false}
            />
          </label>
        )}

        {editingTrack ? (
          <>
            {mode === 'compilation' && (
              <div className="field-label track-edit-label">
                Track {editingIndex + 1} · {formatClock(editingTrack.duration)}
              </div>
            )}
            <label className="field">
              <span className="field-label">Title</span>
              <input
                className="field-input"
                value={editingTrack.title}
                placeholder="Song title"
                onChange={(event) => setTrackTitle(editingTrack.id, event.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="field">
              <span className="field-label">Artist</span>
              <input
                className="field-input"
                value={editingTrack.artist}
                placeholder="Artist"
                onChange={(event) => setTrackArtist(editingTrack.id, event.target.value)}
                spellCheck={false}
              />
            </label>
            <p className="hint">
              Read from the file&apos;s tags where available. Everything stays on this machine.
            </p>

            <div className="ai-panel">
              <div className="ai-panel-head">
                <span className="field-label">AI check</span>
                <AiChip ai={editingTrack.ai} />
                <span className="ai-panel-spacer" />
                <button
                  type="button"
                  className="btn-ghost ai-check"
                  disabled={Boolean(aiScanning) || Boolean(busy) || aiChecked}
                  onClick={() => void checkTrackAi(editingTrack.id)}
                >
                  {aiScanning === editingTrack.id
                    ? `Checking ${Math.round(aiProgress * 100)}%`
                    : editingTrack.ai?.verdict === 'short'
                      ? 'Too short'
                      : aiChecked
                        ? 'Checked'
                        : 'Check AI'}
                </button>
              </div>
              {editingTrack.ai ? (
                <p className="ai-note">
                  {describeVerdict(editingTrack.ai)}
                  {editingTrack.ai.hints.length > 0
                    ? ` · Tagged ${editingTrack.ai.hints.join(', ')}`
                    : ''}
                  <InfoTip
                    label="AI detection"
                    text="Runs locally on the first five minutes. It looks for spectral artifacts from Suno/Udio-class generators, can be wrong on heavily processed or acoustic music, and is an estimate — never proof."
                  />
                </p>
              ) : (
                <p className="ai-note">
                  Checks the first five minutes locally. Nothing is uploaded.
                </p>
              )}
            </div>
          </>
        ) : (
          <p className="hint">Add a track to edit its title and artist.</p>
        )}
      </section>

      <YouTubeTools />
    </aside>
  )
}
