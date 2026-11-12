import { useEffect } from 'react'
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

  // Electron will happily navigate to a dropped file without this.
  useEffect(() => {
    const prevent = (event: Event): void => {
      event.preventDefault()
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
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
