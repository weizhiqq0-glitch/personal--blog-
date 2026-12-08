import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import {SceneProvider} from './SceneProvider.jsx'
import './Beautify.css'
import './Journal.css'
import './CosmicJournal.css'
import './UnifiedUI.css'
import './SceneCycle.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SceneProvider><App /></SceneProvider>
  </StrictMode>,
)

import './IntegratedScene.css';
