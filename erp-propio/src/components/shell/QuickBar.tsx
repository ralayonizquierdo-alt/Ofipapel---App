import { useCallback, useEffect, useState } from 'react'
import type { LucideIcon } from 'lucide-react'
import { usePermisos } from '../../lib/PermisosContext'
import { COLOR_SECCION } from './secciones'
import { useAvisosPresupuestos } from '../../lib/avisosPresupuestos'
import { alternarPanel, useConversacion } from '../../nexa/conversacion'
import {
  Archive,
  Banknote,
  Boxes,
  FileSpreadsheet,
  Calculator,
  ClipboardList,
  DatabaseZap,
  HandCoins,
  LayoutDashboard,
  Clock,
  LogOut,
  NotebookText,
  RefreshCcw,
  ShoppingBasket,
  ShoppingCart,
  UserRoundPlus,
  UserRoundX,
  Users,
  Wrench,
} from 'lucide-react'

export interface QuickItem {
  label: string
  description: string
  icon: LucideIcon
  color: string
  to?: string
  action?: 'signout' | 'hacer-copia' | 'mi-fichaje'
}

// Barra lateral de accesos rápidos de GeminisWin, en el mismo orden que el original.
export const QUICK_ITEMS: QuickItem[] = [
  // Añadido (no está en GeminisWin): Panel de Control, la pantalla inicial.
  { label: 'Panel', description: 'Panel de Control', icon: LayoutDashboard, color: '#1f4e9c', to: '/resumen' },
  // Añadido (Rober, 03/11/2026): fichar desde el ordenador más cercano (se usa dos veces al día por persona).
  { label: 'Mi fichaje', description: 'Fichar entrada, pausa o salida (registro de jornada)', icon: Clock, color: '#127a12', action: 'mi-fichaje' },
  { label: 'Camb. Empl.', description: 'Cambiar Empleado', icon: UserRoundPlus, color: '#2f6fb5', action: 'signout' },
  { label: 'Cerrar Empl.', description: 'Cerrar Empleado', icon: UserRoundX, color: '#c0392b', action: 'signout' },
  { label: 'Clientes', description: 'Clientes', icon: Users, color: COLOR_SECCION.clientes, to: '/clientes' },
  { label: 'Pedidos', description: 'Pedidos de Clientes', icon: ShoppingBasket, color: COLOR_SECCION.pedidos, to: '/pedidos' },
  // Añadido: Presupuestos, con globo rojo cuando hay seguimientos para hoy (o vencidos) del empleado.
  { label: 'Presup.', description: 'Presupuestos', icon: ClipboardList, color: COLOR_SECCION.pedidos, to: '/presupuestos' },
  { label: 'Pagos', description: 'Gestor de Pagos de Clientes', icon: HandCoins, color: COLOR_SECCION.pagos, to: '/gestor-cobros-clientes' },
  { label: 'Caja', description: 'Caja', icon: Calculator, color: COLOR_SECCION.caja, to: '/caja' },
  { label: 'Ventas', description: 'TPV / Ventas', icon: Banknote, color: COLOR_SECCION.ventas, to: '/tpv' },
  { label: 'Reparaciones', description: 'Reparaciones', icon: Wrench, color: '#6b4f9e', to: '/reparaciones' },
  { label: 'Facturación', description: 'Facturas', icon: NotebookText, color: COLOR_SECCION.facturacion, to: '/facturacion' },
  { label: 'Compras', description: 'Gestor de Pedidos 2.0 (compras de la semana)', icon: ShoppingCart, color: COLOR_SECCION.compras, to: '/gestor-pedidos-proveedor/semanal' },
  { label: 'Artículos', description: 'Artículos', icon: Boxes, color: COLOR_SECCION.articulos, to: '/articulos' },
  { label: 'Listados', description: 'Generador de listados', icon: FileSpreadsheet, color: '#1f6f8b', to: '/listados' },
  { label: 'Traspasos', description: 'Traspasos entre Almacenes', icon: RefreshCcw, color: COLOR_SECCION.traspasos, to: '/traspasos' },
  { label: 'Reparar BD', description: 'Reparar Base de Datos', icon: DatabaseZap, color: '#2e7d32' },
  { label: 'Copia', description: 'Copia de Seguridad', icon: Archive, color: '#c99a1b', action: 'hacer-copia' },
  { label: 'Salir', description: 'Salir', icon: LogOut, color: '#1f4e9c', action: 'signout' },
]

