import { DropZone } from './DropZone'
import { ImageIcon, MusicIcon } from './Icons'
import { useSifr } from '../store'
import { formatClock } from '../lib/format'

async function readPickedFile(path: string): Promise<ArrayBuffer> {
  const bytes = await window.sifr.readFile(path)
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function SourceRail(): React.JSX.Element {
  const track = useSifr((state) => state.track)
  const artwork = useSifr((state) => state.artwork)
  const logo = useSifr((state) => state.logo)
  const title = useSifr((state) => state.title)
  const artist = useSifr((state) => state.artist)
  const setTitle = useSifr((state) => state.setTitle)
  const setArtist = useSifr((state) => state.setArtist)
  const loadAudio = useSifr((state) => state.loadAudio)
  const loadImage = useSifr((state) => state.loadImage)
  const loadLogo = useSifr((state) => state.loadLogo)
  const clearLogo = useSifr((state) => state.clearLogo)

  const pickAudio = async (): Promise<void> => {
    const picked = await window.sifr.openAudio()
    if (!picked) return
    await loadAudio(await readPickedFile(picked.path), picked.name)
  }

  const pickImage = async (): Promise<void> => {
    const picked = await window.sifr.openImage()
    if (!picked) return
    await loadImage(await readPickedFile(picked.path), picked.name)
  }

  const dropAudio = async (file: File): Promise<void> => {
    await loadAudio(await file.arrayBuffer(), file.name)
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
        <div className="section-title">Track</div>
        <DropZone
          kind="audio"
          title={track ? track.name : 'Drop an audio file'}
          meta={
            track
              ? `${formatClock(track.duration)} · ${(track.sampleRate / 1000).toFixed(1)} kHz · ${track.channels === 1 ? 'mono' : 'stereo'}`
              : 'MP3, WAV, FLAC, M4A, OGG'
          }
          filled={Boolean(track)}
          glyph={<MusicIcon />}
          onPick={() => void pickAudio()}
          onFile={(file) => void dropAudio(file)}
        />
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
        <label className="field">
          <span className="field-label">Title</span>
          <input
            className="field-input"
            value={title}
            placeholder="Song title"
            onChange={(event) => setTitle(event.target.value)}
            spellCheck={false}
          />
        </label>
        <label className="field">
          <span className="field-label">Artist</span>
          <input
            className="field-input"
            value={artist}
            placeholder="Artist"
            onChange={(event) => setArtist(event.target.value)}
            spellCheck={false}
          />
        </label>
        <p className="hint">
          Read from the file&apos;s tags where available. Everything stays on this machine.
        </p>
      </section>
    </aside>
  )
}
