export type PickedFile = {
  path: string
  name: string
  size: number
}

export type ExportSinkInfo = {
  path: string
  size: number
}

export type RuntimeInfo = {
  version: string
  electron: string
  chrome: string
  platform: string
}

export type SifrApi = {
  openAudio(): Promise<PickedFile | null>
  openImage(): Promise<PickedFile | null>
  openLogo(): Promise<PickedFile | null>
  readFile(path: string): Promise<Uint8Array>
  chooseExportPath(defaultName: string): Promise<string | null>
  beginExport(path: string): Promise<{ id: string }>
  writeExport(id: string, position: number, data: Uint8Array): Promise<void>
  finishExport(id: string): Promise<ExportSinkInfo>
  abortExport(id: string): Promise<void>
  reveal(path: string): Promise<void>
  info(): Promise<RuntimeInfo>
}

export const AUDIO_EXTENSIONS = [
  'mp3',
  'wav',
  'flac',
  'm4a',
  'aac',
  'ogg',
  'oga',
  'opus',
  'aif',
  'aiff'
] as const

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'bmp'] as const

/** Logos are limited to formats that support transparency. */
export const LOGO_EXTENSIONS = ['png', 'webp', 'avif'] as const

export const MAX_AUDIO_BYTES = 600 * 1024 * 1024
export const MAX_IMAGE_BYTES = 80 * 1024 * 1024
export const MAX_LOGO_BYTES = 20 * 1024 * 1024
