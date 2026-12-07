import { useSifr } from '../store'
import { readPickedFile } from '../lib/files'
import { DropZone } from './DropZone'
import { ImageIcon } from './Icons'

export function MediaSection(): React.JSX.Element {
  const artwork = useSifr((state) => state.artwork)
  const logo = useSifr((state) => state.logo)
  const loadImage = useSifr((state) => state.loadImage)
  const loadLogo = useSifr((state) => state.loadLogo)
  const clearLogo = useSifr((state) => state.clearLogo)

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
    <section className="media-section">
      <div className="section-title">Background &amp; logo</div>
      <div className="media-stack">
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
        <div className="media-row">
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
          {logo && (
            <button
              type="button"
              className="media-remove"
              aria-label="Remove logo"
              onClick={clearLogo}
            >
              ×
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
