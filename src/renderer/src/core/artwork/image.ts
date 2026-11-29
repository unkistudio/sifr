import { extractPalette, type Palette } from './palette'

export type Artwork = {
  bitmap: ImageBitmap
  palette: Palette
  width: number
  height: number
  /** Small data URL used for the UI thumbnail. */
  thumb: string
  name: string
  /** Original encoded bytes, so the artwork can be written into a project file. */
  source: Uint8Array
}

const MAX_EDGE = 1600

export async function loadArtwork(bytes: ArrayBuffer, name: string): Promise<Artwork> {
  const encoded = new Uint8Array(bytes)
  const source = await createImageBitmap(new Blob([bytes]))
  const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))

  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) {
    source.close()
    throw new Error('Canvas 2D is unavailable.')
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, width, height)

  const thumbCanvas = document.createElement('canvas')
  thumbCanvas.width = 96
  thumbCanvas.height = 96
  const thumbContext = thumbCanvas.getContext('2d')
  let thumb = ''
  if (thumbContext) {
    const side = Math.min(width, height)
    thumbContext.imageSmoothingQuality = 'high'
    thumbContext.drawImage(
      canvas,
      (width - side) / 2,
      (height - side) / 2,
      side,
      side,
      0,
      0,
      96,
      96
    )
    thumb = thumbCanvas.toDataURL('image/jpeg', 0.82)
  }

  source.close()

  const bitmap = canvas.transferToImageBitmap()
  const palette = extractPalette(bitmap)
  return { bitmap, palette, width, height, thumb, name, source: encoded }
}