export type LadoBarra = 'izquierda' | 'derecha' | 'arriba' | 'abajo'
const CLAVE_LADO = 'erp.barraAccesos.lado'

/** Lado de la pantalla donde va la barra de accesos (se recuerda en este navegador). */
export function useLadoBarra(): [LadoBarra, (l: LadoBarra) => void] {
  const [lado, setLado] = useState<LadoBarra>(() => {
    try {
      const v = localStorage.getItem(CLAVE_LADO)
      return v === 'derecha' || v === 'arriba' || v === 'abajo' ? v : 'izquierda'
    } catch {
      return 'izquierda'
    }
  })
  const cambiar = useCallback((l: LadoBarra) => {
    setLado(l)
    try {
      localStorage.setItem(CLAVE_LADO, l)
    } catch {
      /* sin almacenamiento: vale para esta sesión */
    }
  }, [])
  return [lado, cambiar]
}

/** Lado más cercano al puntero: donde se acopla la barra al soltarla. */
function ladoMasCercano(x: number, y: number): LadoBarra {
  const d = { izquierda: x, derecha: window.innerWidth - x, arriba: y, abajo: window.innerHeight - y }
  return (Object.keys(d) as LadoBarra[]).reduce((a, b) => (d[b] < d[a] ? b : a))
}

/**
 * Barra de accesos rápidos. Como en GeminisWin, se coge por el asa punteada y se suelta junto a
 * cualquier borde de la pantalla (izquierda, derecha, arriba o abajo); mientras se arrastra, el
 * borde donde quedará se marca en azul.
 */
export function QuickBar({
  onRun,
  onHover,
  lado,
  onLado,
}: {
  onRun: (i: QuickItem) => void
  onHover: (text: string | null) => void
  lado: LadoBarra
  onLado: (l: LadoBarra) => void
}) {
  const { puedeRuta } = usePermisos()
  const avisos = useAvisosPresupuestos()
  const [destino, setDestino] = useState<LadoBarra | null>(null)
  const horizontal = lado === 'arriba' || lado === 'abajo'

  useEffect(() => {
    if (!destino) return
    const mover = (e: PointerEvent) => setDestino(ladoMasCercano(e.clientX, e.clientY))
    const soltar = (e: PointerEvent) => {
      onLado(ladoMasCercano(e.clientX, e.clientY))
      setDestino(null)
    }
    const cancelar = (e: KeyboardEvent) => e.key === 'Escape' && setDestino(null)
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
    window.addEventListener('keydown', cancelar)
    return () => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
      window.removeEventListener('keydown', cancelar)
    }
  }, [destino, onLado])

  const borde = { izquierda: 'border-r', derecha: 'border-l', arriba: 'border-b', abajo: 'border-t' }[lado]
  return (
    <div
      className={`flex flex-none items-stretch border-[var(--gw-border)] bg-[var(--gw-face)] ${borde} ${
        horizontal ? 'h-[62px] flex-row overflow-x-auto px-1' : 'w-[72px] flex-col overflow-y-auto py-1'
      }`}
    >
      <div
        title="Arrastra para colocar la barra en otro lado de la pantalla"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          setDestino(lado)
        }}
        className={`flex-none cursor-move touch-none ${horizontal ? 'mr-1 w-[8px]' : 'mb-1 h-[8px]'} bg-[radial-gradient(#808080_1px,transparent_1.2px)] bg-[length:4px_4px]`}
      />
      <BotonNexa horizontal={horizontal} onHover={onHover} />
      {QUICK_ITEMS.map((q) => {
        const construida = Boolean(q.to || q.action)
        // En gris también lo que el grupo de acceso no permite.
        const enabled = construida && (!q.to || puedeRuta(q.to))
        const motivo = construida ? 'Sin permiso: tu grupo de acceso no tiene esta opción' : 'Aún no disponible en el ERP propio'
        const Icon = q.icon
        const globo = q.to === '/presupuestos' ? avisos : 0
        return (
          <button
            key={q.label}
            type="button"
            disabled={!enabled}
            title={enabled ? (globo ? `${q.description} — ${globo} para llamar hoy` : q.description) : motivo}
            onClick={() => onRun(q)}
            onMouseEnter={() => onHover(enabled ? q.description : `${q.description} — ${motivo}`)}
            onMouseLeave={() => onHover(null)}
            className={`relative flex flex-none flex-col items-center justify-center gap-[2px] border ${q.action === 'mi-fichaje' ? 'border-[#127a12] bg-[#e8f5e8]' : 'border-transparent'} hover:border-[var(--gw-border)] hover:bg-[#e5f1fb] disabled:opacity-45 disabled:hover:border-transparent disabled:hover:bg-transparent ${
              horizontal ? 'w-[72px]' : 'py-[4px]'
            }`}
          >
            <Icon size={q.action === 'mi-fichaje' ? 34 : 30} color={q.color} fill={q.color} fillOpacity={0.16} strokeWidth={2.1} absoluteStrokeWidth />
            <span className={`whitespace-nowrap text-[11px] leading-[12px] ${q.action === 'mi-fichaje' ? 'font-bold text-[#127a12]' : 'text-black'}`}>{q.label}</span>
            {globo > 0 && (
              <span className="absolute right-[6px] top-[1px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full border border-white bg-[#d92020] px-[4px] text-[11px] font-bold leading-none text-white shadow">
                {globo > 99 ? '99+' : globo}
              </span>
            )}
          </button>
        )
      })}
      {destino && <MarcaDestino lado={destino} />}
    </div>
  )
}

