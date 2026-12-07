import {
  app,
  BrowserWindow,
  ClipboardItem,
  Menu,
  clipboard,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell
} from 'electron'
import { promises as fs } from 'node:fs'
import type { FileHandle } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  LOGO_EXTENSIONS,
  MAX_PROJECT_BYTES,
  PROJECT_EXTENSION,
  type ExportSinkInfo,
  type FfmpegInfo,
  type PickedFile,
  type ProjectFile,
  type TranscodeProgress
} from '../shared/api'
import appIcon from '../../build/icon.png?asset'

const isDev = !app.isPackaged

app.setName('Sifr Visualiser')

/** Paths the user explicitly picked, so the renderer cannot read arbitrary files. */
const readable = new Set<string>()
const writable = new Set<string>()

type Sink = { handle: FileHandle; path: string; size: number }
const sinks = new Map<string, Sink>()
let sinkSeq = 0

const tempDirs = new Set<string>()
const transcodes = new Map<string, ChildProcess>()
let ffmpegProbe: Promise<FfmpegInfo> | null = null

const NO_FFMPEG: FfmpegInfo = {
  available: false,
  hasH264: false,
  hasAac: false,
  version: null,
  platform: process.platform
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1600,
    height: 1000,
    minWidth: 1360,
    minHeight: 860,
    show: false,
    title: 'Sifr Visualiser',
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

function defaultPictureDirectory(): string {
  try {
    return app.getPath('pictures')
  } catch {
    return app.getPath('home')
  }
}

function defaultProjectDirectory(): string {
  try {
    return app.getPath('documents')
  } catch {
    return app.getPath('home')
  }
}

function findProjectPath(args: string[]): string | null {
  let found: string | null = null
  for (const arg of args) {
    if (arg.startsWith('-')) continue
    if (extname(arg).toLowerCase() === `.${PROJECT_EXTENSION}`) found = arg
  }
  return found
}

async function readProjectFile(path: string): Promise<ProjectFile> {
  const info = await fs.stat(path)
  if (!info.isFile()) throw new Error('That is not a Sifr Visualiser project file.')
  if (info.size > MAX_PROJECT_BYTES) {
    throw new Error('That project is larger than 1.5 GB.')
  }
  const buffer = await fs.readFile(path)
  return {
    path,
    name: basename(path),
    size: info.size,
    bytes: new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  }
}

/** .sfr paths can arrive before the renderer is listening, so keep them queued. */
let launchProjectPath = findProjectPath(process.argv.slice(1))
const pendingProjectPaths: string[] = []

function deliverProject(path: string): void {
  void readProjectFile(path)
    .then((file) => {
      const [window] = BrowserWindow.getAllWindows()
      if (!window || window.isDestroyed()) {
        pendingProjectPaths.push(path)
        return
      }
      const send = (): void => {
        if (!window.isDestroyed()) window.webContents.send('project:open', file)
      }
      if (window.webContents.isLoadingMainFrame()) {
        window.webContents.once('did-finish-load', send)
      } else {
        send()
      }
    })
    .catch((error) => {
      dialog.showErrorBox(
        'Could not open that project',
        error instanceof Error ? error.message : String(error)
      )
    })
}

function probeFfmpeg(): Promise<FfmpegInfo> {
  if (process.platform !== 'linux') return Promise.resolve(NO_FFMPEG)
  if (ffmpegProbe) return ffmpegProbe

  ffmpegProbe = new Promise((resolve) => {
    execFile(
      'ffmpeg',
      ['-hide_banner', '-encoders'],
      { timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error) {
          ffmpegProbe = null
          resolve(NO_FFMPEG)
          return
        }
        const hasH264 = /^\s*V\S*\s+libx264\b/m.test(stdout)
        const hasAac = /^\s*A\S*\s+aac\b/m.test(stdout)
        const info: FfmpegInfo = {
          available: hasH264 && hasAac,
          hasH264,
          hasAac,
          version: null,
          platform: process.platform
        }
        if (!info.available) ffmpegProbe = null
        resolve(info)
      }
    )
  })
  return ffmpegProbe
}

async function cleanupTemp(path: string): Promise<void> {
  const dir = dirname(path)
  if (!tempDirs.delete(dir)) return
  await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
}

async function cleanupAllTemps(): Promise<void> {
  const dirs = [...tempDirs]
  tempDirs.clear()
  await Promise.all(dirs.map((dir) => fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)))
}

