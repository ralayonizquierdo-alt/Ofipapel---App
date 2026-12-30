import { useEffect, useRef, useState } from 'react'
import { getNexaState, onNexaLevel, onNexaState, type EstadoNexa } from './estado'

/** Cuánto se acelera la cara según lo que hace NEXA. */
const RITMO: Record<EstadoNexa, number> = { idle: 1, listening: 1.15, thinking: 1.8, speaking: 1.35, alert: 0.6 }
/** Brillo de base: habla y escucha más viva que en reposo. */
const BRILLO: Record<EstadoNexa, number> = { idle: 1, listening: 1.12, thinking: 1.05, speaking: 1.15, alert: 0.8 }

/**
 * Cara de NEXA en vídeo (Rober, 30/12/2026; antes era una nube de puntos). `pieza`: «boton» (cuadrada y ligera) o
 * «panel» (apaisada). Con `viva` sigue el estado y la voz de NEXA. Quien tiene las animaciones apagadas ve la imagen fija.
 */
export function NexaVideo({ pieza, viva = false, className = '' }: { pieza: 'boton' | 'panel'; viva?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [quieta] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const base = `${import.meta.env.BASE_URL}nexa/nexa-${pieza}`

  useEffect(() => {
    const v = ref.current
    if (!v || !viva) return
    let estado = getNexaState()
    let nivel = 0
    const pintar = () => {
      v.style.filter = `brightness(${(BRILLO[estado] + nivel * 0.5).toFixed(2)})${estado === 'alert' ? ' saturate(0.5)' : ''}`
      v.style.transform = `scale(${(1 + nivel * 0.03).toFixed(3)})`
    }
    const poner = (e: EstadoNexa) => {
      estado = e
      v.playbackRate = RITMO[e]
      pintar()
    }
    poner(estado)
    const quitarEstado = onNexaState(poner)
    const quitarNivel = onNexaLevel((n) => {
      nivel = n ?? 0
      pintar()
    })
    return () => {
      quitarEstado()
      quitarNivel()
    }
  }, [viva])

  const clase = `pointer-events-none object-cover ${className}`
  if (quieta) return <img src={`${base}.webp`} alt="" className={clase} />
  return (
    <video
      ref={ref}
      src={`${base}.mp4`}
      poster={`${base}.webp`}
      autoPlay
      loop
      muted
      playsInline
      disablePictureInPicture
      aria-hidden
      tabIndex={-1}
      className={`${clase} transition-[filter,transform] duration-150`}
    />
  )
}
