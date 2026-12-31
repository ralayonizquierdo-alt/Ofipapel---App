import { puntoOComa } from '../lib/numeroTecleado'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PEvent, type ReactNode } from 'react'
import {
  cambiarTelefono,
  cancelarTraspaso,
  proponerTraspaso,
  oficinaCambiarRuta,
  responderTraspaso,
  soltarRuta,
  traspasos,
  type TraspasoRecibido,
  type TraspasoRespuesta,
  avisosCola,
  colaDe,
  colaDeOtros,
  encolar,
  enviarCola,
  entrar,
  entrarDesdeFichaje,
  fichajeHoy,
  fichar,
  type FichajeHoy,
  type TipoFichaje,
  ErrorApp,
  avisoUbicacion,
  estadoTerminado,
  terminarReparto,
  lineasOficina,
  todasLasRutas,
  type LineaOficina,
  type RutaOficina,
  cambiarPin,
  cerrarPendientes,
  borrarListas,
  cerrarSesion,
  guardar,
  guardarCache,
  guardarSesion,
  leer,
  lineas as cargarLineas,
  lineasEnCache,
  posicion,
  repartidores,
  repartos as cargarRepartos,
  rutasDestino,
  cogerLista,
  coger,
  anadirVenta,
  type VentaAnadir,
  type PedidoCoger,
  sesionGuardada,
  type LineaApp,
  type PorCobrar,
  porCobrar,
  type CobroPosterior,
  cobroBuscar,
  cobrosPosteriores,
  cobroPosterior,
  validarIncidencia,
  type Liquidacion,
  type PorApuntar,
  liquidar,
  liquidaciones,
  anularLiquidacion,
  type RepartoApp,
  type VehiculoApp,
  vehiculos,
  elegirVehiculo,
  type MotivoPin,
  type Sesion,
  type DocDeuda,
  compartir,
  gpsEstado as gpsEstadoServidor,
  articulos as cargarArticulos,
  type Articulo,
} from './api'
import { GRUPO_ABONOS, GRUPO_NULOS, gruposPorCobrar, listaPorCobrar, sumaPorCobrar, tipoPago } from './porCobrar'
import { cadaVisible } from './ritmo'
import { recargarA, versionNueva } from './version'
import { estadoGuardado, recordarEstado, type EstadoFichaje } from './fichaje'
import { AVISO_PIE, AVISO_PUNTOS, AVISO_TITULO, AVISO_VERSION } from './avisoUbicacion'
import { OPERATIVA_OFICINA, OPERATIVA_REPARTIDOR } from './operativaReparto'
import { abrirAjustesNativos, esAppNativa, rpcNativa, vigilarNativo } from './nativo'

// App de repartidores (/repartidor): móvil, sin cuenta del ERP. Mismo estilo que Fichaje (fichaje.html):
// verdes de Ofipapel, fondo con tréboles, tarjetas blancas con borde lima.
// Flujo: nombre → PIN → ruta → ① Fichar → ② «Comprobar» (albaranes antes de salir) → ③ «Repartir» (marcar cada pedido) → ④ «Caja».

const V = {
  verde: '#1A5C1A',
  verdeMed: '#237523',
  verdeCl: '#3DAF3D',
  pale: '#EBF7EB',
  lima: '#8DC41E',
  naranja: '#F5A623',
  rojo: '#C62828',
  texto: '#1b2a1b',
  gris: '#5f6b5f',
}

const INCIDENCIAS: [string, string][] = [
  ['faltan', 'Faltan artículos'],
  ['devuelve', 'Devuelve artículos'],
  ['no_corresponde', 'No corresponde con lo pedido'],
  // Se elige aquí (Rober, 26/12/2026), pero se guarda como hasta ahora: «no entregado · el cliente no lo quiere». Así no se
  // cobra, no pasa sola al reparto siguiente y la oficina decide si es nulo o vuelve a repartirse.
  ['no_lo_quiere', 'El cliente no lo quiere (lo anula la oficina)'],
  ['otro', 'Otro'],
]
const MOTIVOS_TODOS: [string, string][] = [
  ['no_contesta', 'Nadie contesta'],
  ['direccion', 'La dirección no coincide'],
  ['ausente', 'Cliente ausente'],
  ['cerrado', 'Cerrado'],
  ['sin_tiempo', 'No me dio tiempo'],
  // Solo informa: la oficina decide si se anula o se vuelve a repartir; no pasa sola al día siguiente (Rober, 28/11/2026).
  ['no_lo_quiere', 'El cliente no lo quiere'],
  ['otro', 'Otro'],
]
/** Los que ofrece «No entregado»: «El cliente no lo quiere» está en «Entregado con incidencia» (Rober, 26/12/2026). */
const MOTIVOS = MOTIVOS_TODOS.filter(([k]) => k !== 'no_lo_quiere')

/** Entregado pero sin cobrar (Rober, 17/11/2026): por qué. La factura sale del reparto y pasa a administración. */
const NO_COBRO: [string, string][] = [
  ['paga_banco', 'Dice que paga por transferencia'],
  ['sin_dinero', 'No tenía el dinero'],
  ['no_responsable', 'No estaba quien paga'],
  ['importe', 'No está de acuerdo con el importe'],
  ['ya_pagado', 'Dice que ya la pagó'],
  ['abono', 'Se descuenta de un abono a su favor'],
  ['otro', 'Otro'],
]

const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim()
const hora = (v: string | null) => (v ? new Date(v).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Atlantic/Canary' }) : '')
/** Número para WhatsApp (con el 34 delante) si el teléfono es un móvil español o ya trae prefijo; si es un fijo, nada. */
const numeroWhatsApp = (tel: string | null | undefined): string | null => {
  if (!tel) return null
  let n = tel.replace(/\D/g, '')
  if (tel.trim().startsWith('+')) return n.length >= 9 ? n : null
  if (n.startsWith('00')) return n.length >= 11 ? n.slice(2) : null
  if (n.length === 11 && n.startsWith('34')) n = n.slice(2)
  return n.length === 9 && /^[67]/.test(n) ? '34' + n : null
}
/** «RUTA 1 · LOS CRISTIANOS»: el número de la ruta delante del nombre de la zona. */
const nombreRuta = (ruta: string | null | undefined, nombre: string | null | undefined) =>
  [ruta ? `RUTA ${/^\d+$/.test(ruta) ? Number(ruta) : ruta}` : null, nombre || (ruta ? null : 'Sin ruta')].filter(Boolean).join(' · ')
// «always»: punto de millar también en 1.250,00 (en español, por defecto, solo desde 10.000).
const euros = (n: number | null | undefined) =>
  n == null ? '' : n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as unknown as boolean }) + ' €'
const base = import.meta.env.BASE_URL

/**
 * Qué hay que hacer con el albarán, a la vista en la lista sin abrir el pedido (Rober, 17/11/2026):
 * crédito → revisar y firmar; contado ya pagado → solo revisar; contado sin pagar → revisar y cobrar.
 * Cuando el repartidor ya ha pagado la factura en administración y GeminisWin la da por liquidada, no
 * queda nada que hacer: pone «Liquidada» (Rober, 17/11/2026).
 * Manda la forma de pago, no solo la marca de contado (Rober y David, 17/11/2026): una venta puede ir
 * como contado en GeminisWin y pagarse por el banco.
 */
const AZUL = '#1f6fb2'
// Talón (Rober, 17/12/2026): se entrega en administración como papel, pero no es efectivo ni va por el datáfono.
const MORADO = '#7a4fa0'
const noEsEfectivo = (m?: string | null) => m === 'tarjeta' || m === 'talon'
function queHacer(l: { total: number | null; pagado: number | null; contado?: boolean | null; estado?: string; forma_pago?: string | null; no_cobro?: string | null; incidencia?: string | null; medio?: 'efectivo' | 'tarjeta' | 'talon' | null }): [string, string] | null {
  if (l.estado === 'liquidado') return ['Liquidada', AZUL]
  const tipo = tipoPago(l.forma_pago)
  if (tipo === 'pagada') return ['Solo revisar · Pagado', V.verdeMed]
  if (l.contado === false || tipo === 'banco') return ['Revisar y firmar', AZUL]
  if (l.total == null) return null
  if (l.pagado != null && l.total - l.pagado > 0.005) {
    // Ya entregada: deja de ser una orden («cobrar») y pasa a decir cómo quedó.
    // Con incidencia no se ha cobrado (Rober, 23/11/2026): pasa a administración, como «sin cobrar».
    if (l.estado === 'entregado' && l.incidencia) return ['Incidencia · sin cobrar', V.naranja]
    if (l.estado === 'entregado') return l.no_cobro ? ['Sin cobrar', V.naranja] : [l.medio === 'tarjeta' ? 'Cobrado · 💳 tarjeta' : l.medio === 'talon' ? 'Cobrado · 🧾 talón' : l.medio === 'efectivo' ? 'Cobrado · efectivo' : 'Cobrado', V.verdeMed]
    return ['Revisar y cobrar', V.rojo]
  }
  return ['Solo revisar · Pagado', V.verdeMed]
}
/** ¿Es de cobrar en mano? Contado o contra reembolso con importe pendiente, esté o no entregada todavía. */
const hayQueCobrar = (l: Parameters<typeof queHacer>[0]) =>
  l.estado !== 'liquidado' && l.contado !== false && tipoPago(l.forma_pago) === 'mano' && l.total != null && l.pagado != null && l.total - l.pagado > 0.005
/**
 * Importe a la derecha del nombre, en su misma línea, sin ensanchar la casilla. La indicación va justo
 * debajo, en pequeño: en un móvil de 360 px, con las tres cosas en una línea el nombre no se leía.
 */
function Importe({ l }: { l: { total: number | null } }) {
  if (l.total == null) return null
  return <span style={{ flexShrink: 0, fontWeight: 700, fontSize: 14, color: V.texto, whiteSpace: 'nowrap' }}>{euros(l.total)}</span>
}
/**
 * La indicación y, a su lado, la forma de pago tal como viene de GeminisWin (Rober y David, 17/11/2026):
 * una factura puede ir marcada como contado y pagarse por remesa o transferencia, y sin ese dato no se
 * entiende por qué el repartidor no la cobró.
 */
function QueHacer({ l }: { l: Parameters<typeof queHacer>[0] }) {
  const q = queHacer(l)
  const forma = l.forma_pago?.trim()
  if (!q && !forma) return null
  return (
    <div style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {q && <b style={{ color: q[1] }}>{q[0]}</b>}
      {forma && <span style={{ color: V.gris }}>{q ? ' · ' : ''}{forma}</span>}
    </div>
  )
}
// Fichaje (/fichaje, en el ERP): el registro horario legal; lo gestiona gerencia en Archivo → Fichaje.

function useFuentesYManifiesto() {
  useEffect(() => {
    const id = 'reparto-fuentes'
    if (!document.getElementById(id)) {
      const l = document.createElement('link')
      l.id = id
      l.rel = 'stylesheet'
      l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;600&family=Poppins:wght@700;800&display=swap'
      document.head.appendChild(l)
    }
    const man = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    const antes = man?.getAttribute('href') ?? null
    if (man) man.setAttribute('href', `${base}repartidor.webmanifest`)
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const color = meta?.content ?? null
    if (meta) meta.content = V.verde
    // Icono propio de Reparto (aro turquesa con furgoneta) en la pestaña y al guardarla en el móvil;
    // al salir de la app de reparto vuelve el del ERP.
    const iconos = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]'))
    const iconosAntes = iconos.map((l) => l.getAttribute('href'))
    iconos.forEach((l) => {
      const t = l.getAttribute('sizes')
      l.setAttribute('href', `${base}reparto-icono/${l.rel === 'apple-touch-icon' ? 'apple-touch-icon.png' : t === '16x16' ? 'favicon-16x16.png' : t === '32x32' ? 'favicon-32x32.png' : 'icon-192.png'}`)
    })
    const titulo = document.title
    document.title = 'Reparto · Ofipapel'
    return () => {
      iconos.forEach((l, i) => iconosAntes[i] && l.setAttribute('href', iconosAntes[i]))
      if (man && antes) man.setAttribute('href', antes)
      if (meta && color) meta.content = color
      document.title = titulo
    }
  }, [])
}

// ------------------------------------------------------------------ Piezas de estilo
// ------------------------------------------------------------------ Instalar en el móvil
// Android (Chrome) avisa con «beforeinstallprompt» de que se puede instalar; se guarda para lanzarlo desde el botón.
// El iPhone no tiene nada parecido: ahí solo se pueden dar las instrucciones de «Añadir a pantalla de inicio».
type AvisoInstalar = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }
let avisoInstalar: AvisoInstalar | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    avisoInstalar = e as AvisoInstalar
  })
}
const yaInstalada = () =>
  typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true)
