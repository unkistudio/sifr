import ReactDOM from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles.css'
import App from './App'

const container = document.getElementById('root')
if (container) {
  ReactDOM.createRoot(container).render(<App />)
}
