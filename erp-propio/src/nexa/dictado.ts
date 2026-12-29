// Dictado por voz (Web Speech API, SpeechRecognition) en español de España.
// Mientras escucha, NEXA pasa a 'listening'. El micrófono lo abre SOLO el reconocedor: antes se abría además
// aparte para medir el volumen, y dos a la vez pueden dejar al dictado sin sonido (Rober, 30/12/2026).

import { setNexaState } from './estado'

interface ResultadoReconocimiento {
  isFinal: boolean
  0: { transcript: string }
}
interface EventoReconocimiento {
  resultIndex: number
  results: ArrayLike<ResultadoReconocimiento>
}
interface Reconocedor {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: EventoReconocimiento) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  onaudiostart: (() => void) | null
  onspeechstart: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
type ConstructorReconocedor = new () => Reconocedor

function constructor(): ConstructorReconocedor | null {
  const w = window as unknown as { SpeechRecognition?: ConstructorReconocedor; webkitSpeechRecognition?: ConstructorReconocedor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export const dictadoDisponible = () => typeof window !== 'undefined' && constructor() !== null

const SIN_VOZ = 'No te he oído. Mira que el micrófono no esté silenciado y que sea el elegido en Windows (Configuración → Sonido → Entrada).'
const SIN_ENTENDER = 'Te he oído, pero no he entendido nada. Prueba otra vez, más cerca del micrófono.'
const SIN_PERMISO = 'El navegador tiene bloqueado el micrófono para el ERP. Pulsa el icono a la izquierda de la dirección y permite el micrófono.'
const ERRORES: Record<string, string> = {
  'not-allowed': SIN_PERMISO,
  'service-not-allowed': SIN_PERMISO,
  'audio-capture': 'No se encuentra ningún micrófono en este equipo.',
  network: 'El navegador no puede conectar con su servicio de dictado. Prueba con Chrome.',
  'language-not-supported': 'Este navegador no admite el dictado en español. Prueba con Chrome.',
}

export interface Dictado {
  parar: () => void
}

/**
 * Empieza a escuchar. `alTexto` recibe el texto dictado hasta ahora (final + provisional);
 * `alTerminar` se llama al acabar (por silencio, por `parar()` o por error).
 */
export function empezarDictado(alTexto: (texto: string) => void, alTerminar: (error?: string) => void): Dictado | null {
  const C = constructor()
  if (!C) return null
  const rec = new C()
  rec.lang = 'es-ES'
  rec.continuous = true
  rec.interimResults = true

  let finalTexto = ''
  let terminado = false
  let errorTexto: string | undefined

  let abierto = false
  let oido = false
  let conTexto = false
  let parado = false
  rec.onaudiostart = () => (abierto = true)
  rec.onspeechstart = () => (oido = true)

  setNexaState('listening')
  // Hay navegadores que dicen tener dictado pero no arrancan ni avisan: a los 6 s sin micrófono, se corta.
  const vigia = window.setTimeout(() => {
    if (!abierto && !terminado) {
      errorTexto = 'El navegador no ha llegado a abrir el micrófono. Prueba con Chrome.'
      rec.abort()
      window.setTimeout(acabar, 500)
    }
  }, 6000)
  function acabar() {
    if (terminado) return
    terminado = true
    window.clearTimeout(vigia)
    setNexaState('idle')
    // Nunca termina en silencio: si no ha escrito nada, dice por qué.
    if (!errorTexto && !conTexto && !parado) errorTexto = oido ? SIN_ENTENDER : SIN_VOZ
    alTerminar(errorTexto)
  }

  rec.onresult = (e) => {
    let provisional = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]
      if (r.isFinal) finalTexto += r[0].transcript
      else provisional += r[0].transcript
    }
    const todo = (finalTexto + provisional).trim()
    if (todo) conTexto = true
    alTexto(todo)
  }
  rec.onerror = (e) => {
    if (e.error === 'aborted') return
    errorTexto = e.error === 'no-speech' ? (conTexto ? undefined : SIN_VOZ) : (ERRORES[e.error] ?? `Error del dictado (${e.error}).`)
  }
  rec.onend = acabar
  try {
    rec.start()
  } catch {
    terminado = true
    window.clearTimeout(vigia)
    setNexaState('idle')
    return null
  }
  return {
    parar: () => {
      parado = true
      rec.stop()
    },
  }
}