const esIphone = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function Cabecera({ sub, derecha, oficina = false }: { sub?: string; derecha?: ReactNode; oficina?: boolean }) {
  const [ayuda, setAyuda] = useState(false)
  const [instalar, setInstalar] = useState(false)
  const [instalada, setInstalada] = useState(yaInstalada)
  const pulsarInstalar = async () => {
    if (avisoInstalar) {
      try {
        await avisoInstalar.prompt()
        const r = await avisoInstalar.userChoice
        if (r.outcome === 'accepted') setInstalada(true)
        avisoInstalar = null
        return
      } catch {
        /* si falla, se enseñan las instrucciones */
      }
    }
    setInstalar(true)
  }
  const apartados = oficina ? OPERATIVA_OFICINA : OPERATIVA_REPARTIDOR
  return (
    <div
      style={{
        background: 'linear-gradient(135deg,#0d3d0d 0%,#1A5C1A 45%,#237523 75%,#3a8f2a 100%)',
        borderRadius: 22,
        padding: '14px 12px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        rowGap: 10,
        boxShadow: '0 8px 24px rgba(0,0,0,.25)',
      }}
    >
      {/* Logo y título juntos. Si con los botones no caben (móvil estrecho o letra grande), los botones bajan a una
          segunda fila en vez de cortar «Reparto». El subtítulo no cuenta para eso (width 0 + minWidth 100 %): se corta él. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 auto', minWidth: 0 }}>
        <img src={`${base}marca/logo-ofipapel.png`} alt="Ofipapel" style={{ height: 'auto', width: 'clamp(56px, 18vw, 112px)', flexShrink: 0 }} />
        <div style={{ flex: '1 1 auto', minWidth: 0, color: '#fff' }}>
          <div style={{ fontFamily: 'Poppins, sans-serif', fontWeight: 800, fontSize: 21, lineHeight: 1.1, whiteSpace: 'nowrap' }}>Reparto</div>
          <div style={{ width: 0, minWidth: '100%', fontSize: 11, letterSpacing: 1.2, fontWeight: 600, opacity: 0.9, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {sub ?? 'OFIPAPEL'}
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto', marginLeft: 'auto' }}>
      {!instalada && (
        <button
          type="button"
          onClick={() => void pulsarInstalar()}
          aria-label="Instalar la app en el móvil"
          title="Instalar en el móvil"
          style={{ width: 32, height: 32, borderRadius: 16, border: '1.5px solid rgba(255,255,255,.55)', background: 'rgba(255,255,255,.08)', color: '#fff', fontSize: 15, flexShrink: 0, padding: 0 }}
        >
          📲
        </button>
      )}
      {instalar && (
        <div onClick={() => setInstalar(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 60, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#fff', width: '100%', maxWidth: 560, borderRadius: '22px 22px 0 0', borderTop: `5px solid ${V.lima}`, padding: 16, paddingBottom: 28, color: V.texto }}
          >
            <div style={{ fontWeight: 700, fontSize: 19, color: V.verde, marginBottom: 10 }}>📲 Poner Reparto en tu móvil</div>
            {(esIphone()
              ? ['Abre esta página con Safari (no con Chrome).', 'Pulsa el botón Compartir: el cuadrado con una flecha hacia arriba.', 'Baja y pulsa «Añadir a pantalla de inicio».', 'Pulsa «Añadir». Te queda el icono de Reparto como una app más.']
              : ['Pulsa los tres puntos ⋮ de arriba a la derecha del navegador.', 'Pulsa «Instalar aplicación» o «Añadir a pantalla de inicio».', 'Pulsa «Instalar». Te queda el icono de Reparto como una app más.']
            ).map((t, i) => (
              <div key={t} style={{ display: 'flex', gap: 10, fontSize: 16, lineHeight: 1.4, marginBottom: 8 }}>
                <span style={{ width: 26, height: 26, borderRadius: 13, background: V.verdeMed, color: '#fff', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                <span>{t}</span>
              </div>
            ))}
            <Boton onClick={() => setInstalar(false)} style={{ width: '100%', marginTop: 8 }}>
              Entendido
            </Boton>
          </div>
        </div>
      )}
      {/* Operativa: discreta, en todas las pantallas. */}
      <button
        type="button"
        onClick={() => setAyuda(true)}
        aria-label="Cómo funciona"
        style={{ width: 32, height: 32, borderRadius: 16, border: '1.5px solid rgba(255,255,255,.55)', background: 'rgba(255,255,255,.08)', color: '#fff', fontSize: 16, fontWeight: 700, flexShrink: 0 }}
      >
        ?
      </button>
      {derecha}
      </div>
      {ayuda && (
        <div onClick={() => setAyuda(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 60, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#fff', width: '100%', maxWidth: 560, maxHeight: '88dvh', borderRadius: '22px 22px 0 0', borderTop: `5px solid ${V.lima}`, display: 'flex', flexDirection: 'column', color: V.texto }}
          >
            <div style={{ display: 'flex', alignItems: 'center', padding: '14px 16px 10px' }}>
              <div style={{ flex: 1, fontWeight: 700, fontSize: 19, color: V.verde }}>Cómo funciona</div>
              <button type="button" onClick={() => setAyuda(false)} style={{ border: 'none', background: V.pale, color: V.verde, borderRadius: 12, padding: '8px 14px', fontWeight: 700, fontSize: 15 }}>
                Cerrar
              </button>
            </div>
            <div style={{ overflowY: 'auto', padding: '0 16px 28px' }}>
              {apartados.map((a) => (
                <div key={a.titulo} style={{ marginBottom: 14 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: V.verde, marginBottom: 4 }}>
                    {a.icono} {a.titulo}
                  </div>
                  {a.pasos.map((t) => (
                    <div key={t} style={{ display: 'flex', gap: 8, fontSize: 15, lineHeight: 1.4, marginBottom: 4 }}>
                      <span style={{ color: V.verdeCl, flexShrink: 0 }}>•</span>
                      <span>{t}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Tarjeta({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  return (
    <div
      style={{
        background: 'rgba(255,255,255,.97)',
        borderRadius: 22,
        borderTop: `5px solid ${V.lima}`,
        padding: 16,
        boxShadow: '0 8px 24px rgba(0,0,0,.18)',
        ...style,
      }}
    >
      {children}
    </div>
  )
}

function Boton({ children, onClick, color = V.verdeMed, claro, disabled, style }: { children: ReactNode; onClick?: () => void; color?: string; claro?: boolean; disabled?: boolean; style?: CSSProperties }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{
        background: claro ? '#fff' : color,
        color: claro ? color : '#fff',
        border: `2px solid ${color}`,
        borderRadius: 14,
        padding: '12px 14px',
        fontWeight: 700,
        fontSize: 16,
        opacity: disabled ? 0.5 : 1,
        ...style,
      }}
    >
      {children}
    </button>
  )
}

function BotonCabecera({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: 'rgba(255,255,255,.14)', color: '#fff', border: '1px solid rgba(255,255,255,.35)', borderRadius: 12, padding: '8px 10px', fontWeight: 600, fontSize: 13 }}
    >
      {children}
    </button>
  )
}

// ------------------------------------------------------------------ App
export function RepartoApp() {
  useFuentesYManifiesto()
  const [sesion, setSesion] = useState<Sesion | null>(() => sesionGuardada())
  const [reparto, setReparto] = useState<RepartoApp | null>(() => leer<RepartoApp>('reparto.abierto'))

  // Desde Fichaje («🚚 Mi reparto»): /repartidor?t=<token>, ya identificado con su PIN allí.
  useEffect(() => {
    const t = new URLSearchParams(location.search).get('t')
    if (!t) return
    history.replaceState(null, '', location.pathname)
    entrarDesdeFichaje(t)
      .then(setSesion)
      .catch(() => {
        /* caducado: que entre con su PIN */
      })
  }, [])

  // Versión nueva de Reparto (Rober, 26/11/2026: «que salga automáticamente, sin tener que recargar»): se mira cada 10 minutos y al
  // volver a la app. Con una ruta abierta NO se recarga (19/12/2026: cortaba al repartidor en mitad de una entrega y gastaba datos):
  // se coge al cerrar la ruta, al salir o al abrir la app otra vez, salvo que sea urgente (minima.ts). Lo pendiente de enviar está
  // guardado en el móvil (cola), así que no se pierde.
  const nueva = useRef<{ entrada: string; urgente: boolean } | null>(null)
  const enRuta = !!sesion && !sesion.supervisor && !!reparto
  const recargarSiSePuede = useCallback(() => {
    const enCampo = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement
    const v = nueva.current
    if (v && document.visibilityState === 'visible' && !enCampo && (!enRuta || v.urgente)) recargarA(v.entrada)
  }, [enRuta])
  useEffect(() => {
    if (import.meta.env.DEV) return
    recargarSiSePuede()
    const mirar = () =>
      void versionNueva().then((v) => {
        if (v) nueva.current = v
        recargarSiSePuede()
      })
    return cadaVisible(mirar, 600_000, 300_000)
  }, [recargarSiSePuede])

  // Aviso de ubicación: se enseña una vez por repartidor y versión del texto (también queda en el servidor).
  const [, setAvisoVisto] = useState(0)
  const avisoLeido = !!sesion && (leer<string>(`reparto.aviso.${sesion.repartidor}`) === AVISO_VERSION || avisoSaltado.has(sesion.repartidor))

  // Sesiones que se cerraron sin cobertura: se cierran en el servidor al volver la señal.
  useEffect(() => {
    const t = () => void cerrarPendientes()
    t()
    const cada = setInterval(t, 30_000)
    window.addEventListener('online', t)
    return () => {
      clearInterval(cada)
      window.removeEventListener('online', t)
    }
  }, [])

  const salir = () => {
    const faltan = sesion ? colaDe(sesion.repartidor).length : 0
    if (faltan && !window.confirm(`Tienes ${faltan} cambio(s) sin enviar por falta de cobertura. Se quedan guardados a tu nombre en este móvil y se envían solos al volver la señal, si dejas la app abierta. ¿Salir?`)) return
    // Primero se quita del móvil: así lo pendiente ya cuenta como «de quien ha salido» y se envía con su sesión antes de cerrarla.
    guardarSesion(null)
    if (sesion) cerrarSesion(sesion.token)
    guardar('reparto.abierto', null)
    setSesion(null)
    setReparto(null)
  }
  // Sesión caducada: se quitan del móvil los datos de clientes. Si vuelve a entrar el mismo repartidor, sigue en su ruta.
  const deQuien = useRef(sesion?.repartidor)
  if (sesion) deQuien.current = sesion.repartidor
  const caducada = useCallback(() => {
    guardarSesion(null)
    setSesion(null)
  }, [])
  const alEntrar = (s: Sesion) => {
    if (reparto && deQuien.current === s.repartidor) guardar('reparto.abierto', reparto)
    else setReparto(null)
    setSesion(s)
  }
  const elegir = (r: RepartoApp | null) => {
    guardar('reparto.abierto', r)
    setReparto(r)
  }
  // Modo oficina: se enseña también el paso del vehículo (simulado, no se guarda) para ver lo que ve el repartidor.
  const [vehiculoSimulado, setVehiculoSimulado] = useState<string | null>(null)

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: `#1A5C1A url(${base}marca/fondo-reparto.jpg) center top / cover fixed`,
        fontFamily: 'Inter, system-ui, sans-serif',
        color: V.texto,
        padding: '14px 12px 90px',
      }}
    >
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!sesion ? (
          <Entrada onEntrar={alEntrar} />
        ) : sesion.supervisor && reparto && vehiculoSimulado !== `${reparto.tienda}-${reparto.numero}` ? (
          <ConfirmarVehiculo
            sesion={sesion}
            reparto={reparto}
            simulado
            onHecho={(v) => {
              setVehiculoSimulado(`${reparto.tienda}-${reparto.numero}`)
              // La elección no se guarda, pero se lleva a la ruta para que se vea como la vería el repartidor.
              if (v) setReparto({ ...reparto, vehiculo_codigo: v.codigo, vehiculo: v.matricula, vehiculo_confirmado: true })
            }}
            onCaducada={caducada}
          />
        ) : sesion.supervisor && reparto ? (
          <Ruta sesion={sesion} reparto={reparto} consulta onVolver={() => elegir(null)} onCaducada={caducada} />
        ) : sesion.supervisor || sesion.solo_caja ? (
          <Oficina sesion={sesion} onSalir={salir} onCaducada={caducada} onEntrarRuta={elegir} />
        ) : !avisoLeido ? (
          <AvisoUbicacion sesion={sesion} onLeido={() => setAvisoVisto((v) => v + 1)} onCaducada={caducada} />
        ) : !reparto ? (
          <ElegirRuta sesion={sesion} onElegir={elegir} onSalir={salir} onCaducada={caducada} />
        ) : (
          <Ruta sesion={sesion} reparto={reparto} onVolver={() => elegir(null)} onCaducada={caducada} />
        )}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Oficina: todas las rutas (solo lectura)
const ESTADO_OFI: Record<LineaOficina['estado'], [string, string]> = {
  entregado: ['Entregado', V.verdeMed],
  liquidado: ['Liquidada', AZUL],
  incidencia: ['Entregado con incidencia', V.naranja],
  no_entregado: ['NO entregado', V.rojo],
  pendiente: ['Pendiente', V.gris],
}
const textoDe = (lista: [string, string][], v: string | null | undefined) => (v ? (lista.find(([k]) => k === v)?.[1] ?? v) : null)

function Oficina({ sesion, onSalir, onCaducada, onEntrarRuta }: { sesion: Sesion; onSalir: () => void; onCaducada: () => void; onEntrarRuta: (r: RepartoApp) => void }) {
  const [rutas, setRutas] = useState<RutaOficina[] | null>(null)
  const [hoy, setHoy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [abierta, setAbierta] = useState<RutaOficina | null>(null)
  const [lineas, setLineas] = useState<LineaOficina[] | null>(null)
  const [cambiando, setCambiando] = useState<LineaOficina | null>(null)
  const [hora, setHora] = useState<string | null>(null)
  // «Por cobrar»: facturas entregadas con importe pendiente; se despliega debajo de las rutas.
  const [cobros, setCobros] = useState<PorCobrar[] | null>(null)
  const [verCobros, setVerCobros] = useState(false)
  const [verCobrosRuta, setVerCobrosRuta] = useState(true)
  const validar = async (c: PorCobrar) => {
    const que = c.nulo ? 'el nulo' : (c.total ?? 0) < -0.005 ? 'el abono' : 'la factura a cero'
    if (!window.confirm(`¿Validar ${que} de ${c.cliente}? Confirma que la mercancía ha llegado al almacén y está bien.`)) return
    try {
      await validarIncidencia(sesion.token, c)
      setCobros((cs) => (cs ?? []).filter((x) => !(x.vt === c.vt && x.vn === c.vn && x.rt === c.rt && x.rn === c.rn)))
    } catch (e) {
      const err = e as ErrorApp
      if (err.caducada) onCaducada()
      else window.alert(err.red ? 'Sin conexión: inténtalo otra vez cuando haya cobertura.' : err.message)
    }
  }
  // Dos vistas: las rutas (David) y la caja (Cande). Cada móvil recuerda en cuál se quedó.
  // Quien entra por «CAJA» solo tiene la caja: ni rutas ni botones para cambiar.
  const soloCaja = sesion.solo_caja === true && !sesion.supervisor
  const [vista, setVista] = useState<'rutas' | 'caja'>(() => (soloCaja || leer<string>('reparto.oficina.vista') === 'caja' ? 'caja' : 'rutas'))
  const cambiarVista = (v: 'rutas' | 'caja') => {
    setVista(v)
    guardar('reparto.oficina.vista', v)
  }

  const cargar = useCallback(async () => {
    try {
      if (soloCaja) {
        setCobros(await porCobrar(sesion.token))
        setError(null)
        setHora(new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))
        return
      }
      const r = await todasLasRutas(sesion.token)
      setRutas(r.rutas ?? [])
      // Si falla solo esta lista, las rutas se siguen viendo.
      porCobrar(sesion.token)
        .then(setCobros)
        .catch(() => {})
      setHoy(r.hoy ?? null)
      setError(null)
      setHora(new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))
    } catch (e) {
      const err = e as ErrorApp
      if (err.caducada) onCaducada()
      else setError(err.red ? 'Sin conexión: se reintenta solo.' : err.message)
    }
  }, [sesion.token, onCaducada, soloCaja])
  const cargarLineas = useCallback(
    async (r: RutaOficina) => {
      try {
        setLineas(await lineasOficina(sesion.token, r.tienda, r.numero))
      } catch (e) {
        const err = e as ErrorApp
        if (err.caducada) onCaducada()
        else setError(err.red ? 'Sin conexión: se reintenta solo.' : err.message)
      }
    },
    [sesion.token, onCaducada],
  )
  // Se refresca sola cada 30 segundos (la lista y, si hay una ruta abierta, su detalle).
  useEffect(() => {
    void cargar()
    if (abierta) void cargarLineas(abierta)
    return cadaVisible(() => {
      void cargar()
      if (abierta) void cargarLineas(abierta)
    }, 30_000)
  }, [cargar, cargarLineas, abierta])

  const titulo = (r: RutaOficina) => `RUTA ${r.ruta && /^\d+$/.test(r.ruta) ? Number(r.ruta) : (r.ruta ?? '')} · ${r.ruta_nombre ?? ''}`
  const dia = (f: string) => new Date(f + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
  const situacion = (r: RutaOficina): [string, string] =>
    r.estado !== 2
      ? ['Cerrado', V.gris]
      : !r.total
        ? ['Sin pedidos', V.gris]
        : r.pendientes === 0
          ? ['✔ Listo para cerrar', V.verdeMed]
          : r.pendientes === r.total
            ? [hoy && r.fecha > hoy ? 'Preparado, sin salir' : 'Sin empezar', V.gris]
            : [`En reparto · quedan ${r.pendientes}`, V.naranja]

  if (abierta) {
    const r = rutas?.find((x) => x.tienda === abierta.tienda && x.numero === abierta.numero) ?? abierta
    const [sit, color] = situacion(r)
    return (
      <>
        <Cabecera
          sub={sesion.nombre.toUpperCase()} oficina
          derecha={
            <BotonCabecera
              onClick={() => {
                setAbierta(null)
                setLineas(null)
              }}
            >
              ← Rutas
            </BotonCabecera>
          }
        />
        <Tarjeta>
          <div style={{ fontWeight: 700, fontSize: 19, color: V.verde }}>{titulo(r)}</div>
          <div style={{ color: V.gris, fontSize: 14 }}>
            {r.repartidor ?? 'Sin repartidor'}{r.repartidor ? (r.entrada ? ` · entró a las ${r.entrada}` : ' · sin fichar la entrada') : ''} · {dia(r.fecha)} · reparto nº {r.numero}
          </div>
          <div style={{ fontWeight: 700, color, margin: '6px 0 10px' }}>{sit}</div>
          {/* Ver la ruta tal cual la ve el repartidor (Rober, 4/12/2026): no se asigna y no se guarda nada. */}
          {sesion.supervisor && r.estado === 2 && (
            <Boton onClick={() => onEntrarRuta({ tienda: r.tienda, numero: r.numero, fecha: r.fecha, ruta: r.ruta, ruta_nombre: r.ruta_nombre, repartidor: r.repartidor_codigo ?? null })} style={{ width: '100%', marginBottom: 10 }}>
              👁 Entrar como repartidor
            </Boton>
          )}
          {/* Incidencias de esta ruta (Rober, 19/11/2026): por cobrar, abonos/facturas a cero y nulos por validar. */}
          {cobros && listaPorCobrar(cobros.filter((c) => c.ruta === r.ruta)).length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <TarjetaPorCobrar titulo="INCIDENCIAS DE LA RUTA" cobros={cobros.filter((c) => c.ruta === r.ruta)} abierta={verCobrosRuta} onAbrir={() => setVerCobrosRuta((v) => !v)} onValidar={sesion.supervisor ? validar : undefined} />
            </div>
          )}
          {!lineas && <div style={{ color: V.gris }}>Cargando…</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lineas?.map((l) => {
              // Entregada pero sin cobrar: pasa a administración para el cobro, con el motivo que dio el repartidor.
              const sinCobrar = l.estado === 'entregado' && !!l.no_cobro
              const [et, ec] = sinCobrar ? (['Entregado SIN COBRAR', V.naranja] as [string, string]) : ESTADO_OFI[l.estado]
              const detalle = [textoDe(MOTIVOS_TODOS, l.motivo), textoDe(INCIDENCIAS, l.incidencia), sinCobrar ? textoDe(NO_COBRO, l.no_cobro) : null, l.nota].filter(Boolean).join(' · ')
              return (
                <div key={`${l.vt}-${l.vn}`} style={{ borderLeft: `6px solid ${ec}`, background: '#f7faf7', borderRadius: 10, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.cliente}</span>
                    <Importe l={l} />
                  </div>
                  <QueHacer l={l} />
                  <div style={{ fontSize: 13, color: V.gris }}>
                    {l.factura ? `Factura ${l.factura}` : `Albarán ${l.vt}/${l.vn}`}
                    {l.poblacion ? ` · ${l.poblacion}` : ''}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: ec, marginTop: 2 }}>
                    {et}
                    {l.hora ? ` · ${l.hora}` : ''}
                  </div>
                  {detalle && <div style={{ fontSize: 13, color: V.texto }}>{detalle}</div>}
                  {l.telefono_repartidor && <div style={{ fontSize: 13, color: '#1f6fb2' }}>📞 El repartidor usó otro teléfono: {l.telefono_repartidor}</div>}
                  <Articulos cargar={() => cargarArticulos(sesion.token, r.tienda, r.numero, l.vt, l.vn)} />
                  {sesion.supervisor && r.estado === 2 && (l.estado === 'pendiente' || l.estado === 'no_entregado') && (
                    <div style={{ marginTop: 6 }}>
                      <Boton claro onClick={() => setCambiando(l)} style={{ padding: '6px 12px', fontSize: 14 }}>
                        ⇄ Cambiar de ruta
                      </Boton>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          {error && <div style={{ color: V.rojo, marginTop: 10 }}>{error}</div>}
        </Tarjeta>
        {cambiando && (
          <HojaCambioRutaOficina
            sesion={sesion}
            origen={r}
            linea={cambiando}
            rutas={rutas ?? []}
            hoy={hoy}
            onCerrar={() => setCambiando(null)}
            onHecho={() => {
              setCambiando(null)
              void cargar()
              void cargarLineas(r)
            }}
          />
        )}
      </>
    )
  }

  return (
    <>
      <Cabecera sub={sesion.nombre.toUpperCase()} oficina derecha={<BotonCabecera onClick={onSalir}>Salir</BotonCabecera>} />
      {!soloCaja && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <Boton claro={vista !== 'rutas'} onClick={() => cambiarVista('rutas')} style={{ flex: 1, padding: '10px 8px' }}>
            Rutas
          </Boton>
          <Boton claro={vista !== 'caja'} color={AZUL} onClick={() => cambiarVista('caja')} style={{ flex: 1, padding: '10px 8px' }}>
            Caja
          </Boton>
        </div>
      )}
      {vista === 'caja' && <Caja token={sesion.token} cobros={cobros} hora={hora} error={error} quien={sesion.nombre} onRecargar={() => void cargar()} />}
      <Tarjeta style={vista === 'caja' ? { display: 'none' } : undefined}>
        <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>Todas las rutas</div>
        <div style={{ color: V.gris, fontSize: 13, marginBottom: 10 }}>Solo para mirar. Se actualiza sola{hora ? ` · ${hora}` : ''}.</div>
        {!rutas && !error && <div style={{ color: V.gris }}>Cargando…</div>}
        {rutas && !rutas.length && <div style={{ color: V.gris }}>No hay ningún reparto abierto ni de hoy.</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Las abiertas primero; las ya cerradas de hoy, al final (siguen visibles hasta que acaba el día). */}
          {[...(rutas ?? [])]
            .sort((a, b) => Number(a.estado !== 2) - Number(b.estado !== 2))
            .map((r) => {
            const [sit, color] = situacion(r)
            return (
              <button
                key={`${r.tienda}-${r.numero}`}
                type="button"
                onClick={() => {
                  setLineas(null)
                  setAbierta(r)
                }}
                style={{ textAlign: 'left', background: '#fff', border: `2px solid ${color}`, borderRadius: 16, padding: 12 }}
              >
                <div style={{ fontWeight: 700, fontSize: 17, color: V.verde }}>{titulo(r)}</div>
                <div style={{ color: V.gris, fontSize: 13 }}>
                  {r.repartidor ?? 'Sin repartidor'}{r.repartidor && r.entrada ? ` · entró ${r.entrada}` : ''} · {dia(r.fecha)}
                </div>
                <div style={{ fontWeight: 700, color, marginTop: 4 }}>
                  {sit}
                  {(() => {
                    const n = (cobros ?? []).filter((c) => c.ruta === r.ruta && (c.abono || c.nulo)).length
                    return n ? <span style={{ color: V.rojo }}> · ⚠ {n} por validar</span> : null
                  })()}
                </div>
                <div style={{ fontSize: 13, color: V.texto }}>
                  {r.total} pedidos · {r.entregados} entregados
                  {r.incidencias ? ` · ${r.incidencias} con incidencia` : ''}
                  {r.no_entregados ? ` · ${r.no_entregados} NO entregados` : ''}
                </div>
              </button>
            )
          })}
          {cobros && cobros.length > 0 && <TarjetaPorCobrar cobros={cobros} abierta={verCobros} onAbrir={() => setVerCobros((v) => !v)} onValidar={sesion.supervisor ? validar : undefined} />}
        </div>
        {error && <div style={{ color: V.rojo, marginTop: 10 }}>{error}</div>}
      </Tarjeta>
    </>
  )
}

/**
 * La caja del repartidor (Rober, 17/11/2026): lo mismo que ve administración en su Caja, pero de su ruta.
 * Qué facturas ha cobrado y cuánto dinero tiene que entregar arriba, sin tener que sumarlo a mano. Sale de
 * lo que él mismo ha ido marcando, así que funciona también sin cobertura.
 */
function CajaRepartidor({ lineas, token, consulta, repartidor }: { lineas: LineaApp[]; token: string; consulta: boolean; repartidor?: string | null }) {
  // Cobros posteriores (Rober, 11/12/2026): facturas o abonos ya entregados que se cobran/devuelven después.
  const [posteriores, setPosteriores] = useState<CobroPosterior[]>([])
  const recargarPost = useCallback(() => {
    // Modo oficina: la caja del repartidor de la ruta (Rober, 17/12/2026: la oficina también apunta cobros por él).
    if (consulta && !repartidor) return
    cobrosPosteriores(token, consulta ? repartidor : null)
      .then(setPosteriores)
      .catch(() => {})
  }, [token, consulta, repartidor])
  useEffect(() => {
    recargarPost()
  }, [recargarPost])
  const impPost = (c: CobroPosterior) => Math.round(((c.total ?? 0) - (c.pagado ?? 0)) * 100) / 100
  // Si la factura es de esta misma ruta ya sale arriba como cobrada (al apuntarla se quita el «no cobró»): no contarla dos veces.
  const enRuta = new Set(lineas.map((l) => `${l.vt}/${l.vn}`))
  // Un abono de esta ruta apuntado como devuelto en efectivo sí se cuenta aquí (en la ruta su importe a cobrar es 0) (Rober, 17/12/2026).
  // Tampoco si en la ruta no cuenta como cobrada (factura de banco con un resto cobrado en mano, Rober 17/12/2026).
  const cobradaEnRuta = new Set(lineas.filter((l) => l.estado === 'entregado' && !l.no_cobro && !l.incidencia && hayQueCobrar(l)).map((l) => `${l.vt}/${l.vn}`))
  const postFuera = posteriores.filter((c) => !enRuta.has(`${c.vt}/${c.vn}`) || impPost(c) < 0 || !cobradaEnRuta.has(`${c.vt}/${c.vn}`))
  const enPost = new Set(posteriores.map((c) => `${c.vt}/${c.vn}`))
  const postEfectivo = postFuera.filter((c) => !noEsEfectivo(c.medio))
  const pend = (l: LineaApp) => Math.max(0, (l.total ?? 0) - (l.pagado ?? 0))
  const suma = (ls: LineaApp[]) => ls.reduce((t, l) => t + pend(l), 0)
  const entregadas = lineas.filter((l) => l.estado === 'entregado')
  // Una entrega con incidencia no se cobra: va con las «sin cobrar» (Rober, 23/11/2026).
  const cobradas = entregadas.filter((l) => !l.no_cobro && !l.incidencia && hayQueCobrar(l))
  // Lo cobrado con tarjeta no se entrega en mano: va al banco por el datáfono.
  const enEfectivo = cobradas.filter((l) => !noEsEfectivo(l.medio))
  const conTarjeta = cobradas.filter((l) => l.medio === 'tarjeta')
  const conTalon = cobradas.filter((l) => l.medio === 'talon')
  const postTarjeta = postFuera.filter((c) => c.medio === 'tarjeta')
  const postTalon = postFuera.filter((c) => c.medio === 'talon')
  const sinCobrar = entregadas.filter((l) => !!l.no_cobro || (!!l.incidencia && hayQueCobrar(l)))
  // Abono del mismo cliente (Rober, 2/12/2026): si a un cliente se le entrega una factura de cargo y un abono, el abono se le
  // descuenta de lo que paga; el repartidor solo se queda con la diferencia. Se descuenta, como mucho, lo cobrado a ESE cliente en
  // efectivo (un abono sin cobro de por medio no resta dinero de la caja).
  const abonoDe = new Map<string, { importe: number; cliente: string }>()
  for (const l of entregadas) {
    if ((l.total ?? 0) < 0 && l.cliente_codigo && !enPost.has(`${l.vt}/${l.vn}`)) {
      const a = abonoDe.get(l.cliente_codigo) ?? { importe: 0, cliente: l.cliente }
      a.importe += Math.abs(l.total ?? 0)
      abonoDe.set(l.cliente_codigo, a)
    }
  }
  const descuentos: { cliente: string; importe: number }[] = []
  for (const [cod, a] of abonoDe) {
    const cobradoCliente = lineas.filter((l) => l.cliente_codigo === cod && !noEsEfectivo(l.medio) && cobradas.includes(l)).reduce((t, l) => t + pend(l), 0)
    const d = Math.min(cobradoCliente, a.importe)
    if (d > 0.005) descuentos.push({ cliente: a.cliente, importe: Math.round(d * 100) / 100 })
  }
  const totalEfectivo =
    Math.round((suma(lineas.filter((l) => enEfectivo.includes(l))) + postEfectivo.reduce((t, c) => t + impPost(c), 0) - descuentos.reduce((t, d) => t + d.importe, 0)) * 100) / 100
  const liquidadas = lineas.filter((l) => l.estado === 'liquidado')
  const porRepartir = lineas.filter((l) => ['pendiente', 'viene_anterior'].includes(l.estado) && hayQueCobrar(l))
  const fila = (l: LineaApp, extra?: ReactNode) => (
    <div key={`${l.vt}-${l.vn}`} style={{ background: '#fff', border: '1px solid #d6dfd6', borderRadius: 12, padding: '8px 10px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.cliente}</span>
        <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, whiteSpace: 'nowrap' }}>{euros(pend(l))}</span>
      </div>
      <div style={{ fontSize: 12, color: V.gris }}>
        {l.factura ? `Factura ${l.factura}` : `Albarán ${l.vt}/${l.vn}`}
        {l.forma_pago ? ` · ${l.forma_pago}` : ''}
        {l.entregado_en ? ` · ${hora(l.entregado_en)}` : ''}
      </div>
      {extra}
    </div>
  )
  return (
    <Tarjeta style={{ borderTopColor: AZUL }}>
      <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>Tu caja</div>
      <div style={{ color: V.gris, fontSize: 13 }}>Lo que has cobrado en mano en esta ruta y tienes que entregar en administración.</div>
      <div style={{ background: V.verde, color: '#fff', borderRadius: 16, padding: '12px 14px', margin: '10px 0', textAlign: 'center' }}>
        <div style={{ fontSize: 13, opacity: 0.85 }}>TIENES QUE ENTREGAR</div>
        <div style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 40, lineHeight: 1.1 }}>{euros(totalEfectivo)}</div>
        <div style={{ fontSize: 13, opacity: 0.85 }}>
          en efectivo · {enEfectivo.length + postEfectivo.length} factura{enEfectivo.length + postEfectivo.length === 1 ? '' : 's'}
        </div>
      </div>
      {descuentos.map((d) => (
        <div key={d.cliente} style={{ background: '#fff7e0', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ flex: 1, fontSize: 13, color: '#7a5a00', fontWeight: 700 }}>↩ Abono descontado a {d.cliente}</span>
          <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: '#7a5a00' }}>−{euros(d.importe)}</span>
        </div>
      ))}
      {conTarjeta.length + postTarjeta.length > 0 && (
        <div style={{ background: '#eef5fc', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ flex: 1, fontSize: 14, color: AZUL, fontWeight: 700 }}>💳 Con tarjeta ({conTarjeta.length + postTarjeta.length}) · no se entrega</span>
          <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: AZUL }}>{euros(suma(conTarjeta) + postTarjeta.reduce((t, c) => t + impPost(c), 0))}</span>
        </div>
      )}
      {conTalon.length + postTalon.length > 0 && (
        <div style={{ background: '#f3edf8', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ flex: 1, fontSize: 14, color: MORADO, fontWeight: 700 }}>🧾 Con talón ({conTalon.length + postTalon.length}) · entrega el talón en administración</span>
          <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: MORADO }}>{euros(suma(conTalon) + postTalon.reduce((t, c) => t + impPost(c), 0))}</span>
        </div>
      )}
      {!cobradas.length && <div style={{ color: V.gris, fontSize: 14 }}>Todavía no has cobrado ninguna factura en mano.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {cobradas.map((l) => fila(l, l.medio === 'tarjeta' ? <div style={{ fontSize: 12, fontWeight: 700, color: AZUL }}>💳 Con tarjeta</div> : l.medio === 'talon' ? <div style={{ fontSize: 12, fontWeight: 700, color: MORADO }}>🧾 Con talón</div> : undefined))}
      </div>

      <CobrosPosteriores token={token} consulta={consulta} repartidor={consulta ? repartidor : null} posteriores={posteriores} onCambio={recargarPost} />

      {sinCobrar.length > 0 && (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 14, borderBottom: `2px solid ${V.rojo}`, paddingBottom: 2 }}>
            <span style={{ flex: 1, fontWeight: 700, fontSize: 14, color: V.rojo }}>Entregadas sin cobrar ({sinCobrar.length})</span>
            <span style={{ fontWeight: 700, fontSize: 14 }}>{euros(suma(sinCobrar))}</span>
          </div>
          <div style={{ fontSize: 12, color: V.gris, margin: '2px 0 6px' }}>De estas no tienes que entregar dinero: pasan a administración.</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {sinCobrar.map((l) => fila(l, <div style={{ fontSize: 12, fontWeight: 700, color: V.rojo }}>{[l.no_cobro ? textoDe(NO_COBRO, l.no_cobro) : l.incidencia ? `Incidencia: ${textoDe(INCIDENCIAS, l.incidencia)}` : null, l.nota].filter(Boolean).join(' · ')}</div>))}
          </div>
        </>
      )}

      {(porRepartir.length > 0 || liquidadas.length > 0) && (
        <div style={{ fontSize: 13, color: V.texto, marginTop: 14, background: '#eef5fc', borderRadius: 12, padding: '8px 10px' }}>
          {porRepartir.length > 0 && (
            <div>
              Te quedan por repartir <b>{porRepartir.length}</b> factura{porRepartir.length === 1 ? '' : 's'} de cobro: <b>{euros(suma(porRepartir))}</b>
            </div>
          )}
          {liquidadas.length > 0 && (
            <div>
              Ya liquidadas en administración: <b>{liquidadas.length}</b>
            </div>
          )}
        </div>
      )}
      <div style={{ fontSize: 12, color: V.gris, marginTop: 10 }}>
        Sale de lo que vas marcando al entregar. Si ves algo mal, abre el pedido en «Repartir» y corrígelo.
      </div>
    </Tarjeta>
  )
}

/**
 * «Añadir a mi caja» (Rober, 11/12/2026): una factura de contado ya entregada que el repartidor cobra después (de otro día
 * u otra ruta), o un abono ya entregado que devuelve en mano. Se busca por número de factura; suma (o resta, si es abono)
 * a lo que tiene que entregar y la Caja de administración la liquida como las demás.
 */
function CobrosPosteriores({ token, consulta, repartidor, posteriores, onCambio }: { token: string; consulta: boolean; repartidor?: string | null; posteriores: CobroPosterior[]; onCambio: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [res, setRes] = useState<CobroPosterior[] | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  const imp = (c: CobroPosterior) => Math.round(((c.total ?? 0) - (c.pagado ?? 0)) * 100) / 100
  const fecha = (c: CobroPosterior) => new Date(`${c.fecha}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })
  const buscar = async () => {
    setFallo(null)
    if (texto.replace(/\D/g, '').length < 4) return setFallo(consulta ? 'Escribe al menos 4 cifras del número de factura, o el nº de albarán.' : 'Escribe el número completo de la factura o del albarán.')
    setOcupado(true)
    try {
      const r = await cobroBuscar(token, texto, repartidor)
      setRes(r)
      if (!r.length) setFallo(`No hay ninguna factura o albarán pendiente de cobro con ese número${consulta ? '' : ' completo'}.`)
    } catch (e) {
      setFallo(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const apuntar = async (c: CobroPosterior, medio: 'efectivo' | 'tarjeta' | 'talon' | null) => {
    // Modo oficina: se guarda en la caja del repartidor de la ruta (Rober, 17/12/2026).
    if (consulta && !repartidor) return setFallo('Esta ruta no tiene repartidor: no se puede apuntar.')
    setFallo(null)
    setOcupado(true)
    try {
      await cobroPosterior(token, c, medio, repartidor)
      setRes(null)
      setTexto('')
      if (medio) setAbierto(false)
      onCambio()
    } catch (e) {
      setFallo(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const caja = (c: CobroPosterior, extra: ReactNode) => (
    <div key={`${c.vt}-${c.vn}`} style={{ background: '#fff', border: '1px solid #d6dfd6', borderRadius: 12, padding: '8px 10px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
        <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.cliente}</span>
        <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, whiteSpace: 'nowrap', color: imp(c) < 0 ? V.rojo : undefined }}>{euros(imp(c))}</span>
      </div>
      <div style={{ fontSize: 12, color: V.gris }}>
        {imp(c) < 0 ? 'Abono' : c.factura ? 'Factura' : 'Albarán'} {c.factura ?? `${c.vt}/${c.vn}`}
        {c.forma_pago ? ` · ${c.forma_pago}` : ''} · {c.suelto ? `venta del ${fecha(c)} · fuera de reparto` : `entregada el ${fecha(c)}`}
        {c.ruta ? ` · ruta ${/^\d+$/.test(c.ruta) ? Number(c.ruta) : c.ruta}` : ''}
      </div>
      {extra}
    </div>
  )
  const boton = (texto: string, onClick: () => void, color = V.verde) => (
    <button type="button" disabled={ocupado} onClick={onClick} style={{ flex: 1, minHeight: 40, borderRadius: 10, border: `2px solid ${color}`, background: '#fff', color, fontWeight: 700, fontSize: 14 }}>
      {texto}
    </button>
  )
  return (
    <div style={{ marginTop: 14 }}>
      {posteriores.length > 0 && (
        <>
          <div style={{ fontWeight: 700, fontSize: 14, color: V.verde, borderBottom: `2px solid ${V.verde}`, paddingBottom: 2, marginBottom: 6 }}>Añadidas a tu caja ({posteriores.length})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {posteriores.map((c) =>
              caja(
                c,
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  <span style={{ flex: 1, fontSize: 12, fontWeight: 700, color: c.medio === 'tarjeta' ? AZUL : c.medio === 'talon' ? MORADO : V.verde }}>
                    {c.medio === 'tarjeta' ? (imp(c) < 0 ? '💳 Descontado en tarjeta' : '💳 Con tarjeta') : c.medio === 'talon' ? '🧾 Con talón' : imp(c) < 0 ? '💶 Devuelto en efectivo' : '💶 En efectivo'}
                  </span>
                  <button type="button" disabled={ocupado} onClick={() => void apuntar(c, null)} style={{ border: 'none', background: 'none', color: V.rojo, fontWeight: 700, fontSize: 13 }}>
                    ✕ Quitar
                  </button>
                </div>,
              ),
            )}
          </div>
        </>
      )}
      {!abierto ? (
        <button type="button" onClick={() => setAbierto(true)} style={{ width: '100%', minHeight: 44, marginTop: 8, borderRadius: 12, border: `2px dashed ${V.verde}`, background: '#f3faf3', color: V.verde, fontWeight: 700, fontSize: 15 }}>
          ➕ Añadir factura o abono a mi caja
        </button>
      ) : (
        <div style={{ marginTop: 8, background: '#f3faf3', borderRadius: 12, padding: 10 }}>
          <div style={{ fontSize: 13, color: V.texto, marginBottom: 6 }}>
            Una factura o albarán que cobras ahora (haya ido o no en un reparto), o un abono que devuelves en mano. Escribe el nº completo de la factura o del albarán:
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              inputMode="numeric"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void buscar()}
              placeholder="Nº de factura"
              style={{ flex: 1, minHeight: 44, borderRadius: 10, border: '1px solid #b8c8b8', padding: '0 10px', fontSize: 16 }}
            />
            <button type="button" disabled={ocupado} onClick={() => void buscar()} style={{ minHeight: 44, borderRadius: 10, border: 'none', background: V.verde, color: '#fff', fontWeight: 700, padding: '0 14px' }}>
              Buscar
            </button>
          </div>
          {res && res.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {res.map((c) =>
                caja(
                  c,
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    {imp(c) < 0 ? (
                      <>
                        {boton('💶 Lo devuelvo en efectivo', () => void apuntar(c, 'efectivo'), V.rojo)}
                        {/* Rober, 17/12/2026: el abono se descuenta del pago con tarjeta de otra factura del cliente. */}
                        {boton('💳 Descontado en tarjeta', () => void apuntar(c, 'tarjeta'), AZUL)}
                      </>
                    ) : (
                      <>
                        {boton('💶 Efectivo', () => void apuntar(c, 'efectivo'))}
                        {boton('💳 Tarjeta', () => void apuntar(c, 'tarjeta'), AZUL)}
                        {boton('🧾 Talón', () => void apuntar(c, 'talon'), MORADO)}
                      </>
                    )}
                  </div>,
                ),
              )}
            </div>
          )}
          {fallo && <div style={{ color: V.rojo, fontSize: 13, marginTop: 6 }}>{fallo}</div>}
          <button type="button" onClick={() => { setAbierto(false); setRes(null); setFallo(null) }} style={{ marginTop: 8, border: 'none', background: 'none', color: V.gris, fontSize: 13 }}>
            Cerrar
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Caja (Rober, 17/11/2026): para quien recibe en administración el dinero de los repartidores. Por cada ruta,
 * las facturas de contado que el repartidor entregó y dice que cobró, y en grande el total que tiene que
 * entregar. Lo que NO cobró no sale aquí: eso es de la vista de rutas («Por cobrar»).
 * Liquidar (18/11/2026): al tocar las facturas contadas y escribir lo que entrega, «Liquidar» lo deja guardado en el
 * ERP (nº de liquidación, quién, cuándo, cuánto) y las facturas salen de la lista. El cobro se sigue apuntando en
 * GeminisWin; hasta que allí queda cobrada, la factura sale en «Falta apuntar en GeminisWin».
 */
function Caja({ token, cobros, hora, error, quien, onRecargar }: { token: string; cobros: PorCobrar[] | null; hora: string | null; error: string | null; quien: string; onRecargar: () => void }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const [contadas, setContadas] = useState<Record<string, boolean>>({})
  const [entrega, setEntrega] = useState('')
  // Cierre del datáfono (22/12/2026): se compara con lo marcado con tarjeta; si no coincide, hay que explicar por qué.
  const [datafono, setDatafono] = useState('')
  const [notaCaja, setNotaCaja] = useState('')
  const [hecha, setHecha] = useState<Liquidacion | null>(null)
  const [hist, setHist] = useState<{ liquidaciones: Liquidacion[]; apuntar: PorApuntar[] } | null>(null)
  const [verApuntar, setVerApuntar] = useState(false)
  const [verHist, setVerHist] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [fallo, setFallo] = useState<string | null>(null)
  const cargarHist = useCallback(() => {
    liquidaciones(token)
      .then(setHist)
      .catch(() => {})
  }, [token])
  useEffect(() => {
    cargarHist()
  }, [cargarHist, cobros])

  // Solo lo que el repartidor marcó como entregado EN LA APP (tiene hora de entrega). Lo que se dio por entregado desde
  // GeminisWin o la oficina no lo ha declarado cobrado nadie: no es dinero que tenga el repartidor (Rober, 28/11/2026:
  // salían facturas de David del 17 y 18/11, Fran del 23 y Mª Luz del 24 sin que ellos dijeran haberlas cobrado).
  // Esas siguen en las incidencias, como «Contado · entregada, sin liquidar todavía».
  // Abonos en negativo: solo los que el repartidor añadió a su caja (Rober, 11/12/2026). Los validados en almacén no salen aquí.
  const enMano = (cobros ?? []).filter((c) => !c.abono && (!!c.hora || !!c.posterior) && ((c.pendiente ?? 0) >= 0 || !!c.posterior) && ((c.contado !== false && tipoPago(c.forma_pago) === 'mano') || !!c.posterior) && !c.no_cobro && !c.incidencia)
  // Ruta compartida: cada repartidor liquida lo que cobró él (c.repartidor = quien marcó la factura).
  const clave = (c: PorCobrar) => `${c.ruta ?? ''}|${c.fecha}|${c.repartidor ?? ''}`
  const rutas = [...new Set(enMano.map(clave))].map((k) => ({ k, filas: enMano.filter((c) => clave(c) === k) }))
  const suma = (fs: { pendiente?: number; importe?: number }[]) => fs.reduce((t, c) => t + (c.pendiente ?? c.importe ?? 0), 0)
  // Efectivo (se entrega en mano) y tarjeta (va al banco por el datáfono: se liquida, pero no se cuenta con el dinero).
  const efectivo = <T extends { medio?: 'efectivo' | 'tarjeta' | 'talon' | null }>(fs: T[]) => fs.filter((c) => !noEsEfectivo(c.medio))
  const tarjeta = <T extends { medio?: 'efectivo' | 'tarjeta' | 'talon' | null }>(fs: T[]) => fs.filter((c) => c.medio === 'tarjeta')
  const talon = <T extends { medio?: 'efectivo' | 'tarjeta' | 'talon' | null }>(fs: T[]) => fs.filter((c) => c.medio === 'talon')
  // Abono del mismo cliente (Rober, 2/12/2026): el abono sin validar de un cliente se descuenta de lo que el repartidor cobró a ESE
  // cliente en efectivo (misma ruta, día y repartidor). Como mucho se descuenta lo cobrado: un abono suelto no resta dinero.
  const abonosDe = (fs: PorCobrar[]) => {
    const claves = new Set(fs.map(clave))
    const res: { cliente: string; importe: number }[] = []
    for (const k of claves) {
      const porCliente = new Map<string, number>()
      // Un abono apuntado en la caja del repartidor ya viene como línea en negativo: no se descuenta otra vez.
      const yaEnLinea = new Set((cobros ?? []).filter((c) => !c.abono).map((c) => `${c.vt}/${c.vn}`))
      for (const a of (cobros ?? []).filter((c) => c.abono && (c.total ?? 0) < 0 && clave(c) === k && !yaEnLinea.has(`${c.vt}/${c.vn}`))) porCliente.set(a.cliente, (porCliente.get(a.cliente) ?? 0) + Math.max(0, Math.abs(a.total ?? 0) - (a.descontado ?? 0)))
      for (const [cli, imp] of porCliente) {
        const cobrado = efectivo(fs.filter((c) => clave(c) === k && c.cliente === cli)).reduce((t, c) => t + (c.pendiente ?? 0), 0)
        const d = Math.min(cobrado, imp)
        if (d > 0.005) res.push({ cliente: cli, importe: Math.round(d * 100) / 100 })
      }
    }
    return res
  }
  const neto = (fs: PorCobrar[]) => Math.round((suma(efectivo(fs)) - abonosDe(fs).reduce((t, d) => t + d.importe, 0)) * 100) / 100
  const hoyIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' })
  const nombreRuta = (c: { ruta: string | null; ruta_nombre: string | null; fecha?: string }) =>
    !c.ruta && c.ruta_nombre ? c.ruta_nombre.toUpperCase() :
    `RUTA ${c.ruta && /^\d+$/.test(c.ruta) ? Number(c.ruta) : (c.ruta ?? '')} · ${c.ruta_nombre ?? ''}` +
    (c.fecha && c.fecha < hoyIso ? ` · del ${new Date(`${c.fecha}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })}` : '')
  const abrir = (k: string | null) => {
    setAbierta(k)
    setContadas({})
    setEntrega('')
    setDatafono('')
    setNotaCaja('')
    setFallo(null)
  }
  const fechaHora = (iso: string) =>
    new Date(iso).toLocaleString('es-ES', { timeZone: 'Atlantic/Canary', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

  // El justificante por WhatsApp (Rober, 17/11/2026: ahorra papel). No lleva firma ni sello: lo que vale es que sale
  // del WhatsApp de administración, con el importe recibido y quién lo recibe. Se abre WhatsApp y quien envía elige
  // el contacto del repartidor.
  const enviarWhatsApp = (titulo: string, repartidor: string | null, filas: { cliente: string | null; factura: string | number | null; vt: string; vn: number; importe: number; medio?: 'efectivo' | 'tarjeta' | 'talon' | null }[], total: number, recibido: number, numero: number | null, en: string) => {
    const conTarjeta = suma(filas.filter((c) => c.medio === 'tarjeta'))
    const conTalon = suma(filas.filter((c) => c.medio === 'talon'))
    const dif = Math.round((recibido - total) * 100) / 100
    const texto = [
      '*OFIPAPEL · Justificante de entrega de cobros*',
      `${titulo}${repartidor ? ` · Repartidor: ${repartidor}` : ''}`,
      `${numero ? `Liquidación nº ${numero} · ` : ''}${fechaHora(en)}`,
      '',
      ...filas.map((c) => `• ${c.cliente ?? ''} — ${c.factura ? `Fra. ${c.factura}` : `Alb. ${c.vt}/${c.vn}`} — ${euros(c.importe)}${c.medio === 'tarjeta' ? ' 💳' : c.medio === 'talon' ? ' 🧾 talón' : ''}`),
      '',
      ...(conTarjeta ? [`Cobrado con tarjeta (no se entrega): ${euros(conTarjeta)}`] : []),
      ...(conTalon ? [`Talones entregados: ${euros(conTalon)}`] : []),
      `Total a entregar en efectivo: *${euros(total)}*`,
      `Entregado: *${euros(recibido)}*${dif === 0 ? ' ✅ Cuadra' : dif < 0 ? ` · Faltan ${euros(-dif)}` : ` · Sobran ${euros(dif)}`}`,
      '',
      `Recibido en administración por ${quien}.`,
    ].join('\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')
  }

  // Liquidación hecha: el recibo con su número, para imprimir o mandar, y deshacer si fue un error.
  if (hecha) {
    const filas = hecha.lineas.map((l) => ({ cliente: l.cliente, factura: l.factura, vt: l.vt, vn: l.vn, importe: l.importe, medio: l.medio ?? null }))
    const hechaTarjeta = suma(filas.filter((c) => c.medio === 'tarjeta'))
    const hechaTalon = suma(filas.filter((c) => c.medio === 'talon'))
    const titulo = nombreRuta({ ruta: hecha.ruta, ruta_nombre: hecha.ruta_nombre })
    const dif = Math.round((hecha.entregado - hecha.esperado) * 100) / 100
    return (
      <Tarjeta style={{ borderTopColor: AZUL }}>
        <button type="button" onClick={() => (setHecha(null), abrir(null), onRecargar())} style={{ background: 'none', border: 'none', color: AZUL, fontSize: 14, fontWeight: 700, padding: '0 0 6px' }}>
          ← Volver a la caja
        </button>
        <div style={{ fontWeight: 700, fontSize: 18, color: hecha.anulada ? V.rojo : V.verde }}>
          {hecha.anulada ? `Liquidación nº ${hecha.id} DESHECHA` : `✔ Liquidación nº ${hecha.id} guardada`}
        </div>
        <div style={{ color: V.gris, fontSize: 13 }}>
          {titulo} · {hecha.repartidor ?? 'Sin repartidor apuntado'} · {fechaHora(hecha.en)}
        </div>
        <div style={{ background: hecha.anulada ? '#999' : V.verde, color: '#fff', borderRadius: 16, padding: '12px 14px', margin: '10px 0', textAlign: 'center' }}>
          <div style={{ fontSize: 13, opacity: 0.85 }}>HA ENTREGADO</div>
          <div style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 40, lineHeight: 1.1 }}>{euros(hecha.entregado)}</div>
          <div style={{ fontSize: 13, opacity: 0.9 }}>
            {hecha.facturas} factura{hecha.facturas === 1 ? '' : 's'} · tenía que entregar {euros(hecha.esperado)} en efectivo
            {dif === 0 ? ' · cuadra' : dif < 0 ? ` · faltan ${euros(-dif)}` : ` · sobran ${euros(dif)}`}
          </div>
          {hechaTarjeta > 0 && <div style={{ fontSize: 13, opacity: 0.9 }}>💳 Con tarjeta: {euros(hechaTarjeta)} (no se entrega)</div>}
          {hechaTalon > 0 && <div style={{ fontSize: 13, opacity: 0.9 }}>🧾 Talones: {euros(hechaTalon)}</div>}
        </div>
        {!hecha.anulada && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <Boton color="#1fa855" onClick={() => enviarWhatsApp(titulo, hecha.repartidor, filas, hecha.esperado, hecha.entregado, hecha.id, hecha.en)} style={{ flex: 1, padding: '12px 6px', fontSize: 15 }}>
                WhatsApp
              </Boton>
              <Boton color={AZUL} onClick={() => window.print()} style={{ flex: 1, padding: '12px 6px', fontSize: 15 }}>
                🖨 Imprimir
              </Boton>
            </div>
            <div style={{ fontSize: 13, color: V.texto, marginTop: 10, background: '#fff6e5', borderRadius: 12, padding: '8px 10px' }}>
              Ahora apunta el cobro de estas facturas en GeminisWin (Pagos Factura). Mientras no esté apuntado allí, salen en «Falta apuntar en GeminisWin».
            </div>
            <button
              type="button"
              disabled={ocupado}
              onClick={async () => {
                if (!window.confirm(`¿Deshacer la liquidación nº ${hecha.id}? Las facturas vuelven a la caja como pendientes de liquidar.`)) return
                setOcupado(true)
                try {
                  await anularLiquidacion(token, hecha.id)
                  setHecha({ ...hecha, anulada: true })
                  cargarHist()
                } catch (e) {
                  setFallo((e as Error).message)
                }
                setOcupado(false)
              }}
              style={{ background: 'none', border: 'none', color: V.rojo, fontSize: 13, marginTop: 10, textDecoration: 'underline' }}
            >
              Deshacer esta liquidación (si te has equivocado)
            </button>
            {fallo && <div style={{ color: V.rojo, marginTop: 6 }}>{fallo}</div>}
            <Justificante ruta={titulo} repartidor={hecha.repartidor} filas={filas} total={hecha.esperado} tarjeta={hechaTarjeta} talon={hechaTalon} recibido={hecha.entregado} numero={hecha.id} en={hecha.en} />
          </>
        )}
      </Tarjeta>
    )
  }

  const sel = rutas.find((r) => r.k === abierta)
  if (sel) {
    const total = neto(sel.filas)
    const descuentosSel = abonosDe(sel.filas)
    const totalTarjeta = suma(tarjeta(sel.filas))
    const totalTalon = suma(talon(sel.filas))
    const marcadas = sel.filas.filter((c) => contadas[`${c.vt}-${c.vn}`])
    const descMarcadas = abonosDe(marcadas).reduce((t, d) => t + d.importe, 0)
    const aLiquidar = marcadas.length ? Math.round((suma(efectivo(marcadas)) - descMarcadas) * 100) / 100 : total
    const recibido = Number(puntoOComa(entrega))
    const hayEntrega = entrega.trim() !== '' && Number.isFinite(recibido) && recibido >= 0
    const dif = hayEntrega ? Math.round((recibido - aLiquidar) * 100) / 100 : 0
    const tarjetaMarcadas = Math.round(suma(tarjeta(marcadas)) * 100) / 100
    const pideDatafono = tarjetaMarcadas > 0
    const valorDatafono = Number(datafono.replace(/\./g, '').replace(',', '.'))
    const hayDatafono = datafono.trim() !== '' && Number.isFinite(valorDatafono) && valorDatafono >= 0
    const difDatafono = pideDatafono && hayDatafono ? Math.round((valorDatafono - tarjetaMarcadas) * 100) / 100 : 0
    const liquidarAhora = async () => {
      if (!marcadas.length) return setFallo('Toca las facturas que te entrega (las que has contado).')
      if (!hayEntrega) return setFallo('Escribe en «Te entrega» el dinero que te da.')
      if (pideDatafono && !hayDatafono) return setFallo('Escribe el total del cierre del datáfono del repartidor.')
      if (difDatafono !== 0 && !notaCaja.trim()) return setFallo('El datáfono no coincide con lo cobrado con tarjeta: revisa las facturas o explica la diferencia en la nota.')
      if (dif !== 0 && !window.confirm(`${dif < 0 ? `Faltan ${euros(-dif)}` : `Sobran ${euros(dif)}`}. ¿Liquidar igualmente? Queda apuntado lo que entregó.`)) return
      setOcupado(true)
      setFallo(null)
      try {
        const r = await liquidar(token, marcadas, recibido, notaCaja.trim() || null, descMarcadas, pideDatafono ? valorDatafono : null)
        const c0 = marcadas[0]
        setHecha({
          id: r.id,
          en: r.en,
          esperado: r.esperado,
          entregado: r.entregado,
          facturas: r.facturas,
          tarjeta: r.tarjeta ?? suma(tarjeta(marcadas)),
          lineas: marcadas.map((c) => ({ rt: c.rt, rn: c.rn, vt: c.vt, vn: c.vn, factura: c.factura == null ? null : String(c.factura), cliente: c.cliente, importe: c.pendiente, medio: c.medio === 'tarjeta' || c.medio === 'talon' ? c.medio : 'efectivo' })),
          nota: notaCaja.trim() || null,
          anulada: false,
          ruta: c0.ruta,
          ruta_nombre: c0.ruta_nombre,
          repartidor: c0.repartidor,
        })
        cargarHist()
      } catch (e) {
        setFallo((e as Error).message)
      }
      setOcupado(false)
    }
    return (
      <Tarjeta style={{ borderTopColor: AZUL }}>
        <button type="button" onClick={() => abrir(null)} style={{ background: 'none', border: 'none', color: AZUL, fontSize: 14, fontWeight: 700, padding: '0 0 6px' }}>
          ← Todas las rutas
        </button>
        <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>{nombreRuta(sel.filas[0])}</div>
        <div style={{ color: V.gris, fontSize: 13 }}>{sel.filas[0].repartidor ?? 'Sin repartidor apuntado'}</div>
        <div style={{ background: V.verde, color: '#fff', borderRadius: 16, padding: '12px 14px', margin: '10px 0', textAlign: 'center' }}>
          <div style={{ fontSize: 13, opacity: 0.85 }}>TIENE QUE ENTREGAR EN EFECTIVO</div>
          <div style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 40, lineHeight: 1.1 }}>{euros(total)}</div>
          <div style={{ fontSize: 13, opacity: 0.85 }}>
            {efectivo(sel.filas).length} factura{efectivo(sel.filas).length === 1 ? '' : 's'} cobrada{efectivo(sel.filas).length === 1 ? '' : 's'} en efectivo
          </div>
        </div>
        {totalTarjeta > 0 && (
          <div style={{ background: '#eef5fc', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span style={{ flex: 1, fontSize: 14, color: AZUL, fontWeight: 700 }}>💳 Con tarjeta ({tarjeta(sel.filas).length}) · no se entrega</span>
            <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: AZUL }}>{euros(totalTarjeta)}</span>
          </div>
        )}
        {totalTalon > 0 && (
          <div style={{ background: '#f3edf8', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span style={{ flex: 1, fontSize: 14, color: MORADO, fontWeight: 700 }}>🧾 Con talón ({talon(sel.filas).length}) · recoge el talón</span>
            <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: MORADO }}>{euros(totalTalon)}</span>
          </div>
        )}
        {descuentosSel.map((d) => (
          <div key={d.cliente} style={{ background: '#fff7e0', borderRadius: 12, padding: '8px 10px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
            <span style={{ flex: 1, fontSize: 13, color: '#7a5a00', fontWeight: 700 }}>↩ Abono descontado a {d.cliente}</span>
            <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, color: '#7a5a00' }}>−{euros(d.importe)}</span>
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'baseline', fontSize: 12, color: V.gris, marginBottom: 4 }}>
          <span style={{ flex: 1 }}>Toca cada factura según la vayas contando.</span>
          <button
            type="button"
            onClick={() => setContadas(Object.fromEntries(sel.filas.map((c) => [`${c.vt}-${c.vn}`, true])))}
            style={{ background: 'none', border: 'none', color: AZUL, fontWeight: 700, fontSize: 13 }}
          >
            Marcar todas
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {sel.filas.map((c) => {
            const k = `${c.vt}-${c.vn}`
            const ok = !!contadas[k]
            return (
              <button
                key={k}
                type="button"
                onClick={() => setContadas((m) => ({ ...m, [k]: !m[k] }))}
                style={{ textAlign: 'left', background: ok ? '#e6f4e6' : '#fff', border: `2px solid ${ok ? V.verdeCl : '#d6dfd6'}`, borderRadius: 12, padding: '8px 10px' }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ width: 18, fontWeight: 700, color: V.verdeCl }}>{ok ? '✔' : ''}</span>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.cliente}</span>
                  <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 16, whiteSpace: 'nowrap' }}>{euros(c.nulo ? c.total : c.pendiente)}</span>
                </div>
                <div style={{ fontSize: 12, color: V.gris, paddingLeft: 24 }}>
                  {c.factura ? `Factura ${c.factura}` : `Albarán ${c.vt}/${c.vn}`}
                  {c.forma_pago ? ` · ${c.forma_pago}` : ''}
                  {c.hora ? ` · entregada ${c.hora}` : ''}
                  {c.medio === 'tarjeta' ? <b style={{ color: AZUL }}> · 💳 tarjeta</b> : c.medio === 'talon' ? <b style={{ color: MORADO }}> · 🧾 talón</b> : ''}
                </div>
              </button>
            )
          })}
        </div>
        <div style={{ fontSize: 13, color: V.texto, marginTop: 8 }}>
          Contadas {marcadas.length} de {sel.filas.length} · <b>{euros(neto(marcadas))}</b> en efectivo
          {tarjeta(marcadas).length ? ` · ${euros(suma(tarjeta(marcadas)))} con tarjeta` : ''}
          {talon(marcadas).length ? ` · ${euros(suma(talon(marcadas)))} en talón` : ''}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Te entrega</span>
          <input
            value={entrega}
            onChange={(e) => setEntrega(e.target.value)}
            inputMode="decimal"
            placeholder="0,00"
            style={{ flex: 1, minWidth: 0, border: '2px solid #cfe0cf', borderRadius: 12, padding: '10px 12px', fontSize: 20, textAlign: 'right', fontFamily: '"IBM Plex Mono", monospace' }}
          />
          <span style={{ fontSize: 18, fontWeight: 700 }}>€</span>
        </div>
        {hayEntrega && (
          <div style={{ fontWeight: 700, fontSize: 18, marginTop: 6, textAlign: 'center', color: dif === 0 ? V.verdeMed : V.rojo }}>
            {dif === 0 ? '✔ Cuadra' : dif < 0 ? `Faltan ${euros(-dif)}` : `Sobran ${euros(dif)}`}
          </div>
        )}
        {pideDatafono && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: AZUL }}>💳 Cierre datáfono</span>
              <input
                value={datafono}
                onChange={(e) => setDatafono(e.target.value)}
                inputMode="decimal"
                placeholder="0,00"
                style={{ flex: 1, minWidth: 0, border: '2px solid #c9dcf0', borderRadius: 12, padding: '10px 12px', fontSize: 20, textAlign: 'right', fontFamily: '"IBM Plex Mono", monospace' }}
              />
              <span style={{ fontSize: 18, fontWeight: 700 }}>€</span>
            </div>
            <div style={{ fontSize: 12, color: V.gris, marginTop: 2 }}>El total del ticket de cierre del datáfono. Con tarjeta marcado: {euros(tarjetaMarcadas)}.</div>
            {hayDatafono && (
              <div style={{ fontWeight: 700, fontSize: 16, marginTop: 4, textAlign: 'center', color: difDatafono === 0 ? V.verdeMed : V.rojo }}>
                {difDatafono === 0 ? '✔ El datáfono cuadra' : `El datáfono no cuadra: ${difDatafono < 0 ? `faltan ${euros(-difDatafono)}` : `sobran ${euros(difDatafono)}`}. Revisa qué factura no se cobró con tarjeta.`}
              </div>
            )}
          </>
        )}
        {(difDatafono !== 0 || notaCaja) && (
          <textarea
            value={notaCaja}
            onChange={(e) => setNotaCaja(e.target.value)}
            placeholder="Nota: por qué no cuadra el datáfono (obligatoria si no cuadra)"
            rows={2}
            style={{ width: '100%', marginTop: 8, border: '2px solid #e8c8c8', borderRadius: 12, padding: '8px 10px', fontSize: 14 }}
          />
        )}
        <Boton color={V.verdeMed} disabled={ocupado || !marcadas.length || !hayEntrega || (pideDatafono && !hayDatafono)} onClick={() => void liquidarAhora()} style={{ width: '100%', marginTop: 12, padding: '14px 6px', fontSize: 17 }}>
          {ocupado ? 'Guardando…' : `✔ Liquidar ${marcadas.length || ''} factura${marcadas.length === 1 ? '' : 's'}`}
        </Boton>
        {fallo && <div style={{ color: V.rojo, marginTop: 6 }}>{fallo}</div>}
        <div style={{ fontSize: 12, color: V.gris, marginTop: 6 }}>
          Toca las facturas que te entrega, escribe el dinero y pulsa <b>Liquidar</b>: queda guardado con un número y las facturas salen de la lista. Después podrás imprimir el justificante o mandarlo por WhatsApp.
        </div>
      </Tarjeta>
    )
  }

  const apuntar = hist?.apuntar ?? []
  const recientes = (hist?.liquidaciones ?? []).filter((q) => !q.anulada)
  return (
    <Tarjeta style={{ borderTopColor: AZUL }}>
      <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>Caja · cobrar a los repartidores</div>
      <div style={{ color: V.gris, fontSize: 13, marginBottom: 10 }}>
        Lo que cada repartidor dice que ha cobrado en mano y aún no está liquidado. Se actualiza sola{hora ? ` · ${hora}` : ''}.
      </div>
      {!cobros && !error && <div style={{ color: V.gris }}>Cargando…</div>}
      {cobros && !rutas.length && <div style={{ color: V.gris }}>Ahora mismo ningún repartidor tiene cobros pendientes de entregar.</div>}
      {rutas.length > 0 && (
        <div style={{ background: '#eef5fc', borderRadius: 14, padding: '8px 12px', marginBottom: 10, display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ flex: 1, fontWeight: 700, color: AZUL }}>
            Total a recibir en efectivo
            {tarjeta(enMano).length ? <span style={{ display: 'block', fontSize: 12, fontWeight: 600 }}>💳 Además {euros(suma(tarjeta(enMano)))} con tarjeta (no se entrega)</span> : null}
            {talon(enMano).length ? <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: MORADO }}>🧾 Y {euros(suma(talon(enMano)))} en talones</span> : null}
          </span>
          <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 22, color: AZUL }}>{euros(neto(enMano))}</span>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* Una tarjeta por repartidor: lo que no liquida se le va acumulando día tras día hasta que lo entrega; sale con su total y cada día aparte. */}
        {[...new Set(rutas.map((r) => r.filas[0].repartidor ?? ''))]
          .map((rc) => ({ rc, dias: rutas.filter((r) => (r.filas[0].repartidor ?? '') === rc).sort((x, y) => x.filas[0].fecha.localeCompare(y.filas[0].fecha) || x.k.localeCompare(y.k)) }))
          .map((gr) => {
            const unico = gr.dias.length === 1
            const todas = gr.dias.flatMap((d) => d.filas)
            const dia = (f: string) => {
              const ayer = new Date(Date.now() - 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' })
              const ddmm = new Date(`${f}T12:00:00`).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })
              return `${f === hoyIso ? 'Hoy' : f === ayer ? 'Ayer' : 'Del'} ${ddmm}`
            }
            if (unico) {
              const r = gr.dias[0]
              return (
                <button key={r.k} type="button" onClick={() => abrir(r.k)} style={{ textAlign: 'left', background: '#fff', border: `2px solid ${AZUL}`, borderRadius: 16, padding: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 17, color: V.verde }}>{nombreRuta(r.filas[0])}</span>
                    <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 20, whiteSpace: 'nowrap' }}>{euros(neto(r.filas))}</span>
                  </div>
                  <div style={{ color: V.gris, fontSize: 13 }}>
                    {r.filas[0].repartidor ?? 'Sin repartidor apuntado'} · {r.filas.length} factura{r.filas.length === 1 ? '' : 's'}
                    {tarjeta(r.filas).length ? ` · 💳 ${euros(suma(tarjeta(r.filas)))} con tarjeta` : ''}
                    {talon(r.filas).length ? ` · 🧾 ${euros(suma(talon(r.filas)))} en talón` : ''}
                  </div>
                </button>
              )
            }
            return (
              <div key={gr.rc} style={{ background: '#fff', border: `2px solid ${AZUL}`, borderRadius: 16, padding: 12 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 17, color: V.verde }}>{todas[0].repartidor ?? 'Sin repartidor apuntado'}</span>
                  <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 20, whiteSpace: 'nowrap' }}>{euros(neto(todas))}</span>
                </div>
                <div style={{ color: V.gris, fontSize: 13, marginBottom: 6 }}>
                  {todas.length} facturas en {gr.dias.length} días · total acumulado
                  {tarjeta(todas).length ? ` · 💳 ${euros(suma(tarjeta(todas)))} con tarjeta` : ''}
                  {talon(todas).length ? ` · 🧾 ${euros(suma(talon(todas)))} en talón` : ''}
                </div>
                {gr.dias.map((d) => (
                  <button key={d.k} type="button" onClick={() => abrir(d.k)} style={{ display: 'flex', alignItems: 'baseline', gap: 6, width: '100%', textAlign: 'left', background: '#eef5fc', border: `1px solid ${AZUL}`, borderRadius: 12, padding: '8px 10px', marginTop: 6 }}>
                    <span style={{ flex: 1, fontWeight: 700, fontSize: 15, color: AZUL }}>
                      {dia(d.filas[0].fecha)}
                      <span style={{ fontWeight: 400, color: V.gris, fontSize: 13 }}> · RUTA {d.filas[0].ruta && /^\d+$/.test(d.filas[0].ruta) ? Number(d.filas[0].ruta) : (d.filas[0].ruta ?? '')} · {d.filas.length} factura{d.filas.length === 1 ? '' : 's'}{tarjeta(d.filas).length ? ` · 💳 ${euros(suma(tarjeta(d.filas)))}` : ''}{talon(d.filas).length ? ` · 🧾 ${euros(suma(talon(d.filas)))}` : ''}</span>
                    </span>
                    <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600, fontSize: 17, whiteSpace: 'nowrap' }}>{euros(neto(d.filas))}</span>
                  </button>
                ))}
              </div>
            )
          })}
      </div>
      {error && <div style={{ color: V.rojo, marginTop: 10 }}>{error}</div>}

      {hist && apuntar.length === 0 && (
        <div style={{ marginTop: 14, background: '#eef5fc', border: `2px solid ${AZUL}`, borderRadius: 16, padding: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 17, color: AZUL }}>Cobradas · falta apuntar en GeminisWin (0)</div>
          <div style={{ color: V.gris, fontSize: 13 }}>Todo lo liquidado aquí ya está cobrado en GeminisWin.</div>
        </div>
      )}
      {apuntar.length > 0 && (
        <div style={{ marginTop: 14, background: '#eef5fc', border: `2px solid ${AZUL}`, borderRadius: 16, overflow: 'hidden' }}>
          <button type="button" onClick={() => setVerApuntar(!verApuntar)} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
              <span style={{ flex: 1, fontWeight: 700, fontSize: 17, color: AZUL }}>Cobradas · falta apuntar en GeminisWin ({apuntar.length})</span>
              <span style={{ fontWeight: 700, fontSize: 16, color: AZUL, whiteSpace: 'nowrap' }}>{euros(suma(apuntar))}</span>
            </div>
            <div style={{ color: V.gris, fontSize: 13 }}>
              Apunta el cobro en GeminisWin (Pagos Factura) a tu ritmo: cada una sale sola en unos minutos · {verApuntar ? 'toca para cerrar' : 'toca para ver la lista'}
            </div>
          </button>
          {verApuntar && (
            <div style={{ padding: '0 10px 10px' }}>
              {apuntar.map((a) => (
                <div key={`${a.vt}-${a.vn}`} style={{ background: '#fff', borderRadius: 10, padding: '6px 8px', marginTop: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.cliente}</span>
                    <span style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{euros(a.importe)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: V.gris }}>{a.factura ? `Factura ${a.factura}` : `Albarán ${a.vt}/${a.vn}`}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {recientes.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <button type="button" onClick={() => setVerHist(!verHist)} style={{ background: 'none', border: 'none', color: AZUL, fontWeight: 700, fontSize: 14, padding: 0 }}>
            {verHist ? '▾' : '▸'} Liquidaciones de los últimos días ({recientes.length})
          </button>
          {verHist && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
              {recientes.map((q) => (
                <button key={q.id} type="button" onClick={() => setHecha(q)} style={{ textAlign: 'left', background: '#fff', border: '1px solid #cfd8e3', borderRadius: 12, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ flex: 1, fontWeight: 700 }}>
                      Nº {q.id} · {nombreRuta(q)}
                    </span>
                    <span style={{ fontFamily: '"IBM Plex Mono", monospace', fontWeight: 600 }}>{euros(q.entregado)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: V.gris }}>
                    {q.repartidor ?? ''} · {fechaHora(q.en)} · {q.facturas} factura{q.facturas === 1 ? '' : 's'}
                    {Math.round((q.entregado - q.esperado) * 100) !== 0 ? ` · tenía que entregar ${euros(q.esperado)}` : ''}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <a
        href="https://web.whatsapp.com"
        target="_blank"
        rel="noopener noreferrer"
        style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, padding: '10px 12px', borderRadius: 14, border: '2px solid #1fa855', textDecoration: 'none', color: V.texto }}
      >
        <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0 }}>
          <path
            fill="#1fa855"
            d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 1.8a8.2 8.2 0 0 1 0 16.4 8.1 8.1 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 0 1 12 3.8Zm-3.2 4c-.2 0-.5 0-.7.3-.3.3-1 1-1 2.3s1 2.7 1.2 2.9c.1.2 2 3.1 4.900 4.300 2.400.9 2.900.8 3.400.7.500 0 1.700-.7 1.900-1.300.2-.700.2-1.200.2-1.300-.1-.2-.3-.2-.6-.4l-2-1c-.3-.1-.5-.1-.7.2l-.9 1.100c-.2.2-.3.2-.6.1a6.700 6.700 0 0 1-3.300-2.900c-.2-.4.300-.400.700-1.300.1-.2 0-.3 0-.5l-.9-2.200c-.2-.5-.4-.5-.6-.5h-.5Z"
          />
        </svg>
        <span style={{ fontSize: 13 }}>
          <b style={{ color: '#1fa855' }}>¿En un ordenador? Abrir WhatsApp Web</b>
          <br />
          Se vincula una sola vez: en el móvil de administración, WhatsApp → Dispositivos vinculados → Vincular, y se escanea el código.
        </span>
      </a>
    </Tarjeta>
  )
}

/**
 * Justificante de entrega de efectivo (Rober, 17/11/2026): el repartidor deja el dinero en administración y
 * se va con este papel firmado y sellado, sin esperar a que se liquide en GeminisWin. Dos copias en la misma
 * hoja: la suya y la de administración. En pantalla no se ve: solo existe al imprimir.
 */
function Justificante({
  ruta,
  repartidor,
  filas,
  total,
  tarjeta = 0,
  talon = 0,
  recibido,
  numero,
  en,
}: {
  ruta: string
  repartidor: string | null
  filas: { cliente: string | null; factura: string | number | null; vt: string; vn: number; importe: number; medio?: 'efectivo' | 'tarjeta' | 'talon' | null }[]
  total: number
  /** Cobrado con tarjeta (no se entrega en mano). */
  tarjeta?: number
  /** Talones entregados (no son efectivo). */
  talon?: number
  recibido: number | null
  numero?: number
  en?: string
}) {
  const ahora = new Date(en ?? Date.now()).toLocaleString('es-ES', { timeZone: 'Atlantic/Canary', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const dif = recibido == null ? 0 : Math.round((recibido - total) * 100) / 100
  const celda: CSSProperties = { padding: '3px 4px', borderBottom: '1px solid #999', fontSize: 12 }
  const copia = (para: string, firmaIzq: string, firmaDer: string) => (
    <div style={{ pageBreakInside: 'avoid', color: '#000', fontFamily: 'Arial, sans-serif', padding: '6px 0' }}>
      <div style={{ display: 'flex', alignItems: 'baseline' }}>
        <b style={{ flex: 1, fontSize: 18 }}>OFIPAPEL</b>
        <span style={{ fontSize: 11 }}>{para}</span>
      </div>
      <div style={{ fontSize: 15, fontWeight: 700, margin: '2px 0 6px' }}>Justificante de entrega de cobros del reparto</div>
      <div style={{ fontSize: 12 }}>
        {numero ? <b>Liquidación nº {numero} · </b> : null}
        <b>{ruta}</b> · Repartidor: <b>{repartidor ?? '______________________'}</b> · {ahora}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <thead>
          <tr>
            <th style={{ ...celda, textAlign: 'left' }}>Cliente</th>
            <th style={{ ...celda, textAlign: 'left' }}>Documento</th>
            <th style={{ ...celda, textAlign: 'right' }}>Importe</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((c) => (
            <tr key={`${c.vt}-${c.vn}`}>
              <td style={celda}>{c.cliente}</td>
              <td style={{ ...celda, whiteSpace: 'nowrap' }}>{c.factura ? `Fra. ${c.factura}` : `Alb. ${c.vt}/${c.vn}`}</td>
              <td style={{ ...celda, textAlign: 'right', whiteSpace: 'nowrap' }}>
                {euros(c.importe)}
                {c.medio === 'tarjeta' ? ' (tarjeta)' : c.medio === 'talon' ? ' (talón)' : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16, marginTop: 6, fontSize: 14 }}>
        <span>
          {filas.length} documento{filas.length === 1 ? '' : 's'} · Total a entregar en efectivo: <b>{euros(total)}</b>
        </span>
      </div>
      {tarjeta > 0 && <div style={{ textAlign: 'right', fontSize: 12 }}>Cobrado con tarjeta (no se entrega): {euros(tarjeta)}</div>}
      {talon > 0 && <div style={{ textAlign: 'right', fontSize: 12 }}>Talones entregados: {euros(talon)}</div>}
      <div style={{ textAlign: 'right', fontSize: 14, marginTop: 2 }}>
        Entregado: <b>{recibido == null ? '______________ €' : euros(recibido)}</b>
        {recibido != null && dif !== 0 ? ` · ${dif < 0 ? 'Faltan' : 'Sobran'} ${euros(Math.abs(dif))}` : ''}
      </div>
      <div style={{ display: 'flex', gap: 24, marginTop: 34, fontSize: 11 }}>
        <div style={{ flex: 1, borderTop: '1px solid #000', paddingTop: 2 }}>{firmaIzq}</div>
        <div style={{ flex: 1, borderTop: '1px solid #000', paddingTop: 2 }}>{firmaDer}</div>
      </div>
      <div style={{ fontSize: 10, marginTop: 4 }}>Acredita la entrega del dinero en administración.</div>
    </div>
  )
  return (
    <div id="justificante-caja">
      <style>{`
        #justificante-caja { display: none; }
        @media print {
          html, body { background: #fff !important; }
          body * { visibility: hidden !important; }
          #justificante-caja, #justificante-caja * { visibility: visible !important; }
          #justificante-caja { display: block; position: absolute; left: 0; top: 0; width: 100%; padding: 0 8px; box-sizing: border-box; }
        }
      `}</style>
      {copia('Ejemplar para el repartidor', 'Recibí — administración (firma y sello)', 'Entregó — repartidor')}
      <div style={{ borderTop: '1px dashed #000', margin: '14px 0', textAlign: 'center', fontSize: 10, color: '#000' }}>✂ cortar por aquí</div>
      {copia('Ejemplar para administración', 'Recibí — administración', 'Entregó — repartidor (firma)')}
    </div>
  )
}

/**
 * «Por cobrar» (Rober y David, 17/11/2026): como una ruta más, en azul, debajo de las demás. Al tocarla se
 * despliega la lista de facturas ya entregadas que siguen con importe pendiente, agrupadas por cómo se
 * cobran. Es informativa: los cobros se apuntan en GeminisWin y la factura sale de aquí sola.
 */
function TarjetaPorCobrar({
  cobros,
  abierta,
  onAbrir,
  titulo = 'POR COBRAR · TODAS LAS RUTAS',
  onValidar,
}: {
  cobros: PorCobrar[]
  abierta: boolean
  onAbrir: () => void
  titulo?: string
  /** Oficina (20/11/2026): validar abonos, facturas a cero y nulos desde la app. */
  onValidar?: (c: PorCobrar) => void
}) {
  // Qué sale y en qué apartado: porCobrar.ts (lo mismo que el cuadro del Control de Repartos del ERP).
  const lista = listaPorCobrar(cobros)
  const grupos = gruposPorCobrar(cobros)
  const suma = sumaPorCobrar
  if (!lista.length) return null
  return (
    <div style={{ background: '#eef5fc', border: `2px solid ${AZUL}`, borderRadius: 16, overflow: 'hidden' }}>
      <button type="button" onClick={onAbrir} style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: 12 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ flex: 1, fontWeight: 700, fontSize: 17, color: AZUL }}>{titulo}</span>
          <span style={{ fontWeight: 700, fontSize: 16, color: AZUL, whiteSpace: 'nowrap' }}>{euros(suma(lista))}</span>
        </div>
        <div style={{ color: V.gris, fontSize: 13 }}>Facturas entregadas con importe pendiente (sin los albaranes a crédito), y abonos, facturas a cero y nulos por validar en almacén · {abierta ? 'toca para cerrar' : 'toca para ver la lista'}</div>
        <div style={{ fontSize: 13, color: V.texto, marginTop: 4 }}>
          {grupos.map((x) => `${x.filas.length} ${x.g.replace('Abonos y facturas a cero · pendientes de validar en almacén', 'abonos/a cero sin validar').replace('Nulos · pendientes de validar en almacén', 'nulos sin validar').replace('Contado · ', '').replace('el repartidor no cobró', 'sin cobrar').replace('entregada, sin liquidar todavía', 'sin liquidar').toLowerCase()}`).join(' · ')}
        </div>
      </button>
      {abierta && (
        <div style={{ padding: '0 10px 10px' }}>
          {grupos.map((x) => (
            <div key={x.g} style={{ marginTop: 8 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, borderBottom: `2px solid ${x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS ? V.rojo : AZUL}`, paddingBottom: 2 }}>
                <span style={{ flex: 1, fontWeight: 700, fontSize: 14, color: x.g.includes('no cobró') || x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS ? V.rojo : AZUL }}>
                  {x.g} ({x.filas.length})
                </span>
                <span style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{euros(x.g === GRUPO_ABONOS || x.g === GRUPO_NULOS ? x.filas.reduce((t, c) => t + (c.total ?? 0), 0) : suma(x.filas))}</span>
              </div>
              {x.filas.map((c) => (
                <div key={`${c.vt}-${c.vn}`} style={{ background: '#fff', borderRadius: 10, padding: '6px 8px', marginTop: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.cliente}</span>
                    <span style={{ fontWeight: 700, fontSize: 14, whiteSpace: 'nowrap' }}>{euros(c.nulo ? c.total : c.pendiente)}</span>
                  </div>
                  <div style={{ fontSize: 12, color: V.gris }}>
                    {c.factura ? `Factura ${c.factura}` : `Albarán ${c.vt}/${c.vn}`}
                    {c.ruta ? ` · Ruta ${/^\d+$/.test(c.ruta) ? Number(c.ruta) : c.ruta}` : ''}
                    {c.repartidor ? ` · ${c.repartidor}` : ''}
                    {c.hora ? ` · ${c.hora}` : ''}
                  </div>
                  <div style={{ fontSize: 12, color: V.texto }}>
                    {c.forma_pago ?? 'Sin forma de pago'}
                    {!c.nulo && c.total != null && Math.abs(c.total - c.pendiente) > 0.005 ? ` · total ${euros(c.total)}` : ''}
                  </div>
                  {(c.no_cobro || c.nota) && (
                    <div style={{ fontSize: 12, fontWeight: 700, color: c.no_cobro ? V.rojo : V.texto }}>
                      {[c.no_cobro ? `No cobró: ${textoDe(NO_COBRO, c.no_cobro)}` : null, c.nota].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  {onValidar && (c.abono || c.nulo) && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
                      <Boton claro onClick={() => onValidar(c)} style={{ padding: '3px 12px', fontSize: 13, borderRadius: 999 }}>
                        ✔ Validar
                      </Boton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
          <div style={{ fontSize: 12, color: V.gris, marginTop: 8 }}>
            El cobro se apunta en GeminisWin: las facturas (contado, transferencias, remesas) salen solas de esta lista cuando allí quedan pagadas o liquidadas. Los abonos, facturas a cero y nulos salen al pulsar «Validar».
          </div>
        </div>
      )}
    </div>
  )
}

// ------------------------------------------------------------------ Aviso de ubicación (obligatorio)
// 4/12/2026 (Rober): 6 de 7 móviles tenían la ubicación denegada en el navegador. El aviso ya no se puede cerrar ni saltar
// (sin «Salir»): el botón pide la ubicación al móvil en el mismo toque (iPhone solo pregunta si es tras un toque) y solo deja
// pasar con el permiso dado. Si el navegador ya la tenía bloqueada no vuelve a preguntar: se explica cómo activarla y se
// comprueba otra vez. Sin señal (código 2/3) el permiso está dado: deja pasar.
/** Repartidores que han entrado sin ubicación en esta sesión de la app (solo en memoria: al recargar se vuelve a pedir). */
const avisoSaltado = new Set<string>()
const pedirUbicacion = () =>
  new Promise<'ok' | 'denegada' | 'no_disponible'>((ok) => {
    if (!('geolocation' in navigator)) return ok('no_disponible')
    navigator.geolocation.getCurrentPosition(
      () => ok('ok'),
      (e) => ok(e.code === 1 ? 'denegada' : 'ok'),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 15_000 },
    )
  })
const permisoUbicacion = async (): Promise<PermissionState | null> => {
  // App Android: el permiso lo gestiona Android; si ya está dado, pedir la posición no pregunta nada.
  if (esAppNativa()) return (await pedirUbicacion()) === 'ok' ? 'granted' : 'denied'
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state
  } catch {
    return null
  }
}

function AvisoUbicacion({ sesion, onLeido, onCaducada }: { sesion: Sesion; onLeido: () => void; onCaducada: () => void }) {
  const [estado, setEstado] = useState<'comprobando' | 'leer' | 'enviando' | 'bloqueada'>('comprobando')
  const [error, setError] = useState<string | null>(null)
  const hecho = useCallback(() => {
    guardar(`reparto.aviso.${sesion.repartidor}`, AVISO_VERSION)
    onLeido()
  }, [sesion.repartidor, onLeido])
  // Ya leído (en este u otro móvil) y con la ubicación permitida en ESTE móvil: no se vuelve a enseñar.
  useEffect(() => {
    Promise.all([avisoUbicacion(sesion.token, AVISO_VERSION), permisoUbicacion()])
      .then(([r, p]) => (r.leido && p === 'granted' ? hecho() : setEstado('leer')))
      .catch((e: ErrorApp) => (e.caducada ? onCaducada() : setEstado('leer')))
  }, [sesion.token, hecho, onCaducada])
  const aceptar = useCallback(async () => {
    setEstado('enviando')
    setError(null)
    const ubic = await pedirUbicacion()
    if (ubic !== 'ok') {
      gpsEstadoServidor(sesion.token, ubic === 'denegada' ? 'bloqueada' : 'no_disponible', navigator.userAgent).catch(() => {})
      return setEstado('bloqueada')
    }
    try {
      await avisoUbicacion(sesion.token, AVISO_VERSION, true)
      gpsEstadoServidor(sesion.token, 'activa', navigator.userAgent).catch(() => {})
      hecho()
    } catch (e) {
      const err = e as ErrorApp
      if (err.caducada) return onCaducada()
      setError(err.red ? 'Sin conexión: hace falta cobertura para confirmar la lectura.' : err.message)
      setEstado('leer')
    }
  }, [sesion.token, hecho, onCaducada])
  // Bloqueada: en cuanto la activa en los ajustes (o vuelve a la app), se comprueba sola.
  useEffect(() => {
    if (estado !== 'bloqueada') return
    const mirar = async () => {
      if (document.visibilityState === 'visible' && (await permisoUbicacion()) === 'granted') void aceptar()
    }
    const t = setInterval(() => void mirar(), 3000)
    document.addEventListener('visibilitychange', mirar)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', mirar)
    }
  }, [estado, aceptar])
  const iphone = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  return (
    <>
      <Cabecera sub={sesion.nombre.toUpperCase()} />
      <Tarjeta style={estado === 'bloqueada' ? { borderTopColor: V.rojo } : undefined}>
        <div style={{ fontWeight: 700, fontSize: 20, color: estado === 'bloqueada' ? V.rojo : V.verde, marginBottom: 10 }}>
          📍 {estado === 'bloqueada' ? 'Falta activar la ubicación' : AVISO_TITULO}
        </div>
        {estado === 'comprobando' ? (
          <div style={{ color: V.gris }}>Un momento…</div>
        ) : estado === 'bloqueada' ? (
          <>
            <div style={{ fontSize: 15, lineHeight: 1.45, marginBottom: 10 }}>
              Este móvil tiene la ubicación bloqueada para la app. Sin ella no se puede seguir. Actívala así:
            </div>
            {esAppNativa() ? (
              <>
                <ol style={{ fontSize: 15, lineHeight: 1.5, paddingLeft: 20, margin: '0 0 12px' }}>
                  <li>Pulsa <b>«Abrir ajustes»</b> → <b>Permisos</b> → <b>Ubicación</b> → <b>Permitir solo mientras se usa la app</b>.</li>
                  <li>Enciende la ubicación del móvil (desliza desde arriba → <b>Ubicación</b>).</li>
                  <li>Vuelve aquí y pulsa el botón verde.</li>
                </ol>
                <Boton claro onClick={() => void abrirAjustesNativos()} style={{ width: '100%', marginBottom: 8 }}>
                  Abrir ajustes
                </Boton>
              </>
            ) : iphone ? (
              <ol style={{ fontSize: 15, lineHeight: 1.5, paddingLeft: 20, margin: '0 0 12px' }}>
                <li>Ajustes → Privacidad y seguridad → <b>Localización</b>: activada.</li>
                <li>En esa misma lista: <b>Safari</b> (o Chrome) → <b>Mientras se usa la app</b>.</li>
                <li>Ajustes → Safari → <b>Ubicación</b> → <b>Permitir</b>.</li>
                <li>
                  <b>Importante:</b> en Safari, con la app abierta, toca <b>«aA»</b> (o el icono a la izquierda de la dirección) → <b>Ajustes del sitio web</b> → <b>Ubicación</b> → <b>Permitir</b>.
                </li>
                <li>Cierra la pestaña de Safari, vuelve a abrir la app y pulsa el botón verde.</li>
              </ol>
            ) : (
              <ol style={{ fontSize: 15, lineHeight: 1.5, paddingLeft: 20, margin: '0 0 12px' }}>
                <li>Toca el <b>candado 🔒</b> (o los ajustes) junto a la dirección web → <b>Permisos</b> → <b>Ubicación</b> → <b>Permitir</b>.</li>
                <li>Si no sale: Ajustes del móvil → Aplicaciones → <b>Chrome</b> → Permisos → <b>Ubicación</b> → <b>Permitir</b>.</li>
                <li>Enciende la ubicación del móvil (desliza desde arriba → <b>Ubicación</b>).</li>
                <li>Vuelve aquí y pulsa el botón verde.</li>
              </ol>
            )}
            <Boton onClick={() => void aceptar()} style={{ width: '100%', marginBottom: 8 }}>
              Ya la he activado
            </Boton>
            <Boton claro onClick={() => window.location.reload()} style={{ width: '100%', marginBottom: 8 }}>
              Recargar la app
            </Boton>
            {/* 4/12/2026: hay móviles que siguen denegando aunque se active todo; no pueden quedarse sin repartir. Entran
                para esta sesión (se vuelve a pedir la próxima vez) y en Control de repartos sale «ubicación BLOQUEADA». */}
            <button
              onClick={() => {
                avisoSaltado.add(sesion.repartidor)
                onLeido()
              }}
              style={{ width: '100%', background: 'none', border: 'none', color: V.gris, textDecoration: 'underline', fontSize: 14, padding: 8, cursor: 'pointer' }}
            >
              Entrar sin ubicación (la oficina lo verá)
            </button>
          </>
        ) : (
          <>
            {AVISO_PUNTOS.map(([t, d]) => (
              <div key={t} style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 700, color: V.verde, fontSize: 15 }}>{t}</div>
                <div style={{ fontSize: 15, lineHeight: 1.35 }}>{d}</div>
              </div>
            ))}
            <div style={{ fontSize: 12.5, color: V.gris, lineHeight: 1.35, margin: '12px 0' }}>{AVISO_PIE}</div>
            {error && <div style={{ color: V.rojo, marginBottom: 10 }}>{error}</div>}
            <Boton disabled={estado === 'enviando'} onClick={() => void aceptar()} style={{ width: '100%' }}>
              {estado === 'enviando' ? 'Activando la ubicación…' : 'Aceptar'}
            </Boton>
            <div style={{ fontSize: 13, color: V.gris, marginTop: 8, textAlign: 'center' }}>Si el móvil pregunta, pulsa <b>Permitir</b>.</div>
          </>
        )}
      </Tarjeta>
    </>
  )
}

// ------------------------------------------------------------------ Entrada: nombre + PIN
function Entrada({ onEntrar }: { onEntrar: (s: Sesion) => void }) {
  const [lista, setLista] = useState<{ codigo: string; nombre: string }[] | null>(null)
  const [quien, setQuien] = useState<{ codigo: string; nombre: string } | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const [ahora, setAhora] = useState(new Date())

  useEffect(() => {
    const t = setInterval(() => setAhora(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    repartidores()
      .then((l) => {
        setLista(l)
        // Desde Fichaje se puede abrir con el repartidor ya elegido: /repartidor?r=CODIGO
        // …o desde Fichaje con su nombre: /repartidor?n=Nombre Apellidos (se busca por nombre; el PIN sigue haciendo falta)
        const q = new URLSearchParams(location.search)
        const r = q.get('r')
        const nom = normal(q.get('n') ?? '')
        const encontrado = r
          ? l.find((x) => x.codigo === r)
          : nom
            ? (l.find((x) => normal(x.nombre) === nom) ?? l.find((x) => nom.split(' ').includes(normal(x.nombre).split(' ')[0])))
            : null
        if (encontrado) setQuien(encontrado)
      })
      .catch((e: ErrorApp) => setError(e.red ? 'Sin conexión. Prueba otra vez cuando tengas cobertura.' : e.message))
  }, [])

  // PIN de 4 a 8 cifras: se teclea y se pulsa «Entrar». Con el PIN inicial (o si lo pide), antes de pasar se elige uno nuevo.
  const [quiereCambiar, setQuiereCambiar] = useState(false)
  const [paso, setPaso] = useState<'pin' | 'nuevo' | 'repite'>('pin')
  const [pendiente, setPendiente] = useState<{ sesion: Sesion; actual: string; motivo: MotivoPin | null; min: number } | null>(null)
  const [nuevo, setNuevo] = useState('')
  const minimo = paso === 'pin' ? 4 : (pendiente?.min ?? 4)

  const volver = () => {
    if (pendiente) cerrarSesion(pendiente.sesion.token)
    setQuien(null)
    setPin('')
    setError(null)
    setPaso('pin')
    setPendiente(null)
    setNuevo('')
    setQuiereCambiar(false)
  }
  const pulsar = (d: string) => {
    if (cargando) return
    setPin((p) => (p + d).slice(0, 8))
    setError(null)
  }
  const aceptar = async () => {
    if (cargando || pin.length < minimo || !quien) return
    if (paso === 'pin') {
      setCargando(true)
      try {
        const r = await entrar(quien.codigo, pin)
        if (r.debeCambiar || quiereCambiar) {
          setPendiente({ sesion: r.sesion, actual: pin, motivo: r.motivo, min: r.minCifras })
          setPaso('nuevo')
          setPin('')
        } else onEntrar(r.sesion)
      } catch (e) {
        setError((e as Error).message)
        setPin('')
      } finally {
        setCargando(false)
      }
    } else if (paso === 'nuevo') {
      if (pendiente && pin === pendiente.actual) {
        setError('El PIN nuevo tiene que ser distinto del que tenías.')
        setPin('')
        return
      }
      setNuevo(pin)
      setPin('')
      setPaso('repite')
    } else if (pendiente) {
      if (pin !== nuevo) {
        setError('No coincide. Empieza otra vez con el PIN nuevo.')
        setPin('')
        setNuevo('')
        setPaso('nuevo')
        return
      }
      setCargando(true)
      try {
        await cambiarPin(pendiente.sesion.token, pendiente.actual, nuevo)
        guardarSesion(pendiente.sesion)
        onEntrar(pendiente.sesion)
      } catch (e) {
        setError((e as ErrorApp).red ? 'Sin conexión: inténtalo con cobertura.' : (e as Error).message)
        setPin('')
        setNuevo('')
        setPaso('nuevo')
      } finally {
        setCargando(false)
      }
    }
  }
  const rotulo =
    paso === 'pin'
      ? quiereCambiar
        ? 'Pon primero tu PIN de ahora'
        : 'Pon tu PIN y pulsa Entrar'
      : paso === 'nuevo'
        ? `Elige tu PIN nuevo: ${minimo > 4 ? '6 u 8' : '4, 6 u 8'} cifras`
        : 'Repite el PIN nuevo'

  return (
    <>
      <Cabecera />
      <Tarjeta>
        <div style={{ fontFamily: '"IBM Plex Mono", monospace', fontSize: 40, fontWeight: 600, color: V.verde, textAlign: 'center' }}>
          {ahora.toLocaleTimeString('es-ES', { timeZone: 'Atlantic/Canary' })}
        </div>
        <div style={{ textAlign: 'center', color: V.verdeMed, fontWeight: 500, textTransform: 'capitalize' }}>
          {ahora.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Atlantic/Canary' })}
        </div>
      </Tarjeta>
      {!quien ? (
        <Tarjeta>
          <div style={{ textAlign: 'center', color: V.gris, marginBottom: 12 }}>Toca tu nombre</div>
          <PendienteDeOtros />
          {!lista && !error && <div style={{ textAlign: 'center', color: V.gris }}>Cargando…</div>}
          {lista && !lista.length && <div style={{ textAlign: 'center', color: V.gris }}>Aún no hay repartidores con PIN. Pídelo en la oficina.</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {lista?.map((r) => (
              <Boton key={r.codigo} claro onClick={() => setQuien(r)} style={{ padding: '16px 10px' }}>
                {r.nombre}
              </Boton>
            ))}
          </div>
          {error && <div style={{ color: V.rojo, textAlign: 'center', marginTop: 10 }}>{error}</div>}
        </Tarjeta>
      ) : (
        <Tarjeta>
          <div style={{ textAlign: 'center', fontWeight: 700, fontSize: 20, color: V.verde }}>Hola, {quien.nombre}</div>
          {paso !== 'pin' && (
            <div style={{ background: '#fff7e0', border: `1px solid ${V.naranja}`, borderRadius: 12, padding: '8px 12px', fontSize: 14, margin: '8px 0' }}>
              🔑 {pendiente?.motivo === 'facil'
                ? 'Tu PIN es demasiado fácil de adivinar: tienes que poner otro (ni repetidos, ni seguidos, ni un año).'
                : pendiente?.motivo === 'corto'
                  ? 'Ahora en oficina y Caja el PIN tiene que tener al menos 6 cifras.'
                  : pendiente?.motivo === 'primera_vez'
                    ? 'Es la primera vez que entras: tienes que poner un PIN tuyo.'
                    : 'Vas a cambiar tu PIN.'}{' '}
              Que no lo sepa nadie más.
            </div>
          )}
          <div style={{ textAlign: 'center', color: paso === 'pin' ? V.gris : V.verde, fontWeight: paso === 'pin' ? 400 : 700, marginBottom: 10 }}>{rotulo}</div>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginBottom: 14, minHeight: 18 }}>
            {Array.from({ length: Math.max(minimo, pin.length) }, (_, i) => (
              <span key={i} style={{ width: 18, height: 18, borderRadius: 9, background: i < pin.length ? V.verdeMed : '#dfe8df' }} />
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10 }}>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <Boton key={d} claro onClick={() => pulsar(d)} style={{ fontSize: 26, padding: '14px 0' }}>
                {d}
              </Boton>
            ))}
            <Boton claro color={V.gris} onClick={volver} style={{ fontSize: 14 }}>
              No soy yo
            </Boton>
            <Boton claro onClick={() => pulsar('0')} style={{ fontSize: 26, padding: '14px 0' }}>
              0
            </Boton>
            <Boton claro color={V.gris} onClick={() => setPin(pin.slice(0, -1))} style={{ fontSize: 22 }}>
              ⌫
            </Boton>
          </div>
          <Boton disabled={cargando || pin.length < minimo || (paso !== 'pin' && pin.length % 2 === 1)} onClick={aceptar} style={{ width: '100%', marginTop: 12, fontSize: 20, padding: '14px 0' }}>
            {cargando ? 'Un momento…' : paso === 'pin' ? 'Entrar' : paso === 'nuevo' ? 'Siguiente' : 'Guardar y entrar'}
          </Boton>
          {error && <div style={{ color: V.rojo, textAlign: 'center', marginTop: 10, fontWeight: 600 }}>{error}</div>}
          {paso === 'pin' && (
            <div style={{ textAlign: 'center', marginTop: 10 }}>
              <button
                type="button"
                onClick={() => (setQuiereCambiar(!quiereCambiar), setPin(''), setError(null))}
                style={{ background: 'none', border: 'none', color: V.verdeMed, fontSize: 15, textDecoration: 'underline', padding: 8 }}
              >
                {quiereCambiar ? 'No, solo quiero entrar' : '🔑 Cambiar mi PIN'}
              </button>
            </div>
          )}
        </Tarjeta>
      )}
    </>
  )
}

/** En este móvil hay entregas de otro repartidor sin enviar: no se mandan a nombre de quien entra ahora. */
function PendienteDeOtros({ repartidor }: { repartidor?: string }) {
  const [otros, setOtros] = useState(() => colaDeOtros(repartidor))
  useEffect(() => {
    const t = setInterval(() => setOtros(colaDeOtros(repartidor)), 10_000)
    return () => clearInterval(t)
  }, [repartidor])
  if (!otros.length) return null
  return (
    <div style={{ background: '#fff7e0', border: `1px solid ${V.naranja}`, borderRadius: 12, padding: '8px 12px', fontSize: 14, marginBottom: 12 }}>
      {otros.map((o) => (
        <div key={o.nombre}>
          📶 <b>{o.nombre}</b> dejó {o.n} cambio(s) sin enviar en este móvil. Se mandan a su nombre al volver la cobertura; si no se van, tiene que entrar aquí con su PIN.
        </div>
      ))}
    </div>
  )
}

// ------------------------------------------------------------------ Elegir ruta
function ElegirRuta({ sesion, onElegir, onSalir, onCaducada }: { sesion: Sesion; onElegir: (r: RepartoApp) => void; onSalir: () => void; onCaducada: () => void }) {
  const [lista, setLista] = useState<RepartoApp[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmarVehiculo, setConfirmarVehiculo] = useState<RepartoApp | null>(null)
  useEffect(() => {
    cargarRepartos(sesion.token)
      .then(setLista)
      .catch((e: ErrorApp) => (e.caducada ? onCaducada() : setError(e.red ? 'Sin conexión.' : e.message)))
  }, [sesion.token, onCaducada])
  if (confirmarVehiculo)
    return (
      <>
        <Cabecera sub={sesion.nombre.toUpperCase()} derecha={<BotonCabecera onClick={() => setConfirmarVehiculo(null)}>Rutas</BotonCabecera>} />
        <ConfirmarVehiculo
          sesion={sesion}
          reparto={confirmarVehiculo}
          onHecho={() => {
            const r = confirmarVehiculo
            setConfirmarVehiculo(null)
            onElegir({ ...r, vehiculo_confirmado: true })
          }}
          onCaducada={onCaducada}
        />
      </>
    )
  return (
    <>
      <Cabecera sub={sesion.nombre.toUpperCase()} derecha={<BotonCabecera onClick={onSalir}>Salir</BotonCabecera>} />
      <CajaFichaje sesion={sesion} />
      <AvisosTraspaso sesion={sesion} />
      <Tarjeta>
        <PendienteDeOtros repartidor={sesion.repartidor} />
        <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>Elige tu ruta de hoy</div>
        <div style={{ color: V.gris, fontSize: 13, marginBottom: 10 }}>
          Toca la ruta que vas a repartir. Al cogerla pasa a ser tuya. Si vas a llevar pedidos de la ruta de un compañero, toca su ruta para compartirla: la lleváis los dos y cada uno entrega lo que cobra.
        </div>
        {!lista && !error && <div style={{ color: V.gris }}>Cargando…</div>}
        {lista && !lista.length && <div style={{ color: V.gris }}>No hay rutas abiertas para ti. Si esperabas una, avisa en la oficina.</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {lista?.map((r) => (
            <button
              key={`${r.tienda}-${r.numero}`}
              type="button"
              onClick={async () => {
                if (!r.mio && r.de) {
                  if (!window.confirm(`¿Compartes la ${nombreRuta(r.ruta, r.ruta_nombre)} con ${r.de}? La llevaréis los dos: cada uno marca los pedidos que entrega y liquida lo que cobra.`)) return
                  try {
                    await compartir(sesion.token, r.tienda, r.numero)
                  } catch (e) {
                    const x = e as ErrorApp
                    if (x.caducada) return onCaducada()
                    return setError(x.red ? 'Sin conexión.' : x.message)
                  }
                  return onElegir({ ...r, mio: true })
                }
                if (!r.mio && !window.confirm(`¿Coges la ${nombreRuta(r.ruta, r.ruta_nombre)}${r.manana ? ' (mañana)' : ''}? Será tuya. Si te equivocas, dentro puedes soltarla.`)) return
                // Cada día, al empezar la ruta, confirma el vehículo (Rober, 9/12/2026).
                if (!r.manana && !r.vehiculo_confirmado) return setConfirmarVehiculo(r)
                onElegir(r)
              }}
              style={{ textAlign: 'left', background: r.mio ? V.pale : '#fff', border: `2px ${!r.mio && r.de ? 'dashed' : 'solid'} ${r.mio ? V.verdeMed : '#cfe0cf'}`, borderRadius: 16, padding: 14 }}
            >
              <div style={{ fontSize: 18, color: V.verde }}>
                🚚 {r.ruta && <b style={{ fontWeight: 800 }}>RUTA {/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta}</b>}
                {r.ruta && r.ruta_nombre ? ' · ' : ''}
                <span style={{ fontWeight: 500 }}>{r.ruta_nombre ?? (r.ruta ? '' : 'Sin ruta')}</span>
              </div>
              <div style={{ color: V.gris, fontSize: 14 }}>
                {r.manana ? 'Mañana · ' : ''}
                {r.pedidos} pedidos · {r.pendientes} por entregar
                {r.mio ? (r.de ? ` · COMPARTIDA con ${r.de}${r.con ? ` + ${r.con}` : ''}` : r.con ? ` · TUYA, compartida con ${r.con}` : ' · TUYA') : r.de ? ` · la lleva ${r.de}${r.con ? ` + ${r.con}` : ''} · toca para compartirla` : ' · libre'}
              </div>
            </button>
          ))}
        </div>
        {error && <div style={{ color: V.rojo, marginTop: 10 }}>{error}</div>}
      </Tarjeta>
    </>
  )
}

// ------------------------------------------------------------------ Ruta
type Hoja = { tipo: 'incidencia' | 'no_entregado' | 'cobro' | 'ruta' | 'telefono'; linea: LineaApp } | null

function Ruta({ sesion, reparto, consulta = false, onVolver, onCaducada }: { sesion: Sesion; reparto: RepartoApp; consulta?: boolean; onVolver: () => void; onCaducada: () => void }) {
  const [datos, setDatos] = useState(() => lineasEnCache(reparto.tienda, reparto.numero))
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  useEffect(() => {
    const a = avisosCola(sesion.repartidor)
    if (a.length) setAviso(`Al enviar lo que tenías pendiente: ${a.join(' · ')}`)
  }, [sesion.repartidor])
  const [abierta, setAbierta] = useState<string | null>(null)
  const [hoja, setHoja] = useState<Hoja>(null)
  const [cogiendo, setCogiendo] = useState(false)
  const [anadiendo, setAnadiendo] = useState(false)
  const [pendientesCola, setPendientesCola] = useState(() => colaDe(sesion.repartidor).length)
  const [modo, setModo] = useState<'comprobar' | 'repartir'>(() => (leer<string>(`reparto.modo.${reparto.tienda}-${reparto.numero}`) as 'comprobar' | 'repartir') ?? 'comprobar')
  // Tercera pestaña (Rober, 17/11/2026): la caja del repartidor, qué ha cobrado y cuánto tiene que entregar.
  const [caja, setCaja] = useState(false)
  // Quien dijo «Ahora no» antes del 26/11/2026 vuelve a ver el aviso una vez (Rober): «reparto.gps.v2» marca que ya se le preguntó de nuevo.
  // Ubicación SIEMPRE (Rober, 27/11/2026): sin aviso propio ni «Ahora no». Al abrir la ruta se pide directamente;
  // la única pregunta es la del móvil (no se puede saltar: es del navegador). El estado se manda a la oficina
  // (Control de repartos) para saber quién la tiene bloqueada.
  const gps = 'si' as const
  useEffect(() => guardar('reparto.gps', 'si'), [])
  const [gpsEstado, setGpsEstadoLocal] = useState<'activa' | 'bloqueada' | 'sin_senal' | 'no_disponible' | null>(null)
  const gpsEnviado = useRef<string | null>(null)
  const ponerGps = useCallback(
    (e: 'activa' | 'bloqueada' | 'sin_senal' | 'no_disponible') => {
      setGpsEstadoLocal(e)
      if (gpsEnviado.current === e) return
      gpsEnviado.current = e
      gpsEstadoServidor(sesion.token, e, navigator.userAgent).catch(() => (gpsEnviado.current = null))
    },
    [sesion.token],
  )
  // Fichaje: sin la entrada fichada hoy no se puede entregar (sí ver, comprobar, ordenar y cambiar de ruta).
  const [fichaje, setFichaje] = useState<EstadoFichaje | 'comprobando' | 'sin_conexion'>(() => (consulta ? 'sin_fichar' : (estadoGuardado(sesion.repartidor) ?? 'comprobando')))
  // Lo pregunta la caja de fichar (CajaFichaje), una sola consulta para las dos cosas. null = no se ha podido comprobar.
  const alFichaje = useCallback(
    (e: EstadoFichaje | null) => {
      if (e === 'salida') borrarListas() // fin de la jornada: las direcciones y teléfonos no se quedan en el móvil
      setFichaje(e ?? estadoGuardado(sesion.repartidor) ?? 'sin_conexion')
    },
    [sesion.repartidor],
  )
  const puedeEntregar = fichaje === 'trabajando' || fichaje === 'sin_vinculo'

  // Los pedidos que ya lleva un compañero (pasados y aceptados) salen de la lista; quedan anotados al final.
  const pasados = useMemo(() => (datos?.lineas ?? []).filter((l) => l.traspaso?.estado === 'aceptado'), [datos])
  const ls = useMemo(() => (datos?.lineas ?? []).filter((l) => l.traspaso?.estado !== 'aceptado'), [datos])
  // Ruta compartida (Rober, 27/11/2026): cada repartidor ve qué albaranes lleva él (los que comprueba) y, al
  // repartir, por defecto solo los suyos y los que nadie ha cogido.
  const compartida = !!(reparto.de || reparto.con) || ls.some((l) => l.asignado_a && l.asignado_a !== sesion.repartidor)
  // En modo oficina no hay «míos»: la oficina no es el repartidor y el filtro dejaba la lista vacía (Rober, 7/12/2026).
  const [soloMios, setSoloMios] = useState(!consulta)
  const clave = (l: LineaApp) => `${l.vt}-${l.vn}`

  const recargar = useCallback(async () => {
    try {
      const r = await cargarLineas(sesion.token, reparto.tienda, reparto.numero)
      setDatos(r)
      setError(null)
    } catch (e) {
      const err = e as ErrorApp
      if (err.caducada) onCaducada()
      else if (err.red) setAviso('Sin conexión: trabajas con la última lista guardada.')
      // El móvil recordaba el reparto de ayer (ya cerrado) y se quedaba en él sin cargar el de hoy: se vuelve a la lista de rutas.
      else if (/ya está cerrado|no la llevas tú|no existe/i.test(err.message)) onVolver()
      else setError(err.message)
    }
  }, [sesion.token, reparto.tienda, reparto.numero, onCaducada, onVolver])

  const enviar = useCallback(async () => {
    const r = await enviarCola(sesion)
    setPendientesCola(r.pendientes)
    if (r.caducada) return onCaducada()
    if (r.errores.length) {
      setAviso(r.errores.join(' · '))
      void recargar()
    }
  }, [sesion, onCaducada, recargar])

  useEffect(() => {
    void (async () => {
      await enviar()
      await recargar()
    })()
    const t = setInterval(() => void enviar(), 20_000)
    const online = () => void enviar().then(recargar)
    window.addEventListener('online', online)
    return () => {
      clearInterval(t)
      window.removeEventListener('online', online)
    }
  }, [enviar, recargar])

  // Posición para la pantalla de pedidos: solo mientras la ruta está abierta y si el repartidor ha aceptado.
  // Un solo aviso de ubicación (25/11/2026, Rober): sirve para el mapa y para marcar la posición de cada entrega.
  //  · Cada 100 s como mucho mientras la app está abierta y se mueve.
  //  · Además, al instante: cuando se desbloquea el móvil / se vuelve a la app y cada vez que se marca un pedido (enviarPos(true)),
  //    para que en el mapa quede por dónde va aunque pase un rato sin avisos.
  const ultimaPos = useRef<{ lat: number; lng: number; precision: number | null } | null>(null)
  const ultimoEnvioPos = useRef(0)
  const enviarPos = useCallback(
    (ahoraMismo = false) => {
      const p = ultimaPos.current
      if (!p) return
      // App Android: cada 30 s y por el HTTP nativo (sigue con la pantalla apagada). Web: cada 100 s.
      const nativa = esAppNativa()
      if (!ahoraMismo && Date.now() - ultimoEnvioPos.current < (nativa ? 30_000 : 100_000)) return
      ultimoEnvioPos.current = Date.now()
      if (nativa) {
        rpcNativa('fn_app_rep_posicion', { p_token: sesion.token, p_tienda: reparto.tienda, p_numero: reparto.numero, p_lat: p.lat, p_lng: p.lng, p_precision: p.precision }).catch(() => {})
        return
      }
      posicion(sesion.token, reparto.tienda, reparto.numero, p.lat, p.lng, p.precision).catch(() => {})
    },
    [sesion.token, reparto.tienda, reparto.numero],
  )
  useEffect(() => {
    if (consulta) return // la oficina mirando: ni GPS ni posición en el mapa
    if (esAppNativa()) {
      // App Android: servicio nativo de ubicación, también con la pantalla apagada (nativo.ts).
      return vigilarNativo(
        (p) => {
          ultimaPos.current = { lat: p.latitude, lng: p.longitude, precision: p.accuracy }
          ponerGps('activa')
          enviarPos()
        },
        (codigo) => ponerGps(codigo === 'NOT_AUTHORIZED' ? 'bloqueada' : 'sin_senal'),
      )
    }
    if (!('geolocation' in navigator)) return ponerGps('no_disponible')
    const id = navigator.geolocation.watchPosition(
      (p) => {
        ultimaPos.current = { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }
        ponerGps('activa')
        enviarPos()
      },
      (err) => ponerGps(err.code === 1 ? 'bloqueada' : 'sin_senal'),
      { enableHighAccuracy: false, maximumAge: 30_000, timeout: 60_000 },
    )
    // Al volver a la app (desbloquear el móvil, cambiar de aplicación): se pide la posición de ahora y se manda.
    const vuelve = () => {
      if (document.visibilityState !== 'visible') return
      navigator.geolocation.getCurrentPosition(
        (p) => {
          ultimaPos.current = { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }
          enviarPos(true)
        },
        () => enviarPos(true),
        { enableHighAccuracy: false, maximumAge: 15_000, timeout: 8_000 },
      )
    }
    document.addEventListener('visibilitychange', vuelve)
    return () => {
      navigator.geolocation.clearWatch(id)
      document.removeEventListener('visibilitychange', vuelve)
    }
  }, [gps, enviarPos, ponerGps, consulta])

  const cambiarLocal = (k: string, cambio: Partial<LineaApp>) => {
    if (!datos) return
    const nuevo = { ...datos, lineas: datos.lineas.map((l) => (clave(l) === k ? { ...l, ...cambio } : l)) }
    setDatos(nuevo)
    guardarCache(reparto.tienda, reparto.numero, nuevo)
  }

  const accion = (l: LineaApp, tipo: 'entregado' | 'sin_cobrar' | 'incidencia' | 'no_entregado' | 'deshacer', detalle?: string, nota?: string) => {
    if (tipo !== 'deshacer' && !puedeEntregar) {
      setHoja(null)
      setAviso('Primero ficha la entrada (botón «Fichar entrada», arriba): hasta entonces puedes ver, comprobar y ordenar la ruta, pero no entregar.')
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const ahora = new Date().toISOString()
    const pos = ultimaPos.current
    if (tipo !== 'deshacer' && !consulta) enviarPos(true) // cada pedido marcado deja también su posición en el mapa
    if (tipo === 'entregado') cambiarLocal(clave(l), { estado: 'entregado', incidencia: null, motivo: null, no_cobro: null, medio: detalle === 'tarjeta' || detalle === 'efectivo' || detalle === 'talon' ? detalle : null, entregado_en: ahora, nota: nota ?? null })
    if (tipo === 'sin_cobrar') cambiarLocal(clave(l), { estado: 'entregado', incidencia: null, motivo: null, no_cobro: detalle ?? null, medio: null, entregado_en: ahora, nota: nota ?? null })
    if (tipo === 'incidencia') cambiarLocal(clave(l), { estado: 'entregado', incidencia: detalle ?? null, motivo: null, no_cobro: null, medio: null, entregado_en: ahora, nota: nota ?? null })
    if (tipo === 'no_entregado')
      cambiarLocal(clave(l), {
        estado: 'no_entregado',
        motivo: detalle ?? null,
        incidencia: null,
        no_cobro: null,
        nota: nota ?? null,
        intento1: l.intento1 ?? ahora,
        intento2: l.intento1 ? ahora : null,
        entregado_en: null,
      })
    if (tipo === 'deshacer')
      cambiarLocal(clave(l), {
        estado: l.prioritario ? 'viene_anterior' : 'pendiente',
        incidencia: null,
        motivo: null,
        no_cobro: null,
        nota: null,
        entregado_en: null,
        intento2: l.estado === 'no_entregado' && l.intento2 ? null : l.intento2,
        intento1: l.estado === 'no_entregado' && !l.intento2 ? null : l.intento1,
      })
    if (consulta) {
      setHoja(null)
      setAbierta(null)
      return
    }
    encolar(sesion, 'fn_app_rep_marcar', {
      p_tienda: l.rt ?? reparto.tienda,
      p_numero: l.rn ?? reparto.numero,
      p_vt: l.vt,
      p_vn: l.vn,
      p_accion: tipo === 'sin_cobrar' ? 'entregado_sin_cobrar' : tipo,
      p_detalle: detalle ?? null,
      p_nota: nota ?? null,
      p_en: ahora,
      p_lat: pos?.lat ?? null,
      p_lng: pos?.lng ?? null,
    })
    setPendientesCola(colaDe(sesion.repartidor).length)
    setHoja(null)
    setAbierta(null)
    void enviar()
  }

  const comprobar = (l: LineaApp) => {
    cambiarLocal(clave(l), { comprobado: !l.comprobado })
    if (consulta) return
    encolar(sesion, 'fn_app_rep_comprobar', { p_tienda: l.rt ?? reparto.tienda, p_numero: l.rn ?? reparto.numero, p_vt: l.vt, p_vn: l.vn, p_ok: !l.comprobado })
    setPendientesCola(colaDe(sesion.repartidor).length)
    void enviar()
  }

  const reordenar = (nuevas: LineaApp[]) => {
    if (!datos) return
    const nuevo = { ...datos, lineas: [...nuevas, ...pasados] }
    setDatos(nuevo)
    guardarCache(reparto.tienda, reparto.numero, nuevo)
    if (consulta) return
    encolar(sesion, 'fn_app_rep_orden', { p_tienda: reparto.tienda, p_numero: reparto.numero, p_orden: nuevas.filter((l) => !l.viene_de).map((l) => ({ vt: l.vt, vn: l.vn })) })
    setPendientesCola(colaDe(sesion.repartidor).length)
    void enviar()
  }

  const cambiarModo = (m: 'comprobar' | 'repartir') => {
    setModo(m)
    guardar(`reparto.modo.${reparto.tienda}-${reparto.numero}`, m)
  }

  const alCambiarTraspaso = useCallback(() => void recargar(), [recargar])
  const soltar = () => {
    if (!window.confirm('¿Seguro que esta NO es tu ruta? Quedará libre para que la coja otro repartidor.')) return
    soltarRuta(sesion.token, reparto.tienda, reparto.numero)
      .then(() => onVolver())
      .catch((e: Error) => setAviso(e.message))
  }
  const retirar = (l: LineaApp) => {
    if (!l.traspaso) return
    cancelarTraspaso(sesion.token, l.traspaso.id)
      .then(() => setAviso('Ofrecimiento retirado: el pedido sigue siendo tuyo.'))
      .catch((e: Error) => setAviso(e.message))
      .finally(() => void recargar())
  }

  const comprobados = ls.filter((l) => l.comprobado).length
  const hechos = ls.filter((l) => !['pendiente', 'viene_anterior'].includes(l.estado) || l.traspaso?.estado === 'aceptado').length

  // «✔ He terminado el reparto» (Rober, 26/12/2026): al volver a la oficina. Después ya no se cambia nada en la app (la oficina
  // puede reabrirlo) y sale la hoja de entrega en oficina, que así coincide siempre con lo marcado.
  const [terminado, setTerminado] = useState<string | null>(null)
  const [terminando, setTerminando] = useState(false)
  useEffect(() => {
    if (consulta) return
    estadoTerminado(sesion.token, reparto.tienda, reparto.numero)
      .then((r) => setTerminado(r.terminado_en))
      .catch(() => {})
  }, [consulta, sesion.token, reparto.tienda, reparto.numero])
  const terminar = async () => {
    // Modo oficina (Rober, 31/12/2026): se puede pulsar como el repartidor, pero de momento no se guarda.
    if (consulta) {
      if (!window.confirm('¿Has terminado el reparto?\n\nModo oficina: verás cómo le queda al repartidor, pero no se guarda.')) return
      setTerminado(new Date().toISOString())
      return setAviso('Modo oficina: así le queda al repartidor al terminar. No se ha guardado.')
    }
    if (pendientesCola > 0) return setAviso('Todavía hay cambios sin enviar. Espera a tener cobertura y vuelve a pulsar «He terminado».')
    if (!window.confirm('¿Has terminado el reparto?\n\nDespués ya no podrás cambiar nada en la app: si hay que corregir algo, te lo abren en la oficina.')) return
    setTerminando(true)
    try {
      const r = await terminarReparto(sesion.token, reparto.tienda, reparto.numero)
      setTerminado(r.terminado_en)
      setAviso(null)
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'No se pudo terminar el reparto.')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setTerminando(false)
    }
  }

  return (
    <>
      <Cabecera sub={`${nombreRuta(datos?.reparto.ruta ?? reparto.ruta, datos?.reparto.ruta_nombre ?? reparto.ruta_nombre).toUpperCase()} · ${sesion.nombre.toUpperCase()}`} derecha={<BotonCabecera onClick={onVolver}>Rutas</BotonCabecera>} />

      {(gpsEstado === 'bloqueada' || gpsEstado === 'no_disponible') && (
        <Tarjeta style={{ borderTopColor: V.rojo, background: '#fdecea' }}>
          <div style={{ fontWeight: 800, color: V.rojo, fontSize: 16 }}>📍 La ubicación está bloqueada en este móvil</div>
          <div style={{ fontSize: 14, color: '#333', marginTop: 4, lineHeight: 1.45 }}>
            La oficina necesita ver por dónde va la ruta. Actívala así y vuelve a abrir la app:
            {/iPhone|iPad|iPod/i.test(navigator.userAgent) ? (
              <div style={{ marginTop: 4 }}>
                <b>iPhone:</b> Ajustes → Privacidad y seguridad → Localización (activada) → Safari (o Chrome) → <b>Mientras se usa la app</b>. Después, en Safari: Ajustes → Safari → Ubicación → <b>Permitir</b>.
              </div>
            ) : (
              <div style={{ marginTop: 4 }}>
                <b>Android:</b> toca el candado 🔒 que hay junto a la dirección web → Permisos → Ubicación → <b>Permitir</b>. Comprueba también que la ubicación del móvil está encendida (desliza desde arriba → Ubicación).
              </div>
            )}
          </div>
        </Tarjeta>
      )}

      {consulta && (
        <Tarjeta style={{ borderTopColor: AZUL, background: '#eaf2fb' }}>
          <div style={{ fontWeight: 800, color: AZUL, fontSize: 16 }}>👁 Modo oficina: ves la ruta como el repartidor</div>
          <div style={{ fontSize: 14, color: '#333', marginTop: 4, lineHeight: 1.45 }}>
            Lo ves igual que él, fichaje y vehículo incluidos. Puedes hacer todo lo que hace él (entregar, cobrar, añadir una venta, coger pedidos, «He terminado»…), pero <b>no se guarda nada</b> y la ruta no pasa a ser tuya. Solo se guarda lo que apuntes en <b>«Añadir factura o abono a mi caja»</b>: va a la caja del repartidor. Al recargar vuelve a verse como está de verdad.
          </div>
        </Tarjeta>
      )}

      {!consulta && fichaje === 'sin_vinculo' && (
        <Tarjeta style={{ borderTopColor: V.naranja, fontSize: 14, color: V.gris }}>
          Tu ficha de Fichaje no está enlazada con el reparto: pide en la oficina que lo hagan (Archivo → Fichaje → Personas). Mientras, ficha igualmente al empezar.
        </Tarjeta>
      )}

      <CajaFichaje sesion={sesion} simulado={consulta} reparto={reparto} onCambio={alFichaje} />
      {fichaje === 'sin_conexion' && (
        <Tarjeta style={{ borderTopColor: V.naranja, fontSize: 14, color: V.gris }}>Sin cobertura no puedo comprobar tu fichaje. En cuanto vuelva la señal lo miro otra vez.</Tarjeta>
      )}
      {(fichaje === 'sin_fichar' || fichaje === 'pausa' || fichaje === 'salida') && (
        <div style={{ color: '#fff', fontSize: 13, textAlign: 'center', textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
          {fichaje === 'pausa' ? 'En pausa no se puede entregar.' : 'Sin fichar la entrada puedes ver, comprobar y ordenar la ruta, pero no entregar.'}
        </div>
      )}

      <div style={{ display: 'flex', background: 'rgba(255,255,255,.9)', borderRadius: 16, padding: 4, gap: 4 }}>
        {(['comprobar', 'repartir'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setCaja(false)
              cambiarModo(m)
            }}
            style={{
              flex: 1,
              borderRadius: 12,
              padding: '10px 4px',
              fontWeight: 700,
              fontSize: 14,
              border: 'none',
              background: !caja && modo === m ? V.verdeMed : 'transparent',
              color: !caja && modo === m ? '#fff' : V.verde,
            }}
          >
            {m === 'comprobar' ? `② Comprobar ${comprobados}/${ls.length}` : `③ Repartir ${hechos}/${ls.length}`}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setCaja(true)}
          style={{ flex: 0.7, borderRadius: 12, padding: '10px 4px', fontWeight: 700, fontSize: 14, border: 'none', background: caja ? AZUL : 'transparent', color: caja ? '#fff' : AZUL }}
        >
          ④ Caja
        </button>
      </div>

      {(aviso || pendientesCola > 0) && (
        <div style={{ background: '#fff7e0', border: `1px solid ${V.naranja}`, borderRadius: 12, padding: '8px 12px', fontSize: 13 }}>
          {pendientesCola > 0 && <div>📶 {pendientesCola} cambio(s) sin enviar: se envían solos al volver la cobertura.</div>}
          {aviso && <div>{aviso}</div>}
        </div>
      )}
      {error && <div style={{ background: '#fdecea', borderRadius: 12, padding: '8px 12px', color: V.rojo }}>{error}</div>}

      {caja && (
        <CajaRepartidor
          token={sesion.token}
          consulta={!!consulta}
          repartidor={reparto.repartidor}
          // Modo oficina (Rober, 11/12/2026): la caja es la del repartidor de la ruta, no la de quien la mira (salía a 0).
          // Si su código no coincide con quien marcó los pedidos, se ve la caja de toda la ruta.
          lineas={ls.filter((l) => {
            const yo = consulta ? (ls.some((x) => x.marcado_por && x.marcado_por === reparto.repartidor) ? reparto.repartidor : null) : sesion.repartidor
            return !l.marcado_por || !yo || l.marcado_por === yo
          })}
        />
      )}

      {!caja && modo === 'comprobar' && (
        <div style={{ color: '#fff', fontSize: 13, textShadow: '0 1px 2px rgba(0,0,0,.6)', padding: '0 4px' }}>
          Antes de salir: marca cada pedido cuyo albarán llevas. Si alguno no es de tu ruta, tócalo para cambiarlo o avisa en la oficina.
        </div>
      )}

      {!caja && modo === 'repartir' && ls.length > 0 && hechos === ls.length && (
        <Tarjeta>
          <div style={{ fontWeight: 800, fontSize: 18, color: V.verde }}>✔ Ruta terminada</div>
          <div style={{ fontSize: 14, color: V.gris, margin: '6px 0 10px' }}>
            {terminado
              ? `Reparto terminado a las ${hora(terminado)}. Entrega en la oficina el dinero y los papeles. Si hay que corregir algo, te lo abren allí. Tu jornada termina al guardar la furgoneta en la nave: ficha la salida entonces.`
              : 'Al llegar a la oficina, pulsa «He terminado el reparto» para entregar el dinero y los papeles. Tu jornada termina al guardar la furgoneta en la nave: ficha la salida entonces, con el botón «Fichar salida» de arriba.'}
          </div>
          {!terminado && (
            <Boton onClick={() => void terminar()} disabled={terminando} style={{ width: '100%' }}>
              {terminando ? 'Guardando…' : '✔ He terminado el reparto'}
            </Boton>
          )}
        </Tarjeta>
      )}
      {!caja && modo === 'repartir' && ls.length > 0 && hechos < ls.length && !terminado && (
        <div style={{ margin: '0 4px' }}>
          <button
            type="button"
            onClick={() => void terminar()}
            disabled={terminando}
            style={{ width: '100%', background: '#fff', border: `2px solid ${V.gris}`, borderRadius: 12, padding: '8px 10px', color: V.gris, fontWeight: 700, fontSize: 14 }}
          >
            ✔ He terminado el reparto
          </button>
        </div>
      )}
      {terminado && hechos < ls.length && (
        <div style={{ background: '#eef8ee', borderRadius: 12, padding: '8px 12px', fontSize: 14, color: V.verde, fontWeight: 700 }}>
          ✔ Reparto terminado a las {hora(terminado)}. Si hay que corregir algo, te lo abren en la oficina.
        </div>
      )}

      <AvisosTraspaso sesion={sesion} onCambio={alCambiarTraspaso} />

      {!caja && modo === 'repartir' && (
        <div style={{ margin: '0 4px 8px' }}>
          {(
          <button
            type="button"
            onClick={() => setCogiendo(true)}
            style={{ width: '100%', background: '#fff', border: `2px dashed ${V.verdeMed}`, borderRadius: 12, padding: '8px 10px', color: V.verde, fontWeight: 700, fontSize: 15 }}
          >
            ➕ Coger pedidos de la ruta de un compañero que no está
          </button>
          )}
          {(consulta || !terminado) && (
            <button
              type="button"
              onClick={() => setAnadiendo(true)}
              style={{ width: '100%', marginTop: 6, background: '#fff', border: `2px dashed ${V.verdeMed}`, borderRadius: 12, padding: '8px 10px', color: V.verde, fontWeight: 700, fontSize: 15 }}
            >
              ➕ Añadir una venta a mi reparto
            </button>
          )}
        </div>
      )}

      {!caja && compartida && modo === 'repartir' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 4px 8px', fontSize: 13.5 }}>
          <span style={{ flex: 1, color: V.gris }}>
            Ruta compartida · {soloMios ? 'ves solo los tuyos y los que nadie ha cogido' : 'ves todos los pedidos de la ruta'}
          </span>
          <button type="button" onClick={() => setSoloMios(!soloMios)} style={{ background: 'none', border: `1px solid ${V.verdeMed}`, borderRadius: 10, padding: '4px 10px', color: V.verde, fontWeight: 700 }}>
            {soloMios ? 'Ver todos' : 'Solo los míos'}
          </button>
        </div>
      )}
      {caja ? null : !datos ? (
        <Tarjeta>Cargando…</Tarjeta>
      ) : (
        <Lista
          lineas={compartida && soloMios && modo === 'repartir' ? ls.filter((l) => !l.asignado_a || l.asignado_a === sesion.repartidor) : ls}
          yo={sesion.repartidor}
          compartida={compartida}
          modo={modo}
          abierta={abierta}
          onAbrir={(k) => setAbierta(abierta === k ? null : k)}
          onReordenar={reordenar}
          onComprobar={comprobar}
          onAccion={accion}
          onHoja={setHoja}
          puedeCambiarRuta
          onRetirar={retirar}
          bloqueado={!puedeEntregar}
          deuda={datos.reparto.deuda}
          verArticulos={(l) => cargarArticulos(sesion.token, reparto.tienda, reparto.numero, l.vt, l.vn)}
        />
      )}

      {!!pasados.length && (
        <Tarjeta style={{ padding: 12, fontSize: 14, color: V.gris }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>➡ Pasados a compañeros ({pasados.length})</div>
          {pasados.map((l) => (
            <div key={clave(l)}>
              {l.cliente} · lo lleva {l.traspaso?.a}
            </div>
          ))}
        </Tarjeta>
      )}

      {hechos === 0 && comprobados === 0 && (
        <div style={{ textAlign: 'center' }}>
          <button type="button" onClick={soltar} style={{ background: 'rgba(255,255,255,.85)', border: 'none', borderRadius: 12, color: V.rojo, fontSize: 14, textDecoration: 'underline', padding: '8px 14px' }}>
            No es mi ruta: soltarla
          </button>
        </div>
      )}

      {hoja?.tipo === 'incidencia' && (
        <HojaOpciones
          titulo="Entregado con incidencia"
          opciones={INCIDENCIAS}
          onCerrar={() => setHoja(null)}
          onOk={(d, n) => accion(hoja.linea, d === 'no_lo_quiere' ? 'no_entregado' : 'incidencia', d, n)}
        />
      )}
      {hoja?.tipo === 'cobro' && (
        <HojaOpciones
          titulo={`Entregado · ¿cobraste ${euros((hoja.linea.total ?? 0) - (hoja.linea.pagado ?? 0))}?`}
          opciones={NO_COBRO}
          cabecera={
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <Boton onClick={() => accion(hoja.linea, 'entregado', 'efectivo')} style={{ flex: 1 }}>
                  💶 En efectivo
                </Boton>
                <Boton color={AZUL} onClick={() => accion(hoja.linea, 'entregado', 'tarjeta')} style={{ flex: 1 }}>
                  💳 Con tarjeta
                </Boton>
                <Boton color={MORADO} onClick={() => accion(hoja.linea, 'entregado', 'talon')} style={{ flex: 1 }}>
                  🧾 Con talón
                </Boton>
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: V.rojo, marginTop: 6 }}>No se cobró porque…</div>
            </>
          }
          onCerrar={() => setHoja(null)}
          onOk={(d, n) => accion(hoja.linea, 'sin_cobrar', d, n)}
        />
      )}
      {hoja?.tipo === 'no_entregado' && (
        <HojaOpciones
          titulo={hoja.linea.intento1 ? `No entregado · 2.º intento (1.º a las ${hora(hoja.linea.intento1)})` : 'No entregado'}
          opciones={MOTIVOS}
          onCerrar={() => setHoja(null)}
          onOk={(d, n) => accion(hoja.linea, 'no_entregado', d, n)}
        />
      )}
      {hoja?.tipo === 'telefono' && (
        <HojaTelefono
          sesion={sesion}
          reparto={reparto}
          linea={hoja.linea}
          onCerrar={() => setHoja(null)}
          onHecho={(tel) => {
            cambiarLocal(clave(hoja.linea), { telefono: tel ?? hoja.linea.telefono_original ?? null, telefono_cambiado: !!tel })
            setHoja(null)
          }}
        />
      )}
      {anadiendo && (
        <HojaAnadirVenta
          sesion={sesion}
          reparto={reparto}
          simulado={consulta}
          onCerrar={() => setAnadiendo(false)}
          onAnadida={(v) => {
            if (consulta) return setAviso(`Modo oficina: ${v.cliente ?? 'la venta'} se añadiría a este reparto. No se ha guardado.`)
            setAviso(`${v.cliente ?? 'Venta'} añadida a tu reparto.`)
            void recargar()
          }}
        />
      )}
      {cogiendo && (
        <HojaCoger
          sesion={sesion}
          reparto={reparto}
          simulado={consulta}
          onCerrar={() => setCogiendo(false)}
          onCogido={(n) => {
            if (consulta) return setAviso('Modo oficina: el pedido pasaría a esta ruta. No se ha guardado.')
            setAviso(`${n === 1 ? 'Pedido pasado' : `${n} pedidos pasados`} a tu ruta.`)
            void recargar()
          }}
        />
      )}
      {hoja?.tipo === 'ruta' && (
        <HojaCambioRuta
          sesion={sesion}
          reparto={reparto}
          linea={hoja.linea}
          onCerrar={() => setHoja(null)}
          onHecho={() => {
            setHoja(null)
            setAviso('Ofrecido. Sigue siendo tuyo hasta que el otro repartidor lo acepte.')
            void recargar()
          }}
        />
      )}
    </>
  )
}

// ------------------------------------------------------------------ Fichar (entrada, pausa y salida) sin salir de la app
const posicionAhora = (): Promise<{ lat: number; lng: number; precision: number | null } | null> =>
  new Promise((ok) => {
    if (leer<string>('reparto.gps') !== 'si' || !('geolocation' in navigator)) return ok(null)
    navigator.geolocation.getCurrentPosition(
      (p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }),
      () => ok(null),
      { timeout: 5000, maximumAge: 60_000 },
    )
  })

function CajaFichaje({
  sesion,
  onCambio,
  simulado,
  reparto,
}: {
  sesion: Sesion
  onCambio?: (estado: FichajeHoy['estado'] | null) => void
  /** Modo oficina: igual que lo ve el repartidor, pero el fichaje es de mentira (no se guarda). */
  simulado?: boolean
  reparto?: RepartoApp
}) {
  const [f, setF] = useState<FichajeHoy | null>(simulado ? { estado: 'sin_fichar', hoy: [] } : null)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const ultimaBien = useRef(0)
  const mirar = useCallback(async () => {
    if (simulado) return
    try {
      const r = await fichajeHoy(sesion.token)
      recordarEstado(sesion.repartidor, r.estado)
      setF(r)
      ultimaBien.current = Date.now()
      onCambio?.(r.estado)
    } catch {
      /* sin conexión o sesión caducada: lo avisa la pantalla principal */
      ultimaBien.current = 0
      onCambio?.(null)
    }
  }, [sesion.token, sesion.repartidor, simulado, onCambio])
  // El fichaje casi nunca cambia fuera de aquí: cada 3 minutos, y al volver a la app o a la cobertura. Si falló, al minuto.
  useEffect(() => {
    void mirar()
    const online = () => void mirar()
    window.addEventListener('online', online)
    const parar = cadaVisible(() => void mirar(), 180_000)
    const pararFallo = cadaVisible(() => ultimaBien.current === 0 && void mirar(), 60_000, Infinity)
    return () => {
      parar()
      pararFallo()
      window.removeEventListener('online', online)
    }
  }, [mirar])

  const pulsar = async (tipo: TipoFichaje) => {
    if (tipo === 'salida' && !window.confirm('¿Fichas la SALIDA? Tu jornada de hoy quedará terminada.')) return
    if (simulado) {
      const estado = ({ entrada: 'trabajando', pausa_inicio: 'pausa', pausa_fin: 'trabajando', salida: 'salida' } as const)[tipo]
      setF((x) => ({ estado, hoy: [...(x?.hoy ?? []), { tipo, en: new Date().toISOString() }] }))
      onCambio?.(estado)
      return
    }
    setOcupado(true)
    setError(null)
    try {
      const r = await fichar(sesion.token, tipo, await posicionAhora())
      recordarEstado(sesion.repartidor, r.estado)
      setF(r)
      onCambio?.(r.estado)
    } catch (e) {
      setError((e as ErrorApp).red ? 'Sin conexión: para fichar hace falta cobertura.' : (e as Error).message)
      void mirar()
    } finally {
      setOcupado(false)
    }
  }
  if (!f || f.estado === 'sin_vinculo') return null
  const h = (tipo: TipoFichaje) => {
    const e = [...f.hoy].reverse().find((x) => x.tipo === tipo)
    return e ? hora(e.en) : ''
  }
  const primera = f.hoy.find((x) => x.tipo === 'entrada')
  const peq: CSSProperties = { fontSize: 14, padding: '10px 6px', flex: 1 }
  return (
    <Tarjeta style={{ padding: 12, borderTopColor: f.estado === 'trabajando' ? V.verdeCl : f.estado === 'pausa' ? V.naranja : V.rojo }}>
      {f.estado === 'sin_fichar' && (
        <>
          <div style={{ fontWeight: 700, color: V.rojo, marginBottom: 8 }}>① Fichar · 🕒 Aún no has fichado la entrada</div>
          <Boton disabled={ocupado} onClick={() => void pulsar('entrada')} style={{ width: '100%', fontSize: 18 }}>
            ▶ Fichar entrada
          </Boton>
        </>
      )}
      {f.estado === 'trabajando' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 130px', fontWeight: 700, color: V.verde, fontSize: 14 }}>① 🟢 Trabajando{primera ? ` · entrada ${hora(primera.en)}` : ''}</div>
          <div style={{ display: 'flex', gap: 8, flex: '1 1 200px' }}>
            <Boton claro color={V.naranja} disabled={ocupado} onClick={() => void pulsar('pausa_inicio')} style={peq}>
              ⏸ Pausa
            </Boton>
            <Boton claro color={V.rojo} disabled={ocupado} onClick={() => void pulsar('salida')} style={peq}>
              ■ Fichar salida
            </Boton>
          </div>
        </div>
      )}
      {f.estado === 'pausa' && (
        <>
          <div style={{ fontWeight: 700, color: V.naranja, marginBottom: 8 }}>① ⏸ En pausa desde las {h('pausa_inicio')}</div>
          <Boton disabled={ocupado} onClick={() => void pulsar('pausa_fin')} style={{ width: '100%' }}>
            ▶ Terminar pausa
          </Boton>
        </>
      )}
      {f.estado === 'salida' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 150px', fontWeight: 700, color: V.gris, fontSize: 14 }}>
            ■ Jornada terminada{primera ? ` · ${hora(primera.en)}–${h('salida')}` : ''}
          </div>
          <Boton claro color={V.gris} disabled={ocupado} onClick={() => void pulsar('entrada')} style={{ fontSize: 13, padding: '8px 10px' }}>
            Fichar entrada otra vez
          </Boton>
        </div>
      )}
      {(f.estado === 'trabajando' || f.estado === 'pausa') && <VehiculoHoy sesion={sesion} simulado={simulado} reparto={reparto} />}
      {error && <div style={{ color: V.rojo, marginTop: 8, fontSize: 14 }}>{error}</div>}
    </Tarjeta>
  )
}

// ------------------------------------------------------------------ Confirmar el vehículo al empezar la ruta (obligatorio cada día)
function ConfirmarVehiculo({ sesion, reparto, onHecho, onCaducada, simulado = false }: { sesion: Sesion; reparto: RepartoApp; onHecho: (v?: VehiculoApp) => void; onCaducada: () => void; simulado?: boolean }) {
  const [datos, setDatos] = useState<{ habitual: string | null; habitual_taller?: string | null; lista: VehiculoApp[] } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    vehiculos(sesion.token)
      .then((d) => {
        // Sin vehículos dados de alta en el ERP no hay nada que confirmar.
        if (!d.lista.length) return onHecho()
        setDatos(d)
      })
      .catch((e: ErrorApp) => (e.caducada ? onCaducada() : setError(e.red ? 'Sin conexión: para empezar la ruta hace falta cobertura.' : e.message)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion.token])
  const elegir = async (codigo: string) => {
    if (simulado) return onHecho(datos?.lista.find((x) => x.codigo === codigo))
    setOcupado(true)
    setError(null)
    try {
      await elegirVehiculo(sesion.token, codigo, { tienda: reparto.tienda, numero: reparto.numero })
      onHecho()
    } catch (e) {
      const x = e as ErrorApp
      if (x.caducada) return onCaducada()
      setError(x.red ? 'Sin conexión: inténtalo con cobertura.' : x.message)
    } finally {
      setOcupado(false)
    }
  }
  const propuesto = reparto.vehiculo_codigo ?? datos?.habitual ?? null
  // Los del taller van al final (ya vienen así del servidor); el propuesto, primero.
  const orden = datos ? [...datos.lista].sort((a, b) => Number(b.codigo === propuesto) - Number(a.codigo === propuesto)) : []
  return (
    <Tarjeta>
      <div style={{ fontWeight: 700, fontSize: 18, color: V.verde }}>🚐 ¿Qué vehículo llevas hoy?</div>
      <div style={{ color: V.gris, fontSize: 13, marginBottom: 10 }}>Confírmalo antes de empezar la ruta. Se pide cada día.</div>
      {simulado && <div style={{ fontSize: 13, color: '#1f5fa8', marginBottom: 8 }}>👁 Modo oficina: así se le pregunta al repartidor al empezar la ruta. Toca uno para seguir (no se guarda).</div>}
      {datos?.habitual_taller && <div style={{ fontSize: 14, color: V.naranja, marginBottom: 8 }}>🔧 Tu vehículo ({datos.habitual_taller}) está en el taller. Si ya lo has recogido, elígelo igualmente; si no, elige otro.</div>}
      {!datos && !error && <div style={{ color: V.gris }}>Cargando…</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {orden.map((v) => (
          <Boton
            key={v.codigo}
            claro={v.codigo !== propuesto || v.en_taller}
            color={v.en_taller ? V.rojo : undefined}
            disabled={ocupado || !!v.lo_lleva}
            onClick={() => {
              if (v.en_taller && !window.confirm(`El ${v.matricula} figura EN TALLER. ¿Lo has recogido del taller? Si lo eliges, deja de estar en el taller.`)) return
              void elegir(v.codigo)
            }}
            style={{ textAlign: 'left', fontSize: 16, padding: '12px 14px' }}
          >
            {v.codigo === propuesto && !v.en_taller ? '✔ ' : ''}
            <b style={{ fontFamily: '"IBM Plex Mono", monospace' }}>{v.matricula}</b>
            {v.descripcion ? ` · ${v.descripcion}` : ''}
            {v.en_taller ? ' · 🔧 EN TALLER' : ''}
            {v.lo_lleva ? ` — lo lleva ${v.lo_lleva}` : ''}
          </Boton>
        ))}
      </div>
      {error && <div style={{ color: V.rojo, marginTop: 8, fontSize: 14 }}>{error}</div>}
    </Tarjeta>
  )
}

// ------------------------------------------------------------------ Vehículo de hoy (Rober, 9/12/2026): confirmar o cambiar la matrícula, sin kilómetros
function VehiculoHoy({ sesion, simulado, reparto }: { sesion: Sesion; simulado?: boolean; reparto?: RepartoApp }) {
  const [mios, setMios] = useState<RepartoApp[] | null>(null)
  const [lista, setLista] = useState<VehiculoApp[]>([])
  const [taller, setTaller] = useState<string | null>(null)
  const [cambiando, setCambiando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const mirar = useCallback(async () => {
    try {
      const [rs, vs] = await Promise.all([cargarRepartos(sesion.token), vehiculos(sesion.token)])
      // Modo oficina: la ruta que se está viendo, como si fuera del repartidor (ya confirmado al entrar).
      setMios(simulado && reparto ? [{ ...(rs.find((r) => r.tienda === reparto.tienda && r.numero === reparto.numero) ?? reparto), ...(reparto.vehiculo_codigo ? { vehiculo_codigo: reparto.vehiculo_codigo, vehiculo: reparto.vehiculo } : {}), vehiculo_confirmado: true }] : rs.filter((r) => (r.mio || (reparto && r.tienda === reparto.tienda && r.numero === reparto.numero)) && !r.manana))
      setLista(vs.lista)
      setTaller(vs.habitual_taller ?? null)
    } catch {
      /* sin conexión: no se enseña */
    }
  }, [sesion.token, simulado, reparto])
  useEffect(() => {
    void mirar()
  }, [mirar])
  if (!mios || !mios.length || !lista.length) return null
  const actual = mios.find((r) => r.vehiculo_codigo) ?? mios[0]
  const confirmado = mios.every((r) => r.vehiculo_confirmado)
  const guardar = async (codigo: string) => {
    if (simulado) {
      const v = lista.find((x) => x.codigo === codigo)
      setMios((m) => (m ?? []).map((r) => ({ ...r, vehiculo_codigo: codigo, vehiculo: v?.matricula ?? r.vehiculo, vehiculo_confirmado: true })))
      setCambiando(false)
      return
    }
    setOcupado(true)
    setError(null)
    try {
      await elegirVehiculo(sesion.token, codigo)
      setCambiando(false)
      await mirar()
    } catch (e) {
      setError((e as ErrorApp).red ? 'Sin conexión: inténtalo con cobertura.' : (e as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  const peq: CSSProperties = { fontSize: 14, padding: '8px 10px' }
  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #e3ece3' }}>
      {taller && !actual.vehiculo && <div style={{ fontSize: 13, color: V.naranja, marginBottom: 6 }}>🔧 Tu vehículo ({taller}) está en el taller: elige cuál llevas hoy.</div>}
      {!cambiando ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 150px', fontSize: 14, fontWeight: 700, color: confirmado ? V.verde : V.naranja }}>
            🚐 {actual.vehiculo ? <span style={{ fontFamily: '"IBM Plex Mono", monospace' }}>{actual.vehiculo}</span> : 'Sin vehículo asignado'}
            {!confirmado && actual.vehiculo ? ' · ¿es este?' : ''}
          </div>
          {!confirmado && actual.vehiculo_codigo && (
            <Boton disabled={ocupado} onClick={() => void guardar(actual.vehiculo_codigo as string)} style={peq}>
              ✔ Sí, este
            </Boton>
          )}
          <Boton claro color={V.gris} disabled={ocupado} onClick={() => setCambiando(true)} style={peq}>
            {actual.vehiculo ? 'Cambiar' : 'Elegir vehículo'}
          </Boton>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontWeight: 700, fontSize: 14 }}>¿Qué vehículo llevas hoy?</div>
          {lista.map((v) => (
            <Boton
              key={v.codigo}
              claro={v.codigo !== actual.vehiculo_codigo || v.en_taller}
              color={v.en_taller ? V.rojo : undefined}
              disabled={ocupado || !!v.lo_lleva}
              onClick={() => {
                if (v.en_taller && !window.confirm(`El ${v.matricula} figura EN TALLER. ¿Lo has recogido del taller? Si lo eliges, deja de estar en el taller.`)) return
                void guardar(v.codigo)
              }}
              style={{ ...peq, textAlign: 'left' }}
            >
              <b style={{ fontFamily: '"IBM Plex Mono", monospace' }}>{v.matricula}</b>
              {v.descripcion ? ` · ${v.descripcion}` : ''}
              {v.en_taller ? ' · 🔧 EN TALLER' : ''}
              {v.lo_lleva ? ` — lo lleva ${v.lo_lleva}` : ''}
            </Boton>
          ))}
          <Boton claro color={V.gris} disabled={ocupado} onClick={() => setCambiando(false)} style={peq}>
            Cancelar
          </Boton>
        </div>
      )}
      {error && <div style={{ color: V.rojo, marginTop: 6, fontSize: 14 }}>{error}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ Pedidos que me ofrecen otros repartidores
function AvisosTraspaso({ sesion, onCambio }: { sesion: Sesion; onCambio?: () => void }) {
  const [recibidos, setRecibidos] = useState<TraspasoRecibido[]>([])
  const [respuestas, setRespuestas] = useState<TraspasoRespuesta[]>([])
  const [vistas, setVistas] = useState<number[]>(() => leer<number[]>('reparto.traspasos.vistos') ?? [])
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const antes = useRef<string>('')

  const mirar = useCallback(async () => {
    try {
      const r = await traspasos(sesion.token)
      setRecibidos(r.recibidos)
      setRespuestas(r.respuestas)
      // Si otro ha aceptado o rechazado algo mío, se refresca la lista de la ruta.
      const firma = r.respuestas.map((x) => `${x.id}${x.estado}`).join(',')
      if (antes.current !== firma) {
        if (antes.current !== '' || firma !== '') onCambio?.()
        antes.current = firma
      }
    } catch {
      /* sin conexión o sesión caducada: ya lo avisa la pantalla principal */
    }
  }, [sesion.token, onCambio])
  useEffect(() => {
    void mirar()
    return cadaVisible(() => void mirar(), 60_000)
  }, [mirar])

  const responder = async (t: TraspasoRecibido, aceptar: boolean) => {
    setOcupado(true)
    setError(null)
    try {
      await responderTraspaso(sesion.token, t.id, aceptar)
      onCambio?.()
    } catch (e) {
      setError((e as ErrorApp).red ? 'Sin conexión: inténtalo con cobertura.' : (e as Error).message)
    } finally {
      setOcupado(false)
      void mirar()
    }
  }
  const visto = (id: number) => {
    const v = [...vistas, id].slice(-50)
    setVistas(v)
    guardar('reparto.traspasos.vistos', v)
  }
  const nuevas = respuestas.filter((r) => !vistas.includes(r.id))
  if (!recibidos.length && !nuevas.length && !error) return null
  return (
    <>
      {recibidos.map((t) => (
        <Tarjeta key={t.id} style={{ borderTopColor: '#1f6fb2' }}>
          <div style={{ fontWeight: 700, color: '#1f6fb2', fontSize: 16 }}>📦 {t.de} te pasa un pedido</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginTop: 4 }}>{t.cliente}</div>
          <div style={{ fontSize: 14, color: V.gris }}>
            {[t.direccion, t.poblacion].filter(Boolean).join(' · ') || 'Sin dirección'}
            {t.ruta_origen ? ` · de la ruta ${t.ruta_origen}` : ''}
          </div>
          {t.motivo && <div style={{ fontSize: 14, marginTop: 2 }}>«{t.motivo}»</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Boton disabled={ocupado} claro color={V.rojo} onClick={() => responder(t, false)} style={{ flex: 1 }}>
              Rechazar
            </Boton>
            <Boton disabled={ocupado} onClick={() => responder(t, true)} style={{ flex: 2 }}>
              ✅ Aceptar
            </Boton>
          </div>
        </Tarjeta>
      ))}
      {nuevas.map((r) => (
        <Tarjeta key={r.id} style={{ borderTopColor: r.estado === 'aceptado' ? V.verdeMed : V.rojo, padding: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1, fontSize: 14 }}>
              <b style={{ color: r.estado === 'aceptado' ? V.verdeMed : V.rojo }}>
                {r.a} {r.estado === 'aceptado' ? 'ha ACEPTADO' : 'ha RECHAZADO'}
              </b>{' '}
              el pedido de {r.cliente}.{r.estado === 'rechazado' ? ' Sigue siendo tuyo.' : ''}
            </div>
            <Boton claro color={V.gris} onClick={() => visto(r.id)} style={{ fontSize: 13, padding: '8px 12px' }}>
              Vale
            </Boton>
          </div>
        </Tarjeta>
      ))}
      {error && <Tarjeta style={{ borderTopColor: V.rojo, color: V.rojo }}>{error}</Tarjeta>}
    </>
  )
}

// ------------------------------------------------------------------ Lista con arrastre
/**
 * Todo lo que el cliente tiene pendiente de cobro (contado) en GeminisWin, no solo lo de esta
 * entrega (Rober, 26/11/2026): así el repartidor lo reclama. Solo sale si hay algo más que lo de esta ruta.
 */
function DeudaCliente({ docs: todos, enRuta }: { docs?: DocDeuda[]; enRuta: Map<string, LineaApp> }) {
  // Lo de ESTA ruta que ya se entregó y cobró (o es un abono entregado) no es deuda: GeminisWin aún no lo sabe, pero el repartidor
  // sí (Rober, 2/12/2026: salía como pendiente una factura ya cobrada en efectivo y un abono ya descontado).
  const yaResuelto = (d: DocDeuda) => {
    const l = enRuta.get(`${d.vt}-${d.vn}`)
    return !!l && l.estado === 'entregado' && !l.no_cobro && !l.incidencia
  }
  const docs = (todos ?? []).filter((d) => !yaResuelto(d))
  if (!docs.length || docs.every((d) => enRuta.has(`${d.vt}-${d.vn}`))) return null
  const total = docs.reduce((t, d) => t + Number(d.pendiente), 0)
  return (
    <div style={{ background: '#fdecea', border: `1px solid ${V.rojo}`, borderRadius: 10, padding: '6px 8px', marginTop: 6, fontSize: 13 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontWeight: 700, color: V.rojo }}>
        <span style={{ flex: 1 }}>💶 Pendiente de pago del cliente ({docs.length})</span>
        <span style={{ fontFamily: '"IBM Plex Mono", monospace' }}>{euros(total)}</span>
      </div>
      {docs.map((d) => (
        <div key={`${d.vt}-${d.vn}`} style={{ display: 'flex', gap: 6, color: '#333' }}>
          <span style={{ width: 44 }}>{d.fecha.slice(8, 10)}/{d.fecha.slice(5, 7)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            {d.factura ? `Fra. ${d.factura}` : `Alb. ${d.vt}/${d.vn}`}
            {enRuta.has(`${d.vt}-${d.vn}`) ? <i style={{ color: V.gris }}> · en esta ruta</i> : Number(d.pendiente) < 0 ? <i style={{ color: V.gris }}> · abono</i> : null}
          </span>
          <span style={{ fontFamily: '"IBM Plex Mono", monospace' }}>{euros(Number(d.pendiente))}</span>
        </div>
      ))}
    </div>
  )
}

/** «📦 Ver artículos» de un pedido: se piden al abrir (hace falta cobertura) y se cierran solos a los 10 s. */
function Articulos({ cargar }: { cargar: () => Promise<Articulo[]> }) {
  const [abierto, setAbierto] = useState(false)
  const [lista, setLista] = useState<Articulo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abrir = async () => {
    if (abierto) return setAbierto(false)
    setAbierto(true)
    if (lista) return
    setError(null)
    try {
      setLista(await cargar())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar los artículos (¿sin cobertura?).')
    }
  }
  // Se cierra solo a los 10 segundos (Rober, 6/12/2026); volver a abrirlo reinicia la cuenta.
  useEffect(() => {
    if (!abierto) return
    const t = setTimeout(() => setAbierto(false), 10000)
    return () => clearTimeout(t)
  }, [abierto])
  const fmt = (n: number | null) => (n == null ? '' : Number.isInteger(n) ? String(n) : n.toLocaleString('es-ES', { maximumFractionDigits: 2 }))
  return (
    <div style={{ marginTop: 6 }}>
      <button type="button" onClick={() => void abrir()} style={{ background: 'none', border: 'none', color: V.verdeMed, fontWeight: 700, fontSize: 14, padding: '4px 0' }}>
        {abierto ? '▾' : '▸'} 📦 Ver artículos
      </button>
      {abierto && (
        <div style={{ background: '#f4f7f4', borderRadius: 8, padding: '6px 8px', fontSize: 13 }}>
          {error ? (
            <span style={{ color: V.rojo }}>{error}</span>
          ) : !lista ? (
            <span style={{ color: V.gris }}>Cargando…</span>
          ) : !lista.length ? (
            <span style={{ color: V.gris }}>No hay artículos copiados de GeminisWin para este pedido.</span>
          ) : (
            lista.map((a, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, padding: '2px 0', borderTop: i ? '1px solid #e3ebe3' : undefined }}>
                <b style={{ minWidth: 34, textAlign: 'right' }}>{fmt(a.cantidad)}</b>
                <span style={{ flex: 1 }}>
                  {a.descripcion}
                  {a.codigo && <span style={{ color: V.gris }}> · {a.codigo}</span>}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function Lista({
  lineas,
  modo,
  abierta,
  onAbrir,
  onReordenar,
  onComprobar,
  onAccion,
  onHoja,
  puedeCambiarRuta,
  onRetirar,
  bloqueado,
  deuda,
  yo,
  compartida,
  verArticulos,
}: {
  // Artículos del pedido (Rober, 6/12/2026).
  verArticulos?: (l: LineaApp) => Promise<Articulo[]>
  yo?: string
  compartida?: boolean
  deuda?: Record<string, DocDeuda[]>
  lineas: LineaApp[]
  modo: 'comprobar' | 'repartir'
  abierta: string | null
  onAbrir: (k: string) => void
  onReordenar: (l: LineaApp[]) => void
  onComprobar: (l: LineaApp) => void
  onAccion: (l: LineaApp, t: 'entregado' | 'deshacer') => void
  // Si la factura había que cobrarla, «Entregado» pregunta antes si se cobró (y, si no, por qué).
  onHoja: (h: Hoja) => void
  puedeCambiarRuta: boolean
  onRetirar: (l: LineaApp) => void
  bloqueado: boolean
}) {
  const [orden, setOrden] = useState<LineaApp[]>(lineas)
  const enRuta = useMemo(() => new Map(lineas.map((x) => [`${x.vt}-${x.vn}`, x] as const)), [lineas])
  const [arrastrando, setArrastrando] = useState<string | null>(null)
  const filas = useRef(new Map<string, HTMLDivElement>())
  useEffect(() => {
    if (!arrastrando) setOrden(lineas)
  }, [lineas, arrastrando])

  const k = (l: LineaApp) => `${l.vt}-${l.vn}`
  // Refs para que los manejadores de window (arrastre iniciado con pulsación larga) vean el estado al día.
  const ordenRef = useRef(orden)
  ordenRef.current = orden
  const lineasRef = useRef(lineas)
  lineasRef.current = lineas
  const arrRef = useRef<string | null>(null)
  arrRef.current = arrastrando
  const onReordenarRef = useRef(onReordenar)
  onReordenarRef.current = onReordenar

  const empezar = (e: PEvent, l: LineaApp) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    arrRef.current = k(l)
    setArrastrando(k(l))
  }
  const moverA = useCallback((y: number) => {
    const clave = arrRef.current
    if (!clave) return
    const ord = ordenRef.current
    const actual = ord.findIndex((l) => k(l) === clave)
    let destino = actual
    ord.forEach((l, i) => {
      const el = filas.current.get(k(l))
      if (!el || k(l) === clave) return
      const r = el.getBoundingClientRect()
      const medio = r.top + r.height / 2
      if (i > actual && y > medio) destino = i
      if (i < actual && y < medio && destino >= actual) destino = i
    })
    if (destino !== actual) {
      const n = [...ord]
      const [x] = n.splice(actual, 1)
      n.splice(destino, 0, x)
      ordenRef.current = n
      setOrden(n)
    }
  }, [])
  const mover = (e: PEvent) => moverA(e.clientY)
  const soltar = useCallback(() => {
    if (!arrRef.current) return
    arrRef.current = null
    setArrastrando(null)
    const ord = ordenRef.current
    if (ord.some((l, i) => k(l) !== k(lineasRef.current[i]))) onReordenarRef.current(ord)
    // El «clic» que llega al levantar el dedo no debe abrir la casilla.
    window.setTimeout(() => (trasArrastre.current = false), 350)
  }, [])

  // Pulsación larga (0,4 s) en CUALQUIER parte de la casilla = cogerla y arrastrarla (lo pidieron los
  // repartidores, 27/11/2026). Un toque corto sigue abriéndola, y deslizar sin esperar sigue haciendo scroll.
  const pulsacion = useRef<{ timer: number; x: number; y: number } | null>(null)
  const trasArrastre = useRef(false)
  const cancelarPulsacion = () => {
    if (pulsacion.current) window.clearTimeout(pulsacion.current.timer)
    pulsacion.current = null
  }
  const iniciarPulsacion = (e: PEvent, l: LineaApp) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    cancelarPulsacion()
    const timer = window.setTimeout(() => {
      pulsacion.current = null
      trasArrastre.current = true
      arrRef.current = k(l)
      setArrastrando(k(l))
      navigator.vibrate?.(30)
    }, 400)
    pulsacion.current = { timer, x: e.clientX, y: e.clientY }
  }
  const moverPulsacion = (e: PEvent) => {
    const p = pulsacion.current
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelarPulsacion()
  }
  // Mientras se arrastra: la pantalla no hace scroll y el dedo mueve la casilla.
  useEffect(() => {
    if (!arrastrando) return
    const tm = (e: TouchEvent) => {
      e.preventDefault()
      if (e.touches[0]) moverA(e.touches[0].clientY)
    }
    const pm = (e: globalThis.PointerEvent) => moverA(e.clientY)
    const fin = () => soltar()
    window.addEventListener('touchmove', tm, { passive: false })
    window.addEventListener('pointermove', pm)
    window.addEventListener('pointerup', fin)
    window.addEventListener('touchend', fin)
    window.addEventListener('touchcancel', fin)
    return () => {
      window.removeEventListener('touchmove', tm)
      window.removeEventListener('pointermove', pm)
      window.removeEventListener('pointerup', fin)
      window.removeEventListener('touchend', fin)
      window.removeEventListener('touchcancel', fin)
    }
  }, [arrastrando, moverA, soltar])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {orden.map((l) => {
        const kk = k(l)
        const marcado = !['pendiente', 'viene_anterior'].includes(l.estado)
        // «El cliente no lo quiere»: se guarda como no entregado, pero se ve como una incidencia más, en amarillo (Rober, 26/12/2026).
        const noQuiere = l.estado === 'no_entregado' && l.motivo === 'no_lo_quiere'
        const color =
          l.estado === 'liquidado' ? AZUL : noQuiere ? V.naranja : l.estado === 'no_entregado' ? V.rojo : l.incidencia || l.no_cobro ? V.naranja : l.estado === 'entregado' ? V.verdeCl : l.prioritario ? V.rojo : '#cfd8cf'
        const fondo = l.estado === 'liquidado' ? '#eaf2fb' : noQuiere ? '#fff4e0' : l.estado === 'no_entregado' ? '#fdecea' : l.incidencia || l.no_cobro ? '#fff4e0' : marcado ? '#eef8ee' : '#fff'
        const abiertaEsta = abierta === kk
        return (
          <div
            key={kk}
            ref={(el) => {
              if (el) filas.current.set(kk, el)
              else filas.current.delete(kk)
            }}
            style={{
              background: fondo,
              borderRadius: 14,
              borderLeft: `6px solid ${color}`,
              boxShadow: arrastrando === kk ? '0 10px 24px rgba(0,0,0,.35)' : '0 2px 6px rgba(0,0,0,.15)',
              transform: arrastrando === kk ? 'scale(1.02)' : undefined,
              opacity: marcado && modo === 'repartir' && !abiertaEsta ? 0.75 : 1,
            }}
          >
            <div
              style={{ display: 'flex', alignItems: 'center', minHeight: 52, userSelect: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' }}
              onPointerDown={(e) => iniciarPulsacion(e, l)}
              onPointerMove={moverPulsacion}
              onPointerUp={cancelarPulsacion}
              onPointerCancel={cancelarPulsacion}
              onContextMenu={(e) => e.preventDefault()}
              onClickCapture={(e) => {
                if (trasArrastre.current) {
                  e.preventDefault()
                  e.stopPropagation()
                  trasArrastre.current = false
                }
              }}
            >
              <div
                onPointerDown={(e) => {
                  e.stopPropagation()
                  empezar(e, l)
                }}
                onPointerMove={mover}
                onPointerUp={soltar}
                onPointerCancel={soltar}
                style={{ touchAction: 'none', padding: '0 10px', alignSelf: 'stretch', display: 'flex', alignItems: 'center', color: '#9aa79a', fontSize: 20, cursor: 'grab' }}
                aria-label="Arrastrar para ordenar"
              >
                ⋮⋮
              </div>
              {modo === 'comprobar' && (
                <button
                  type="button"
                  onClick={() => onComprobar(l)}
                  aria-label="Albarán comprobado"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    border: `2px solid ${l.comprobado ? V.verdeMed : '#b8c6b8'}`,
                    background: l.comprobado ? V.verdeMed : '#fff',
                    color: '#fff',
                    fontSize: 20,
                    fontWeight: 800,
                    marginRight: 8,
                    flexShrink: 0,
                  }}
                >
                  {l.comprobado ? '✓' : ''}
                </button>
              )}
              <button type="button" onClick={() => onAbrir(kk)} style={{ flex: 1, minWidth: 0, textAlign: 'left', background: 'none', border: 'none', padding: '8px 10px 8px 0' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontWeight: l.prioritario ? 800 : 600,
                      color: l.prioritario ? V.rojo : V.texto,
                      fontSize: 15,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {l.prioritario && '↻ '}
                    {l.cliente}
                  </span>
                  {l.isla && (
                    <span style={{ flex: 'none', background: '#0b6e99', color: '#fff', fontWeight: 800, fontSize: 11, padding: '1px 6px', borderRadius: 4, letterSpacing: 0.5 }}>
                      ISLAS
                    </span>
                  )}
                  <Importe l={l} />
                </div>
                <QueHacer l={l} />
                {l.viene_de && <div style={{ fontSize: 12, color: '#1f6fb2', fontWeight: 700 }}>📦 Te lo pasa: {l.viene_de}</div>}
                {!marcado && l.anterior && <div style={{ fontSize: 12, color: V.naranja, fontWeight: 700 }}>↩ La otra vez: {l.anterior}</div>}
                {compartida &&
                  (l.asignado_a === yo ? (
                    <div style={{ fontSize: 12, color: V.verde, fontWeight: 800 }}>✋ Lo llevas tú</div>
                  ) : l.asignado_a ? (
                    <div style={{ fontSize: 12, color: '#7a5a00', fontWeight: 800 }}>👤 Lo lleva {l.asignado_nombre ?? l.asignado_a}</div>
                  ) : (
                    <div style={{ fontSize: 12, color: V.gris }}>Sin repartir: márcalo como comprobado si el albarán lo llevas tú</div>
                  ))}
                {l.traspaso?.estado === 'propuesto' && <div style={{ fontSize: 12, color: V.naranja, fontWeight: 700 }}>⏳ Ofrecido a {l.traspaso.a}: esperando respuesta</div>}
                {l.traspaso?.estado === 'aceptado' && <div style={{ fontSize: 12, color: V.gris, fontWeight: 700 }}>➡ Lo lleva {l.traspaso.a}</div>}
                {marcado && (
                  <div style={{ fontSize: 12, color }}>
                    {l.estado === 'liquidado'
                      ? `Liquidada en administración${l.entregado_en ? ' · entregado ' + hora(l.entregado_en) : ''}`
                      : noQuiere
                      ? `Con incidencia: el cliente no lo quiere (lo decide la oficina)${l.intento1 ? ' · ' + hora(l.intento2 ?? l.intento1) : ''}`
                      : l.estado === 'no_entregado'
                      ? `No entregado${l.intento1 ? ' · ' + hora(l.intento1) : ''}${l.intento2 ? ' y ' + hora(l.intento2) : ''}`
                      : `${l.incidencia ? 'Con incidencia' : l.no_cobro ? 'Entregado SIN COBRAR: ' + (textoDe(NO_COBRO, l.no_cobro) ?? '') : 'Entregado'}${l.entregado_en ? ' · ' + hora(l.entregado_en) : ''}`}
                  </div>
                )}
              </button>
              {l.bultos != null && (
                <span style={{ background: V.pale, color: V.verde, borderRadius: 10, padding: '4px 8px', fontWeight: 700, fontSize: 13, marginRight: 10, flexShrink: 0 }}>
                  📦 {l.bultos}
                </span>
              )}
            </div>

            {abiertaEsta && (
              <div style={{ padding: '0 12px 12px 12px', borderTop: '1px solid #e3ebe3' }}>
                <div style={{ fontSize: 14, marginTop: 8 }}>
                  {[l.direccion, [l.cp, l.poblacion].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Sin dirección'}
                </div>
                {l.contacto && <div style={{ fontSize: 13, color: V.gris }}>Contacto: {l.contacto}</div>}
                <div style={{ fontSize: 13, color: V.gris, marginTop: 2 }}>
                  {l.factura ? `Factura ${l.factura} · ` : `Albarán ${l.vt}/${l.vn} · `}
                  {euros(l.total)}
                  {l.estado === 'liquidado' ? (
                    ' · liquidada'
                  ) : tipoPago(l.forma_pago) === 'pagada' ? (
                    ' · pagado por Bizum'
                  ) : l.contado === false ? (
                    // GeminisWin, venta a crédito: no se cobra en la entrega, solo se firma el albarán.
                    ' · crédito: solo firmar'
                  ) : tipoPago(l.forma_pago) === 'banco' ? (
                    // Marcada como contado, pero la paga el cliente por el banco (remesa, transferencia…).
                    ` · ${l.forma_pago}: no se cobra, solo firmar`
                  ) : l.total != null && l.pagado != null && l.total - l.pagado > 0.005 ? (
                    <b style={{ color: l.contado ? V.rojo : undefined }}>
                      {' · '}
                      {l.contado ? 'CONTADO: ' : ''}por cobrar {euros(l.total - l.pagado)}
                    </b>
                  ) : l.total ? (
                    ' · pagado'
                  ) : (
                    ''
                  )}
                </div>
                {l.antes && <div style={{ fontSize: 13, color: V.rojo, marginTop: 4 }}>{l.antes}</div>}
                {verArticulos && <Articulos key={kk} cargar={() => verArticulos(l)} />}
                {/* Si paga por banco (transferencia, remesa, confirming…), la deuda no la cobra el repartidor: no se le enseña (Rober, 6/12/2026). */}
                {l.cliente_codigo && tipoPago(l.forma_pago) !== 'banco' && <DeudaCliente docs={deuda?.[l.cliente_codigo]} enRuta={enRuta} />}
                <div style={{ fontSize: 13, color: V.gris, marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span>
                    📞 {l.telefono || 'Sin teléfono'}
                    {l.telefono_recordado ? ' (guardado de otra entrega)' : l.telefono_cambiado ? ' (corregido)' : ''}
                  </span>
                  <button type="button" onClick={() => onHoja({ tipo: 'telefono', linea: l })} style={{ background: 'none', border: 'none', color: V.verdeMed, textDecoration: 'underline', fontSize: 13, padding: 4 }}>
                    {l.telefono ? 'No es este: poner otro' : 'Poner un teléfono'}
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                  {l.telefono && (
                    <a href={`tel:${l.telefono.replace(/\s/g, '')}`} style={enlace}>
                      📞 Llamar
                    </a>
                  )}
                  {numeroWhatsApp(l.telefono) && (
                    <a
                      href={`https://wa.me/${numeroWhatsApp(l.telefono)}?text=${encodeURIComponent('Hola, soy el repartidor de Ofipapel. ')}`}
                      target="_blank"
                      rel="noreferrer"
                      style={enlace}
                    >
                      💬 WhatsApp
                    </a>
                  )}
                  {(l.direccion || l.poblacion) && (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([l.direccion, l.cp, l.poblacion, 'Tenerife'].filter(Boolean).join(', '))}`}
                      target="_blank"
                      rel="noreferrer"
                      style={enlace}
                    >
                      🗺️ Mapa
                    </a>
                  )}
                  {puedeCambiarRuta && !marcado && !l.traspaso && !l.viene_de && (
                    <button type="button" onClick={() => onHoja({ tipo: 'ruta', linea: l })} style={{ ...enlace, background: '#fff' }}>
                      🔀 Pasar a otro
                    </button>
                  )}
                  {l.traspaso?.estado === 'propuesto' && (
                    <button type="button" onClick={() => onRetirar(l)} style={{ ...enlace, background: '#fff', borderColor: V.naranja, color: V.naranja }}>
                      ✖ Retirar oferta
                    </button>
                  )}
                </div>
                {l.traspaso?.estado === 'aceptado' && (
                  <div style={{ marginTop: 10, background: '#f1f4f1', borderRadius: 10, padding: '8px 10px', fontSize: 14, color: V.gris }}>
                    Este pedido lo lleva ahora <b>{l.traspaso.a}</b>: lo marcará él.
                  </div>
                )}
                {modo === 'repartir' &&
                  l.traspaso?.estado !== 'aceptado' &&
                  (marcado ? (
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      {l.estado === 'no_entregado' && !noQuiere && !l.intento2 && (
                        <Boton color={V.rojo} onClick={() => onHoja({ tipo: 'no_entregado', linea: l })} style={{ flex: 1, fontSize: 14 }}>
                          2.º intento
                        </Boton>
                      )}
                      {l.estado === 'no_entregado' && (
                        <Boton onClick={() => (hayQueCobrar(l) ? onHoja({ tipo: 'cobro', linea: l }) : onAccion(l, 'entregado'))} style={{ flex: 1, fontSize: 14 }}>
                          ✅ Ya entregado
                        </Boton>
                      )}
                      <Boton claro color={V.gris} onClick={() => onAccion(l, 'deshacer')} style={{ flex: 1, fontSize: 14 }}>
                        Deshacer
                      </Boton>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 10, opacity: bloqueado ? 0.45 : 1 }}>
                      <Boton onClick={() => (hayQueCobrar(l) ? onHoja({ tipo: 'cobro', linea: l }) : onAccion(l, 'entregado'))} style={{ fontSize: 14, padding: '12px 4px' }}>
                        ✅<br />
                        Entregado
                      </Boton>
                      <Boton color={V.naranja} onClick={() => onHoja({ tipo: 'incidencia', linea: l })} style={{ fontSize: 14, padding: '12px 4px' }}>
                        ⚠️<br />
                        Incidencia
                      </Boton>
                      <Boton color={V.rojo} onClick={() => onHoja({ tipo: 'no_entregado', linea: l })} style={{ fontSize: 14, padding: '12px 4px' }}>
                        ❌<br />
                        No entregado
                      </Boton>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )
      })}
      {!orden.length && <Tarjeta>Esta ruta no tiene pedidos.</Tarjeta>}
    </div>
  )
}

const enlace: CSSProperties = {
  flex: 1,
  textAlign: 'center',
  border: `2px solid ${V.verdeMed}`,
  color: V.verde,
  borderRadius: 12,
  padding: '8px 4px',
  fontWeight: 600,
  fontSize: 14,
  textDecoration: 'none',
}

// ------------------------------------------------------------------ Hojas (abajo)
function Hoja({ titulo, children, onCerrar }: { titulo: string; children: ReactNode; onCerrar: () => void }) {
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 50, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', width: '100%', maxWidth: 560, borderRadius: '22px 22px 0 0', borderTop: `5px solid ${V.lima}`, padding: 16, paddingBottom: 28 }}
      >
        <div style={{ fontWeight: 700, fontSize: 18, color: V.verde, marginBottom: 12 }}>{titulo}</div>
        {children}
      </div>
    </div>
  )
}

function HojaOpciones({
  titulo,
  opciones,
  cabecera,
  onCerrar,
  onOk,
}: {
  titulo: string
  opciones: [string, string][]
  /** Lo que va encima de las opciones (p. ej. «Sí, cobrado» antes de los motivos de no cobro). */
  cabecera?: ReactNode
  onCerrar: () => void
  onOk: (detalle: string, nota?: string) => void
}) {
  const [otro, setOtro] = useState(false)
  const [nota, setNota] = useState('')
  return (
    <Hoja titulo={titulo} onCerrar={onCerrar}>
      {!otro ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {cabecera}
          {opciones.map(([v, t]) => (
            <Boton key={v} claro onClick={() => (v === 'otro' ? setOtro(true) : onOk(v))} style={{ textAlign: 'left' }}>
              {t}
            </Boton>
          ))}
          <Boton claro color={V.gris} onClick={onCerrar}>
            Cancelar
          </Boton>
        </div>
      ) : (
        <>
          <textarea
            autoFocus
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Explica qué ha pasado"
            rows={3}
            style={{ width: '100%', border: '2px solid #cfe0cf', borderRadius: 12, padding: 10, fontSize: 16 }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <Boton claro color={V.gris} onClick={() => setOtro(false)} style={{ flex: 1 }}>
              Atrás
            </Boton>
            <Boton disabled={!nota.trim()} onClick={() => onOk('otro', nota.trim())} style={{ flex: 2 }}>
              Guardar
            </Boton>
          </div>
        </>
      )}
    </Hoja>
  )
}

function HojaTelefono({ sesion, reparto, linea, onCerrar, onHecho }: { sesion: Sesion; reparto: RepartoApp; linea: LineaApp; onCerrar: () => void; onHecho: (tel: string | null) => void }) {
  const [tel, setTel] = useState(linea.telefono_cambiado ? (linea.telefono ?? '') : '')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const guardarTel = async (valor: string) => {
    setEnviando(true)
    setError(null)
    try {
      onHecho(await cambiarTelefono(sesion.token, linea.rt ?? reparto.tienda, linea.rn ?? reparto.numero, linea.vt, linea.vn, valor))
    } catch (e) {
      setError((e as ErrorApp).red ? 'Sin conexión: hace falta cobertura para guardarlo.' : (e as Error).message)
    } finally {
      setEnviando(false)
    }
  }
  return (
    <Hoja titulo={`Teléfono de ${linea.cliente}`} onCerrar={onCerrar}>
      <div style={{ fontSize: 14, color: V.gris, marginBottom: 8 }}>
        Escribe el número bueno. Se recordará para las próximas entregas a este cliente, y la oficina lo verá para corregir la ficha.
        {linea.telefono_original ? ` El que venía: ${linea.telefono_original}.` : ''}
      </div>
      <input
        type="tel"
        inputMode="tel"
        autoFocus
        value={tel}
        onChange={(e) => setTel(e.target.value.replace(/[^0-9+ ]/g, '').slice(0, 18))}
        placeholder="Por ejemplo 600 123 456"
        style={{ width: '100%', border: '2px solid #cfe0cf', borderRadius: 12, padding: 12, fontSize: 20, marginBottom: 10 }}
      />
      {error && <div style={{ color: V.rojo, marginBottom: 10 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <Boton claro color={V.gris} onClick={onCerrar} style={{ flex: 1 }}>
          Cancelar
        </Boton>
        <Boton disabled={enviando || tel.replace(/\D/g, '').length < 9} onClick={() => guardarTel(tel)} style={{ flex: 2 }}>
          Guardar
        </Boton>
      </div>
      {linea.telefono_cambiado && (
        <div style={{ textAlign: 'center', marginTop: 10 }}>
          <button type="button" disabled={enviando} onClick={() => guardarTel('')} style={{ background: 'none', border: 'none', color: V.rojo, textDecoration: 'underline', fontSize: 14, padding: 6 }}>
            Quitar el mío y volver al que venía
          </button>
        </div>
      )}
    </Hoja>
  )
}

/**
 * Oficina: cambiar un pedido de ruta (Rober, 23/11/2026). Destinos: los repartos abiertos y, de las rutas ya cerradas que no tienen
 * ninguno abierto en la lista, una por ruta (el servidor lo pasa al reparto abierto más nuevo de esa ruta; si no hay, avisa).
 */
function HojaCambioRutaOficina({ sesion, origen, linea, rutas, hoy, onCerrar, onHecho }: { sesion: Sesion; origen: RutaOficina; linea: LineaOficina; rutas: RutaOficina[]; hoy: string | null; onCerrar: () => void; onHecho: () => void }) {
  const [destino, setDestino] = useState<RutaOficina | null>(null)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const otras = rutas.filter((x) => !(x.tienda === origen.tienda && x.numero === origen.numero))
  const abiertas = otras.filter((x) => x.estado === 2)
  const conAbierta = new Set(abiertas.map((x) => x.ruta))
  const cerradas: RutaOficina[] = []
  for (const x of otras) {
    if (x.estado !== 2 && !conAbierta.has(x.ruta)) {
      conAbierta.add(x.ruta)
      cerradas.push(x)
    }
  }
  const lista = [...abiertas, ...cerradas].sort((a, b) => String(a.ruta).localeCompare(String(b.ruta)) || a.fecha.localeCompare(b.fecha))
  const hacer = async () => {
    if (!destino || enviando) return
    setEnviando(true)
    setError(null)
    try {
      await oficinaCambiarRuta(sesion.token, origen.tienda, origen.numero, linea.vt, linea.vn, destino.tienda, destino.numero, motivo.trim() || 'Cambio hecho desde la oficina')
      onHecho()
    } catch (e) {
      setError((e as Error).message)
      setEnviando(false)
    }
  }
  return (
    <Hoja titulo={`Cambiar de ruta: ${linea.cliente}`} onCerrar={onCerrar}>
      <div style={{ fontWeight: 700, color: V.verde, marginBottom: 6 }}>¿A qué ruta lo pasas? Toca una:</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '38vh', overflow: 'auto' }}>
        {lista.map((r) => {
          const dia = r.fecha === hoy ? 'hoy' : `del ${r.fecha.slice(8, 10)}/${r.fecha.slice(5, 7)}`
          return (
            <Boton key={`${r.tienda}-${r.numero}`} claro={destino !== r} onClick={() => setDestino(r)} style={{ textAlign: 'left', fontSize: 15 }}>
              <div>
                {destino === r ? '✔ ' : ''}
                {r.ruta ? `RUTA ${/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta} · ` : ''}
                {r.ruta_nombre} {r.repartidor ? `· ${r.repartidor}` : '· sin repartidor'}
              </div>
              <div style={{ fontSize: 13, fontWeight: 400, opacity: 0.85 }}>
                Reparto nº {r.numero} · {dia}
                {r.estado !== 2 ? ' · cerrada: irá al próximo reparto abierto de esa ruta' : ''}
              </div>
            </Boton>
          )
        })}
        {!lista.length && <div style={{ color: V.gris }}>No hay otras rutas a las que pasarlo.</div>}
      </div>
      <textarea
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        placeholder="¿Por qué? (opcional)"
        rows={2}
        style={{ width: '100%', border: '2px solid #cfe0cf', borderRadius: 12, padding: 10, fontSize: 16, marginTop: 10 }}
      />
      {error && <div style={{ color: V.rojo, marginTop: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Boton claro color={V.gris} onClick={onCerrar} style={{ flex: 1 }}>
          Cancelar
        </Boton>
        <Boton disabled={!destino || enviando} onClick={hacer} style={{ flex: 2 }}>
          {enviando ? 'Pasando…' : 'Pasar el pedido'}
        </Boton>
      </div>
    </Hoja>
  )
}

function HojaCambioRuta({ sesion, reparto, linea, onCerrar, onHecho }: { sesion: Sesion; reparto: RepartoApp; linea: LineaApp; onCerrar: () => void; onHecho: () => void }) {
  const [rutas, setRutas] = useState<RepartoApp[] | null>(null)
  const [destino, setDestino] = useState<RepartoApp | null>(null)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    rutasDestino(sesion.token)
      .then((r) => setRutas(r.filter((x) => !(x.tienda === reparto.tienda && x.numero === reparto.numero))))
      .catch((e: Error) => setError(e.message))
  }, [sesion.token, reparto.tienda, reparto.numero])
  const hacer = async () => {
    if (!destino) return
    try {
      await proponerTraspaso(sesion.token, reparto.tienda, reparto.numero, linea.vt, linea.vn, destino.tienda, destino.numero, motivo.trim())
      onHecho()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <Hoja titulo={`Pasar a otro repartidor: ${linea.cliente}`} onCerrar={onCerrar}>
      {!rutas && !error && <div style={{ color: V.gris }}>Cargando…</div>}
      {!!rutas?.length && <div style={{ fontWeight: 700, color: V.verde, marginBottom: 6 }}>¿A qué ruta se lo ofreces? Toca una. El otro repartidor tendrá que aceptarlo:</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '35vh', overflow: 'auto' }}>
        {rutas?.map((r) => {
          // Puede haber dos repartos abiertos de la misma ruta: se distinguen por la fecha y el número.
          const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' })
          const dia = r.fecha === hoy ? 'hoy' : `del ${r.fecha.slice(8, 10)}/${r.fecha.slice(5, 7)}`
          return (
            <Boton key={`${r.tienda}-${r.numero}`} claro={destino !== r} onClick={() => setDestino(r)} style={{ textAlign: 'left', fontSize: 15 }}>
              <div>
                {destino === r ? '✔ ' : ''}
                {r.ruta ? `RUTA ${/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta} · ` : ''}
                {r.ruta_nombre} {r.repartidor ? `· ${r.repartidor}` : '· sin repartidor'}
              </div>
              <div style={{ fontSize: 13, fontWeight: 400, opacity: 0.85 }}>
                Reparto nº {r.numero} · {dia} · {r.pedidos ?? 0} pedido{r.pedidos === 1 ? '' : 's'}
              </div>
            </Boton>
          )
        })}
        {rutas && !rutas.length && <div style={{ color: V.gris }}>No hay otras rutas abiertas hoy con repartidor.</div>}
      </div>
      <textarea
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        placeholder="¿Por qué? (opcional)"
        rows={2}
        style={{ width: '100%', border: '2px solid #cfe0cf', borderRadius: 12, padding: 10, fontSize: 16, marginTop: 10 }}
      />
      {error && <div style={{ color: V.rojo, marginTop: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <Boton claro color={V.gris} onClick={onCerrar} style={{ flex: 1 }}>
          Cancelar
        </Boton>
        <Boton disabled={!destino} onClick={hacer} style={{ flex: 2 }}>
          Ofrecer
        </Boton>
      </div>
    </Hoja>
  )
}

/**
 * Añadir una venta a mi reparto (Rober, 31/12/2026): la que no entró en ninguna ruta (por ejemplo, porque en GeminisWin no
 * se marcó para reparto). Se escribe el nº de venta o de factura del papel, se ve de quién es y se añade.
 */
function HojaAnadirVenta({ sesion, reparto, simulado, onCerrar, onAnadida }: { sesion: Sesion; reparto: RepartoApp; simulado?: boolean; onCerrar: () => void; onAnadida: (v: VentaAnadir) => void }) {
  const [busca, setBusca] = useState('')
  const [venta, setVenta] = useState<VentaAnadir | null>(null)
  const [hecha, setHecha] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const buscar = async () => {
    if (!busca.trim()) return
    setOcupado(true)
    setError(null)
    setVenta(null)
    setHecha(false)
    try {
      setVenta(await anadirVenta(sesion.token, reparto.tienda, reparto.numero, busca, false))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  const anadir = async () => {
    setOcupado(true)
    setError(null)
    try {
      // Modo oficina (Rober, 31/12/2026): se hace igual que el repartidor, pero de momento no se guarda.
      const v = simulado && venta ? venta : await anadirVenta(sesion.token, reparto.tienda, reparto.numero, busca, true)
      setHecha(true)
      onAnadida(v)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(false)
    }
  }
  return (
    <Hoja titulo="Añadir una venta a mi reparto" onCerrar={onCerrar}>
      <div style={{ color: V.gris, fontSize: 13.5, marginBottom: 8 }}>Escribe el número de la venta o de la factura que pone en el papel.</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          value={busca}
          onChange={(e) => (setBusca(e.target.value), setVenta(null), setHecha(false))}
          onKeyDown={(e) => e.key === 'Enter' && void buscar()}
          inputMode="numeric"
          placeholder="Ej.: 2477211"
          aria-label="Número de venta o de factura"
          style={{ flex: 1, minWidth: 0, border: '2px solid #cfe0cf', borderRadius: 12, padding: '10px 12px', fontSize: 20, fontFamily: '"IBM Plex Mono", monospace' }}
        />
        <Boton disabled={ocupado || !busca.trim()} onClick={() => void buscar()} style={{ fontSize: 15, padding: '6px 14px' }}>
          {ocupado && !venta ? '…' : 'Buscar'}
        </Boton>
      </div>
      {venta && (
        <div style={{ border: '1px solid #cfe0cf', borderRadius: 12, padding: '10px 12px', marginTop: 10 }}>
          <div style={{ fontWeight: 700, fontSize: 16 }}>{venta.cliente}</div>
          <div style={{ fontSize: 13.5, color: V.gris }}>
            {venta.factura ? `Factura ${venta.factura}` : `Venta ${venta.vt}/${venta.vn}`} · {euros(venta.total)}
          </div>
          {(venta.direccion || venta.poblacion) && <div style={{ fontSize: 13.5, color: V.gris }}>{[venta.direccion, venta.poblacion].filter(Boolean).join(' · ')}</div>}
          <Boton disabled={ocupado || hecha} claro={hecha} onClick={() => void anadir()} style={{ width: '100%', marginTop: 8, fontSize: 15 }}>
            {hecha ? (simulado ? '✔ Añadida (modo oficina: no se guarda)' : '✔ Añadida a tu reparto') : ocupado ? '…' : 'Añadir a mi reparto'}
          </Boton>
        </div>
      )}
      {error && <div style={{ color: V.rojo, marginTop: 8 }}>{error}</div>}
      <Boton onClick={onCerrar} style={{ width: '100%', marginTop: 10 }}>
        Hecho
      </Boton>
    </Hoja>
  )
}

/**
 * Coger pedidos de la ruta de un compañero que hoy no está (libre, vacaciones, o está en otra ruta y en esta no ha marcado
 * nada): pasan a mi ruta sin que nadie tenga que aceptarlo. Si el compañero sí está, se le pide que lo ofrezca él.
 */
function HojaCoger({ sesion, reparto, simulado, onCerrar, onCogido }: { sesion: Sesion; reparto: RepartoApp; simulado?: boolean; onCerrar: () => void; onCogido: (n: number) => void }) {
  const [rutas, setRutas] = useState<RepartoApp[] | null>(null)
  const [origen, setOrigen] = useState<RepartoApp | null>(null)
  const [datos, setDatos] = useState<{ repartidor: string | null; libre: boolean; lineas: PedidoCoger[] } | null>(null)
  const [cogidos, setCogidos] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Atlantic/Canary' })
  useEffect(() => {
    rutasDestino(sesion.token)
      .then((r) => setRutas(r.filter((x) => !(x.tienda === reparto.tienda && x.numero === reparto.numero) && x.fecha === hoy)))
      .catch((e: Error) => setError(e.message))
  }, [sesion.token, reparto.tienda, reparto.numero, hoy])
  const abrir = async (r: RepartoApp) => {
    setOrigen(r)
    setDatos(null)
    setError(null)
    try {
      setDatos(await cogerLista(sesion.token, r.tienda, r.numero))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const cogerUno = async (p: PedidoCoger) => {
    if (!origen) return
    const k = `${p.vt}-${p.vn}`
    setOcupado(k)
    setError(null)
    try {
      // Modo oficina: se ve como si lo cogiera, pero no se guarda (Rober, 31/12/2026).
      if (!simulado) await coger(sesion.token, origen.tienda, origen.numero, p.vt, p.vn, reparto.tienda, reparto.numero)
      setCogidos((c) => new Set(c).add(k))
      onCogido(1)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setOcupado(null)
    }
  }
  const nombre = (r: RepartoApp) => `${r.ruta ? `RUTA ${/^\d+$/.test(r.ruta) ? Number(r.ruta) : r.ruta} · ` : ''}${r.ruta_nombre}`
  return (
    <Hoja titulo={origen ? `Coger de ${nombre(origen)}` : 'Coger pedidos de otra ruta'} onCerrar={onCerrar}>
      {!origen && (
        <>
          {!rutas && !error && <div style={{ color: V.gris }}>Cargando…</div>}
          {!!rutas?.length && <div style={{ fontWeight: 700, color: V.verde, marginBottom: 6 }}>¿De qué ruta? Toca una:</div>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '50vh', overflow: 'auto' }}>
            {rutas?.map((r) => (
              <Boton key={`${r.tienda}-${r.numero}`} claro onClick={() => void abrir(r)} style={{ textAlign: 'left', fontSize: 15 }}>
                <div>
                  {nombre(r)} {r.repartidor ? `· ${r.repartidor}` : '· sin repartidor'}
                </div>
                <div style={{ fontSize: 13, fontWeight: 400, opacity: 0.85 }}>
                  {r.pedidos ?? 0} pedido{r.pedidos === 1 ? '' : 's'}
                </div>
              </Boton>
            ))}
            {rutas && !rutas.length && <div style={{ color: V.gris }}>No hay otras rutas abiertas hoy.</div>}
          </div>
        </>
      )}
      {origen && (
        <>
          {!datos && !error && <div style={{ color: V.gris }}>Cargando…</div>}
          {datos && !datos.libre && (
            <div style={{ color: V.rojo, marginBottom: 8 }}>
              {datos.repartidor} está trabajando hoy en esta ruta: pídele que te pase los pedidos desde su app («Pasar a otro repartidor»).
            </div>
          )}
          {datos?.libre && (
            <div style={{ color: V.gris, fontSize: 13.5, marginBottom: 8 }}>
              {datos.repartidor ? `${datos.repartidor} no está hoy en esta ruta.` : 'Esta ruta no tiene repartidor.'} Toca «Coger» en los que te llevas: pasan a tu ruta
              al momento.
            </div>
          )}
          {datos?.libre && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '50vh', overflow: 'auto' }}>
              {datos.lineas.map((p) => {
                const k = `${p.vt}-${p.vn}`
                const hecho = cogidos.has(k)
                return (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, border: '1px solid #cfe0cf', borderRadius: 12, padding: '8px 10px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700 }}>{p.cliente}</div>
                      <div style={{ fontSize: 13, color: V.gris }}>
                        {[p.direccion, p.poblacion].filter(Boolean).join(' · ')}
                        {p.bultos ? ` · ${p.bultos} bulto${p.bultos === 1 ? '' : 's'}` : ''}
                      </div>
                    </div>
                    <Boton disabled={hecho || ocupado != null} claro={hecho} onClick={() => void cogerUno(p)} style={{ fontSize: 14, padding: '6px 12px' }}>
                      {hecho ? '✔ Tuyo' : ocupado === k ? '…' : 'Coger'}
                    </Boton>
                  </div>
                )
              })}
              {!datos.lineas.length && <div style={{ color: V.gris }}>No le quedan pedidos sin entregar.</div>}
            </div>
          )}
        </>
      )}
      {error && <div style={{ color: V.rojo, marginTop: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        {origen && (
          <Boton claro color={V.gris} onClick={() => setOrigen(null)} style={{ flex: 1 }}>
            Otra ruta
          </Boton>
        )}
        <Boton onClick={onCerrar} style={{ flex: 1 }}>
          Hecho
        </Boton>
      </div>
    </Hoja>
  )
}
