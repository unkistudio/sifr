import { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } from 'electron'
import { promises as fs } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { basename, join } from 'node:path'
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  LOGO_EXTENSIONS,
  type PickedFile
} from '../shared/api'
import appIcon from '../../build/icon.png?asset'

const isDev = !app.isPackaged

/** Paths the user explicitly picked, so the renderer cannot read arbitrary files. */
const readable = new Set<string>()
const writable = new Set<string>()

type Sink = { handle: FileHandle; path: string; size: number }
const sinks = new Map<string, Sink>()
let sinkSeq = 0

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1360,
    minHeight: 860,
    show: false,
    title: 'Sifr',
    icon: process.platform === 'linux' ? appIcon : undefined,
    backgroundColor: '#08080a',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false
    }
  })

  window.once('ready-to-show', () => window.show())

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    event.preventDefault()
  })

  if (isDev && process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
    if (process.env.SIFR_DEVTOOLS) window.webContents.openDevTools({ mode: 'detach' })
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function applyContentSecurityPolicy(): void {
  const policy = [
    "default-src 'self' file:",
    "img-src 'self' file: data: blob:",
    "media-src 'self' file: data: blob:",
    "font-src 'self' file: data:",
    "style-src 'self' file: 'unsafe-inline'",
    isDev ? "script-src 'self' file: 'unsafe-inline' 'unsafe-eval'" : "script-src 'self' file:",
    isDev ? "connect-src 'self' file: ws: http://localhost:* blob: data:" : "connect-src 'self' file: blob: data:",
    "worker-src 'self' blob:",
    "object-src 'none'"
  ].join('; ')

  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [policy]
      }
    })
  })
}

async function statFile(path: string): Promise<PickedFile> {
  const info = await fs.stat(path)
  return { path, name: basename(path), size: info.size }
}

/** Some minimal Linux setups have no XDG videos directory, so fall back home. */
function defaultExportDirectory(): string {
  try {
    return app.getPath('videos')
  } catch {
    return app.getPath('home')
  }
}

async function pickImage(
  title: string,
  extensions: readonly string[]
): Promise<PickedFile | null> {
  const result = await dialog.showOpenDialog({
    title,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: [...extensions] }]
  })
  if (result.canceled || result.filePaths.length === 0) return null
  const picked = await statFile(result.filePaths[0])
  readable.add(picked.path)
  return picked
}

function registerIpc(): void {
  ipcMain.handle('dialog:audio', async (): Promise<PickedFile | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Choose a track',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: [...AUDIO_EXTENSIONS] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const picked = await statFile(result.filePaths[0])
    readable.add(picked.path)
    return picked
  })

  ipcMain.handle('dialog:image', () => pickImage('Choose a background image', IMAGE_EXTENSIONS))
  ipcMain.handle('dialog:logo', () => pickImage('Choose a logo', LOGO_EXTENSIONS))

  ipcMain.handle('fs:read', async (_event, path: string): Promise<Uint8Array> => {
    if (!readable.has(path)) throw new Error('That file was not opened through Sifr.')
    const buffer = await fs.readFile(path)
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  })

  ipcMain.handle('dialog:save', async (_event, defaultName: string): Promise<string | null> => {
    const result = await dialog.showSaveDialog({
      title: 'Export video',
      defaultPath: join(defaultExportDirectory(), defaultName),
      filters: [
        { name: 'MP4 video', extensions: ['mp4'] },
        { name: 'WebM video', extensions: ['webm'] }
      ]
    })
    if (result.canceled || !result.filePath) return null
    writable.add(result.filePath)
    // The encoder fallback may switch container, so allow the sibling extension too.
    const stem = result.filePath.replace(/\.(mp4|webm)$/i, '')
    writable.add(`${stem}.mp4`)
    writable.add(`${stem}.webm`)
    return result.filePath
  })

  ipcMain.handle('export:begin', async (_event, path: string): Promise<{ id: string }> => {
    if (!writable.has(path)) throw new Error('That destination was not chosen through Sifr.')
    const handle = await fs.open(path, 'w')
    const id = `sink-${++sinkSeq}`
    sinks.set(id, { handle, path, size: 0 })
    return { id }
  })

  ipcMain.handle(
    'export:write',
    async (_event, id: string, position: number, data: Uint8Array): Promise<void> => {
      const sink = sinks.get(id)
      if (!sink) throw new Error('Export was cancelled.')
      const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
      if (buffer.length === 0) return
      await sink.handle.write(buffer, 0, buffer.length, position)
      sink.size = Math.max(sink.size, position + buffer.length)
    }
  )

  ipcMain.handle('export:finish', async (_event, id: string) => {
    const sink = sinks.get(id)
    if (!sink) throw new Error('Export was cancelled.')
    sinks.delete(id)
    await sink.handle.close()
    await fs.truncate(sink.path, sink.size)
    return { path: sink.path, size: sink.size }
  })

  ipcMain.handle('export:abort', async (_event, id: string): Promise<void> => {
    const sink = sinks.get(id)
    if (!sink) return
    sinks.delete(id)
    try {
      await sink.handle.close()
    } catch {
      /* handle may already be closed */
    }
    try {
      await fs.unlink(sink.path)
    } catch {
      /* destination may not exist yet */
    }
  })

  ipcMain.handle('shell:reveal', async (_event, path: string): Promise<void> => {
    shell.showItemInFolder(path)
  })

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform
  }))
}

async function closeAllSinks(): Promise<void> {
  for (const [id, sink] of sinks) {
    sinks.delete(id)
    try {
      await sink.handle.close()
    } catch {
      /* ignore */
    }
  }
}

const locked = app.requestSingleInstanceLock()
if (!locked) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
  })

  void app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('app.sifr.desktop')
    Menu.setApplicationMenu(null)
    applyContentSecurityPolicy()
    registerIpc()
    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    void closeAllSinks()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
