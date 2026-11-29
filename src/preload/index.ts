import { contextBridge, ipcRenderer } from 'electron'
import type { ProjectFile, SifrApi, TranscodeProgress } from '../shared/api'

let progressSeq = 0
const progressListeners = new Map<number, (progress: TranscodeProgress) => void>()

let projectSeq = 0
const projectListeners = new Map<number, (file: ProjectFile) => void>()
const pendingProjects: ProjectFile[] = []

ipcRenderer.on('ffmpeg:progress', (_event, progress: TranscodeProgress) => {
  for (const listener of progressListeners.values()) listener(progress)
})

ipcRenderer.on('project:open', (_event, file: ProjectFile) => {
  // A launch file can arrive before React has mounted and subscribed.
  if (projectListeners.size === 0) {
    pendingProjects.push(file)
    return
  }
  for (const listener of projectListeners.values()) listener(file)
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
  saveProject: (bytes, defaultName) =>
    ipcRenderer.invoke('project:save', bytes, defaultName),
  openProject: () => ipcRenderer.invoke('project:open'),
  takeInitialProject: () => ipcRenderer.invoke('project:take'),
  onOpenProject: (callback) => {
    const id = ++projectSeq
    projectListeners.set(id, callback)
    while (pendingProjects.length > 0) {
      const file = pendingProjects.shift()
      if (file) callback(file)
    }
    return id
  },
  offOpenProject: (id) => {
    projectListeners.delete(id)
  },
  reveal: (path) => ipcRenderer.invoke('shell:reveal', path),
  info: () => ipcRenderer.invoke('app:info')
}

contextBridge.exposeInMainWorld('sifr', api)
