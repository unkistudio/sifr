export type LogoPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export type Logo = {
  bitmap: ImageBitmap
  width: number
  height: number
  name: string
  /** Small transparent data URL used for the UI thumbnail. */
  thumb: string
  /** Original encoded bytes, so the logo can be written into a project file. */
  source: Uint8Array
}

const MAX_EDGE = 1200

export async function loadLogo(bytes: ArrayBuffer, name: string): Promise<Logo> {
  const encoded = new Uint8Array(bytes)
  const source = await createImageBitmap(new Blob([bytes]))
  try {
    if (source.width === 0 || source.height === 0) throw new Error('That image is empty.')

    const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height))
    const width = Math.max(1, Math.round(source.width * scale))
    const height = Math.max(1, Math.round(source.height * scale))

    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas 2D is unavailable.')
    context.imageSmoothingEnabled = true
    context.imageSmoothingQuality = 'high'
    context.drawImage(source, 0, 0, width, height)

    const thumbCanvas = document.createElement('canvas')
    thumbCanvas.width = 96
    thumbCanvas.height = 96
    const thumbContext = thumbCanvas.getContext('2d')
    let thumb = ''
    if (thumbContext) {
      const thumbScale = Math.min(96 / width, 96 / height)
      const thumbWidth = Math.max(1, Math.round(width * thumbScale))
      const thumbHeight = Math.max(1, Math.round(height * thumbScale))
      thumbContext.imageSmoothingQuality = 'high'
      thumbContext.drawImage(
        canvas,
        (96 - thumbWidth) / 2,
        (96 - thumbHeight) / 2,
        thumbWidth,
        thumbHeight
      )
      thumb = thumbCanvas.toDataURL('image/png')
    }

    return { bitmap: canvas.transferToImageBitmap(), width, height, name, thumb, source: encoded }
  } finally {
    source.close()
  }
}
