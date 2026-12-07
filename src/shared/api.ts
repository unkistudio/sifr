export type PickedFile = {
  path: string
  name: string
  size: number
}

export type ExportSinkInfo = {
  path: string
  size: number
}

export type ProjectFile = {
  path: string
  name: string
  size: number
  bytes: Uint8Array
}

export type RuntimeInfo = {
  version: string
  electron: string
  chrome: string
  platform: string
}

export type FfmpegInfo = {
  available: boolean
  hasH264: boolean
  hasAac: boolean
  version: string | null
  platform: string
}

export type TranscodeProgress = {
  jobId: string
  ratio: number
  seconds: number
}

export type SifrApi = {
  openAudio(multiple?: boolean): Promise<PickedFile[]>
  openImage(): Promise<PickedFile | null>
  openLogo(): Promise<PickedFile | null>
  readFile(path: string): Promise<Uint8Array>
  chooseExportPath(defaultName: string, containers: string[]): Promise<string | null>
  beginExport(path: string): Promise<{ id: string }>
  writeExport(id: string, position: number, data: Uint8Array): Promise<void>
  finishExport(id: string): Promise<ExportSinkInfo>
  abortExport(id: string): Promise<void>
  ffmpegInfo(): Promise<FfmpegInfo>
  createTempExportPath(extension: string): Promise<string>
  transcodeToMp4(
    inputPath: string,
    outputPath: string,
    duration: number,
    jobId: string
  ): Promise<ExportSinkInfo>
  cancelTranscode(jobId: string): Promise<void>
  onTranscodeProgress(callback: (progress: TranscodeProgress) => void): number
  offTranscodeProgress(id: number): void
  copyText(text: string): Promise<void>
  saveThumbnail(bytes: Uint8Array, defaultName: string): Promise<ExportSinkInfo | null>
  copyImage(bytes: Uint8Array): Promise<void>
  saveProject(bytes: Uint8Array, defaultName: string): Promise<ExportSinkInfo | null>
  openProject(): Promise<ProjectFile | null>
  takeInitialProject(): Promise<ProjectFile | null>
  onOpenProject(callback: (file: ProjectFile) => void): number
  offOpenProject(id: number): void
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

/** Sifr Visualiser project files are self-contained, so they can grow to the size of the media. */
export const PROJECT_EXTENSION = 'sfr'
export const MAX_PROJECT_BYTES = 1536 * 1024 * 1024