async function createTempExportPath(extension: string): Promise<string> {
  const ext = extension.replace(/[^a-z0-9]/gi, '').toLowerCase()
  if (ext !== 'webm' && ext !== 'mp4') throw new Error('Unsupported temporary export format.')

  const dir = await fs.mkdtemp(join(app.getPath('temp'), 'sifr-'))
  tempDirs.add(dir)
  const path = join(dir, `intermediate.${ext}`)
  writable.add(path)
  return path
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
  ipcMain.handle('dialog:audio', async (_event, multiple: boolean): Promise<PickedFile[]> => {
    const properties: Array<'openFile' | 'multiSelections'> = ['openFile']
    if (multiple) properties.push('multiSelections')
    const result = await dialog.showOpenDialog({
      title: multiple ? 'Add tracks' : 'Choose a track',
      properties,
      filters: [{ name: 'Audio', extensions: [...AUDIO_EXTENSIONS] }]
    })
    if (result.canceled || result.filePaths.length === 0) return []
    const picked: PickedFile[] = []
    for (const filePath of result.filePaths) {
      const file = await statFile(filePath)
      readable.add(file.path)
      picked.push(file)
    }
    return picked
  })

  ipcMain.handle('dialog:image', () => pickImage('Choose a background image', IMAGE_EXTENSIONS))
  ipcMain.handle('dialog:logo', () => pickImage('Choose a logo', LOGO_EXTENSIONS))

  ipcMain.handle('fs:read', async (_event, path: string): Promise<Uint8Array> => {
    if (!readable.has(path)) throw new Error('That file was not opened through Sifr Visualiser.')
    const buffer = await fs.readFile(path)
    return new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  })

  ipcMain.handle(
    'dialog:save',
    async (_event, defaultName: string, containers: string[]): Promise<string | null> => {
      const allowed = containers.filter(
        (container): container is 'mp4' | 'webm' => container === 'mp4' || container === 'webm'
      )
      if (allowed.length === 0) throw new Error('No export format is available.')

      const result = await dialog.showSaveDialog({
        title: 'Export video',
        defaultPath: join(defaultExportDirectory(), defaultName),
        filters: allowed.map((container) => ({
          name: container === 'mp4' ? 'MP4 video' : 'WebM video',
          extensions: [container]
        }))
      })
      if (result.canceled || !result.filePath) return null

      let filePath = result.filePath
      const extension = extname(filePath).slice(1).toLowerCase()
      if (!allowed.some((container) => container === extension)) {
        const fallback = allowed[0]
        filePath = extension
          ? `${filePath.slice(0, -(extension.length + 1))}.${fallback}`
          : `${filePath}.${fallback}`
      }

      writable.add(filePath)
      // The encoder fallback may switch container, so allow the sibling extension too.
      const stem = filePath.replace(/\.(mp4|webm)$/i, '')
      for (const container of allowed) writable.add(`${stem}.${container}`)
      return filePath
    }
  )

  ipcMain.handle('export:begin', async (_event, path: string): Promise<{ id: string }> => {
    if (!writable.has(path)) throw new Error('That destination was not chosen through Sifr Visualiser.')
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
    await cleanupTemp(sink.path)
  })

  ipcMain.handle('temp:create', (_event, extension: string) => createTempExportPath(extension))

  ipcMain.handle('ffmpeg:info', () => probeFfmpeg())

  ipcMain.handle('ffmpeg:cancel', async (_event, jobId: string): Promise<void> => {
    const child = transcodes.get(jobId)
    if (!child) return
    child.kill('SIGTERM')
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL')
    }, 1500)
    timer.unref()
  })

  ipcMain.handle(
    'ffmpeg:transcode',
    async (
      event,
      inputPath: string,
      outputPath: string,
      duration: number,
      jobId: string
    ): Promise<{ path: string; size: number }> => {
      if (!tempDirs.has(dirname(inputPath))) {
        throw new Error('That temporary export was not created by Sifr Visualiser.')
      }
      if (!writable.has(outputPath)) {
        throw new Error('That destination was not chosen through Sifr Visualiser.')
      }
      if (transcodes.has(jobId)) throw new Error('That transcode is already running.')

      const ffmpeg = await probeFfmpeg()
      if (!ffmpeg.available) {
        await cleanupTemp(inputPath)
        throw new Error('FFmpeg with libx264 and AAC is not available.')
      }

      const total = Math.max(0.001, duration)
      const args = [
        '-y',
        '-nostdin',
        '-i',
        inputPath,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-profile:v',
        'high',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '18',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        '-nostats',
        '-loglevel',
        'error',
        outputPath
      ]

      return await new Promise((resolve, reject) => {
        const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
        transcodes.set(jobId, child)

        let settled = false
        let stderr = ''
        let stdoutBuffer = ''

        const fail = (message: string): void => {
          if (settled) return
          settled = true
          transcodes.delete(jobId)
          void fs.unlink(outputPath).catch(() => undefined)
          void cleanupTemp(inputPath)
          reject(new Error(message))
        }

        child.stdout?.on('data', (chunk: Buffer) => {
          stdoutBuffer += chunk.toString()
          let newline = stdoutBuffer.indexOf('\n')
          while (newline >= 0) {
            const line = stdoutBuffer.slice(0, newline).trim()
            stdoutBuffer = stdoutBuffer.slice(newline + 1)
            if (line.startsWith('out_time_us=')) {
              const micros = Number(line.slice('out_time_us='.length))
              if (Number.isFinite(micros)) {
                const seconds = Math.max(0, micros / 1_000_000)
                const progress: TranscodeProgress = {
                  jobId,
                  seconds,
                  ratio: Math.min(1, seconds / total)
                }
                if (!event.sender.isDestroyed()) event.sender.send('ffmpeg:progress', progress)
              }
            }
            newline = stdoutBuffer.indexOf('\n')
          }
        })

        child.stderr?.on('data', (chunk: Buffer) => {
          stderr += chunk.toString()
          if (stderr.length > 8000) stderr = stderr.slice(-8000)
        })

        child.on('error', (error) => fail(error.message))

        child.on('close', (code) => {
          if (settled) return
          settled = true
          transcodes.delete(jobId)
          if (code === 0) {
            void fs
              .stat(outputPath)
              .then(async (stat) => {
                await cleanupTemp(inputPath)
                resolve({ path: outputPath, size: stat.size })
              })
              .catch(async (error) => {
                await fs.unlink(outputPath).catch(() => undefined)
                await cleanupTemp(inputPath)
                reject(error instanceof Error ? error : new Error('Could not read the exported file.'))
              })
          } else {
            void (async () => {
              const detail = stderr
                .split('\n')
                .map((line) => line.trim())
                .filter(Boolean)
                .slice(-4)
                .join(' ')
                .slice(0, 500)
              await fs.unlink(outputPath).catch(() => undefined)
              await cleanupTemp(inputPath)
              reject(new Error(detail || `FFmpeg exited with code ${code ?? 'unknown'}.`))
            })()
          }
        })
      })
    }
  )

  ipcMain.handle('clipboard:write', (_event, text: string) =>
    clipboard.writeText(String(text))
  )

  ipcMain.handle(
    'thumbnail:save',
    async (_event, bytes: Uint8Array, defaultName: string): Promise<ExportSinkInfo | null> => {
      const result = await dialog.showSaveDialog({
        title: 'Save YouTube thumbnail',
        defaultPath: join(defaultPictureDirectory(), defaultName),
        filters: [{ name: 'JPEG image', extensions: ['jpg', 'jpeg'] }]
      })
      if (result.canceled || !result.filePath) return null

      let filePath = result.filePath
      const extension = extname(filePath).toLowerCase()
      if (extension !== '.jpg' && extension !== '.jpeg') {
        filePath = extension
          ? `${filePath.slice(0, -extension.length)}.jpg`
          : `${filePath}.jpg`
      }

      const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      await fs.writeFile(filePath, buffer)
      const info = await fs.stat(filePath)
      return { path: filePath, size: info.size }
    }
  )

  ipcMain.handle('thumbnail:copy', async (_event, bytes: Uint8Array): Promise<void> => {
    const image = nativeImage.createFromBuffer(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    )
    const png = new Uint8Array(image.toPNG())
    const item = new ClipboardItem({
      'image/png': new Blob([png], { type: 'image/png' })
    })
    await clipboard.write([item])
  })

  ipcMain.handle(
    'project:save',
    async (_event, bytes: Uint8Array, defaultName: string): Promise<ExportSinkInfo | null> => {
      const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      if (buffer.length === 0) throw new Error('The project is empty.')
      if (buffer.length > MAX_PROJECT_BYTES) {
        throw new Error('That project is larger than 1.5 GB.')
      }

      const result = await dialog.showSaveDialog({
        title: 'Save Sifr Visualiser project',
        defaultPath: join(defaultProjectDirectory(), defaultName),
        filters: [{ name: 'Sifr Visualiser project', extensions: [PROJECT_EXTENSION] }]
      })
      if (result.canceled || !result.filePath) return null

      let filePath = result.filePath
      const extension = extname(filePath)
      if (extension.toLowerCase() !== `.${PROJECT_EXTENSION}`) {
        filePath = extension
          ? `${filePath.slice(0, -extension.length)}.${PROJECT_EXTENSION}`
          : `${filePath}.${PROJECT_EXTENSION}`
      }

      await fs.writeFile(filePath, buffer)
      const info = await fs.stat(filePath)
      return { path: filePath, size: info.size }
    }
  )

  ipcMain.handle('project:open', async (): Promise<ProjectFile | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Open Sifr Visualiser project',
      properties: ['openFile'],
      filters: [{ name: 'Sifr Visualiser project', extensions: [PROJECT_EXTENSION] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return await readProjectFile(result.filePaths[0])
  })

  ipcMain.handle('project:take', async (): Promise<ProjectFile | null> => {
    const path = launchProjectPath ?? pendingProjectPaths.shift() ?? null
    launchProjectPath = null
    if (!path) return null
    return await readProjectFile(path)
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
  app.on('second-instance', (_event, argv) => {
    const [window] = BrowserWindow.getAllWindows()
    if (window) {
      if (window.isMinimized()) window.restore()
      window.focus()
    }
    const projectPath = findProjectPath(argv)
    if (projectPath) deliverProject(projectPath)
  })

  app.on('open-file', (event, path) => {
    event.preventDefault()
    deliverProject(path)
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
    for (const child of transcodes.values()) child.kill('SIGTERM')
    void closeAllSinks()
    void cleanupAllTemps()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
