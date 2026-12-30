// Protector de pantalla de NEXA (Rober, 30/12/2026): tras 10 minutos sin tocar el ERP sale su vídeo a pantalla
// completa y se quita con el ratón, el teclado o el dedo. No cierra la sesión: de eso se ocupa CierreInactividad,
// cuyo aviso sale por encima (z-400). El vídeo se pinta en un lienzo, sin ponerlo en la página, para que el
// navegador no lo tome por una película y le impida al ordenador suspenderse.

import { useEffect, useRef, useState } from 'react'
import { getConversacion } from '../../nexa/conversacion'

const MINUTOS = 10
const EVENTOS = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'] as const

export function ProtectorNexa({ minutos = MINUTOS }: { minutos?: number }) {
  const [activo, setActivo] = useState(false)

  useEffect(() => {
    if (activo) return
    let ultima = Date.now()
    const actividad = () => {
      ultima = Date.now()
    }
    for (const ev of EVENTOS) window.addEventListener(ev, actividad, { passive: true, capture: true })
    const reloj = window.setInterval(() => {
      // Con NEXA trabajando no salta: se está esperando su respuesta.
      if (Date.now() - ultima >= minutos * 60000 && !document.hidden && !getConversacion().pensando) setActivo(true)
    }, 1000)
    return () => {
      for (const ev of EVENTOS) window.removeEventListener(ev, actividad, { capture: true })
      window.clearInterval(reloj)
    }
  }, [activo, minutos])

  return activo ? <Pantalla onQuitar={() => setActivo(false)} /> : null
}

function Pantalla({ onQuitar }: { onQuitar: () => void }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const quitar = useRef(onQuitar)
  useEffect(() => {
    quitar.current = onQuitar
  }, [onQuitar])

  useEffect(() => {
    let origen: { x: number; y: number } | null = null
    const raton = (e: MouseEvent) => {
      // El navegador manda un «movimiento» al aparecer algo bajo el puntero quieto: solo cuenta si se mueve de verdad.
      if (!origen) origen = { x: e.clientX, y: e.clientY }
      else if (Math.hypot(e.clientX - origen.x, e.clientY - origen.y) > 6) quitar.current()
    }
    const tecla = (e: KeyboardEvent) => {
      // La tecla que lo despierta no debe hacer nada en la pantalla de debajo.
      e.preventDefault()
      e.stopImmediatePropagation()
      window.dispatchEvent(new Event('mousemove')) // cuenta como uso para el cierre por inactividad
      quitar.current()
    }
    window.addEventListener('mousemove', raton)
    window.addEventListener('keydown', tecla, { capture: true })
    return () => {
      window.removeEventListener('mousemove', raton)
      window.removeEventListener('keydown', tecla, { capture: true })
    }
  }, [])

  useEffect(() => {
    const c = lienzo.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    const base = `${import.meta.env.BASE_URL}nexa/`
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const img = new Image()
      img.onload = () => ctx.drawImage(img, 0, 0, c.width, c.height)
      img.src = `${base}nexa-panel.webp`
      return () => {
        img.onload = null
      }
    }
    const v = document.createElement('video')
    v.muted = true
    v.loop = true
    v.playsInline = true
    v.src = `${base}nexa-protector.mp4`
    void v.play().catch(() => {})
    let cuadro = 0
    let tiempo = -1
    const pintar = () => {
      if (v.readyState >= 2 && v.currentTime !== tiempo) {
        tiempo = v.currentTime
        ctx.drawImage(v, 0, 0, c.width, c.height)
      }
      cuadro = requestAnimationFrame(pintar)
    }
    pintar()
    return () => {
      cancelAnimationFrame(cuadro)
      v.pause()
      v.removeAttribute('src')
      v.load()
    }
  }, [])

  return (
    <div data-nexa="protector" className="fixed inset-0 z-[390] cursor-none bg-[#000212]" onClick={onQuitar} aria-label="Protector de pantalla de NEXA">
      <canvas ref={lienzo} width={1920} height={1080} className="h-full w-full object-contain" />
    </div>
  )
}
