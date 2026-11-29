import { useEffect } from 'react'
import type { ProjectFile } from '../../shared/api'
import { PreviewStage } from './components/PreviewStage'
import { SourceRail } from './components/SourceRail'
import { StyleRail } from './components/StyleRail'
import { TopBar } from './components/TopBar'
import { Dock } from './components/Dock'
import { Toasts } from './components/Toasts'
import { ensureFonts } from './core/render/overlay'
import { useSifr } from './store'

export default function App(): React.JSX.Element {
  useEffect(() => {
    void ensureFonts()
  }, [])

  useEffect(() => {
    void useSifr.getState().refreshPlan()
  }, [])

  // A project passed on the command line, or opened by the file association later.
  useEffect(() => {
    let disposed = false
    const open = (file: ProjectFile): void => {
      void useSifr.getState().loadProject(file)
    }
    const id = window.sifr.onOpenProject(open)
    void window.sifr
      .takeInitialProject()
      .then((file) => {
        if (file && !disposed) open(file)
      })
      .catch((error: unknown) => {
        useSifr.setState({
          error: `Could not read that project. ${error instanceof Error ? error.message : String(error)}`
        })
      })
    return () => {
      disposed = true
      window.sifr.offOpenProject(id)
    }
  }, [])

  useEffect(() => {
    const handler = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      const key = event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        void useSifr.getState().saveProject()
      } else if (key === 'o') {
        event.preventDefault()
        void useSifr.getState().openProject()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  // Electron will happily navigate to a dropped file without this.
  useEffect(() => {
    const prevent = (event: Event): void => {
      event.preventDefault()
    }
    const drop = (event: DragEvent): void => {
      event.preventDefault()
      const file = event.dataTransfer?.files?.[0]
      if (!file || !/\.sfr$/i.test(file.name)) return
      void file
        .arrayBuffer()
        .then((buffer) => {
          const bytes = new Uint8Array(buffer)
          void useSifr.getState().loadProject({
            path: (file as File & { path?: string }).path ?? '',
            name: file.name,
            size: bytes.byteLength,
            bytes
          })
        })
        .catch((error: unknown) => {
          useSifr.setState({
            error: `Could not read that project. ${error instanceof Error ? error.message : String(error)}`
          })
        })
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const accent = useSifr((state) => state.artwork?.palette.accentHex)

  useEffect(() => {
    document.documentElement.style.setProperty('--tint', accent ?? '#d8cfc0')
  }, [accent])

  return (
    <div className="app">
      <TopBar />
      <main className="workspace">
        <SourceRail />
        <PreviewStage />
        <StyleRail />
      </main>
      <Dock />
      <Toasts />
    </div>
  )
}
