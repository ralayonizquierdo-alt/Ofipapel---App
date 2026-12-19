import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { RepartoApp } from './RepartoApp'

// Entrada propia de la app de los repartidores (repartidor.html): sin el resto del ERP, para que el móvil descargue lo justo.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RepartoApp />
  </StrictMode>,
)
