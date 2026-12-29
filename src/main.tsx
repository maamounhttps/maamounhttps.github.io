import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { prepareInstall } from './lib/install'
import './styles/tokens.css'
import './styles/global.css'

const root = document.getElementById('root')
if (!root) throw new Error('index.html must contain <div id="root">')

prepareInstall()

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
