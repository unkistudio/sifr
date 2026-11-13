import { contextBridge, ipcRenderer } from 'electron'
import type { SifrApi, TranscodeProgress } from '../shared/api'

let progressSeq = 0
const progressListeners = new Map<number, (progress: TranscodeProgress) => void>()

ipcRenderer.on('ffmpeg:progress', (_event, progress: TranscodeProgress) => {
  for (const listener of progressListeners.values()) listener(progress)
})

const api: SifrApi = {
  openAudio: (multiple) => ipcRenderer.invoke('dialog:audio', multiple),
  openImage: () => ipcRenderer.invoke('dialog:image'),
  openLogo: () => ipcRenderer.invoke('dialog:logo'),
  readFile: (path) => ipcRenderer.invoke('fs:read', path),
  chooseExportPath: (defaultName, containers) =>
    ipcRenderer.invoke('dialog:save', defaultName, containers),
  beginExport: (path) => ipcRenderer.invoke('export:begin', path),
  writeExport: (id, position, data) => ipcRenderer.invoke('export:write', id, position, data),
  finishExport: (id) => ipcRenderer.invoke('export:finish', id),
  abortExport: (id) => ipcRenderer.invoke('export:abort', id),
  ffmpegInfo: () => ipcRenderer.invoke('ffmpeg:info'),
  createTempExportPath: (extension) => ipcRenderer.invoke('temp:create', extension),
  transcodeToMp4: (inputPath, outputPath, duration, jobId) =>
    ipcRenderer.invoke('ffmpeg:transcode', inputPath, outputPath, duration, jobId),
  cancelTranscode: (jobId) => ipcRenderer.invoke('ffmpeg:cancel', jobId),
  onTranscodeProgress: (callback) => {
    const id = ++progressSeq
    progressListeners.set(id, callback)
    return id
  },
  offTranscodeProgress: (id) => {
    progressListeners.delete(id)
  },
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  saveThumbnail: (bytes, defaultName) =>
    ipcRenderer.invoke('thumbnail:save', bytes, defaultName),
  copyImage: (bytes) => ipcRenderer.invoke('thumbnail:copy', bytes),
  reveal: (path) => ipcRenderer.invoke('shell:reveal', path),
  info: () => ipcRenderer.invoke('app:info')
}

contextBridge.exposeInMainWorld('sifr', api)