/**
 * NEXA, siempre a mano (Rober, 30/12/2026): primera de la barra y fija aunque la barra se desplace.
 * Abre y cierra su panel, igual que Ctrl+Espacio.
 * La cara es un vídeo en bucle de 8 s, recortado y sin sonido, del que hizo Rober.
 */
function BotonNexa({ horizontal, onHover }: { horizontal: boolean; onHover: (text: string | null) => void }) {
  const { abierto, pensando, sinLeer } = useConversacion()
  const base = `${import.meta.env.BASE_URL}nexa/nexa-boton`
  // Quien tiene Windows con las animaciones apagadas ve la imagen fija.
  const quieta = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const ayuda = pensando ? 'NEXA está pensando…' : sinLeer ? 'NEXA: tienes una respuesta nueva' : 'NEXA, asistente inteligente (Ctrl+Espacio)'
  return (
    <button
      type="button"
      aria-pressed={abierto}
      title={ayuda}
      onClick={alternarPanel}
      onMouseEnter={() => onHover(ayuda)}
      onMouseLeave={() => onHover(null)}
      className={`sticky z-10 flex flex-none flex-col items-center justify-center gap-[2px] bg-[var(--gw-face)] outline-none focus-visible:ring-2 focus-visible:ring-[#1f6fe0] ${
        horizontal ? '-left-1 w-[76px]' : '-top-1 pb-[4px] pt-[8px]'
      }`}
    >
      <span
        className={`block overflow-hidden rounded-full border-2 bg-[#020617] ${horizontal ? 'h-[40px] w-[40px]' : 'h-[52px] w-[52px]'} ${
          abierto ? 'border-[#1f6fe0]' : 'border-[#9db7dd] hover:border-[#1f6fe0]'
        } ${pensando ? 'motion-safe:animate-pulse' : ''}`}
      >
        {quieta ? (
          <img src={`${base}.webp`} alt="" className="pointer-events-none h-full w-full object-cover" />
        ) : (
          <video src={`${base}.mp4`} poster={`${base}.webp`} autoPlay loop muted playsInline disablePictureInPicture aria-hidden tabIndex={-1} className="pointer-events-none h-full w-full object-cover" />
        )}
      </span>
      <span className="text-[11px] font-bold leading-[12px] tracking-wide text-[#1f4e9c]">NEXA</span>
      {sinLeer && !abierto && <span className="absolute right-[10px] top-[3px] h-3 w-3 rounded-full border-2 border-white bg-[#d92020]" />}
    </button>
  )
}

/** Franja azul semitransparente en el borde donde se acoplará la barra al soltarla. */
function MarcaDestino({ lado }: { lado: LadoBarra }) {
  const pos = {
    izquierda: 'left-0 top-0 h-full w-[72px]',
    derecha: 'right-0 top-0 h-full w-[72px]',
    arriba: 'left-0 top-0 h-[62px] w-full',
    abajo: 'bottom-0 left-0 h-[62px] w-full',
  }[lado]
  return (
    <div className="pointer-events-none fixed inset-0 z-[200] cursor-move">
      <div className={`absolute ${pos} border-2 border-[#0078d7] bg-[#0078d7]/25`} />
    </div>
  )
}
