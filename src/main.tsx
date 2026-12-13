import { createRoot } from 'react-dom/client'
import '@fontsource/cinzel/latin-600.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import App from './app/App'
import './app/style.css'
import './app/responsive.css'

const root = createRoot(document.getElementById('root')!)
root.render(<App />)

// A permanent navigation also needs to tear down GPU resources, workers and
// the physics world. Keep the live components when entering the back/forward cache.
window.addEventListener('pagehide', event => {
  if (!event.persisted) root.unmount()
})
