import { contextBridge, ipcRenderer } from 'electron'
import type { SifrApi } from '../shared/api'

const api: SifrApi = {
  openAudio: () => ipcRenderer.invoke('dialog:audio'),
  openImage: () => ipcRenderer.invoke('dialog:image'),
  openLogo: () => ipcRenderer.invoke('dialog:logo'),
  readFile: (path) => ipcRenderer.invoke('fs:read', path),
  chooseExportPath: (defaultName) => ipcRenderer.invoke('dialog:save', defaultName),
  beginExport: (path) => ipcRenderer.invoke('export:begin', path),
  writeExport: (id, position, data) => ipcRenderer.invoke('export:write', id, position, data),
  finishExport: (id) => ipcRenderer.invoke('export:finish', id),
  abortExport: (id) => ipcRenderer.invoke('export:abort', id),
  reveal: (path) => ipcRenderer.invoke('shell:reveal', path),
  info: () => ipcRenderer.invoke('app:info')
}

contextBridge.exposeInMainWorld('sifr', api)
