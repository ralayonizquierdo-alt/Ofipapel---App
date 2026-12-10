import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { GwInput, GwWindow } from './index'
import { filaPorTecla } from './teclado'

export interface GwLookupColumn {
  key: string
  label: string
  width?: number
}

/**
 * Buscador de la tabla relacionada que abre el botón «···» de GeminisWin: rejilla con
 * filtro, doble clic o Intro para elegir, Esc para cerrar.
 */
export function GwLookupDialog<T extends Record<string, unknown>>({
  title,
  table,
  columns,
  searchColumns,
  orderBy,
  keyColumn,
  onPick,
  onClose,
  eq,
  ordenPrevio,
  filaRoja,
  filtroInicial = '',
  descendente = false,
  filtroOr,
  posicionar,
  capa = 'z-50',
}: {
  /** Columna por la que se «posiciona» como en GeminisWin: con el texto inicial (sin tocar), sale la lista entera por
   *  orden de esa columna empezando en ese texto (y unas filas de antes para subir), no filtrada. */
  posicionar?: string
  /** Clase de capa (z-index): por defecto z-50; dentro de una ventana flotante más alta, p. ej. «z-[500]». */
  capa?: string
  title: string
  table: string
  columns: GwLookupColumn[]
  searchColumns: string[]
  orderBy: string
  keyColumn: string
  onPick: (row: T) => void
  onClose: () => void
  /** Restricciones fijas (columna = valor), p. ej. { tipo: 'proveedor' } para no ofrecer acreedores. */
  eq?: Record<string, string>
  /** Columna por la que se ordena antes que `orderBy` (p. ej. «baja_orden»: los de baja al final). */
  ordenPrevio?: string
  /** Filas que salen en rojo (p. ej. empleados de baja). */
  filaRoja?: (r: T) => boolean
  /** Texto con el que se abre ya filtrado (p. ej. lo escrito en «Ver Presup.»). */
  filtroInicial?: string
  /** Lo más nuevo primero (p. ej. facturas: las de hoy arriba). */
  descendente?: boolean
  /** Búsqueda a medida: recibe lo tecleado y devuelve la expresión `or` de PostgREST (o null = sin
   *  filtro). Sustituye al «contiene» sobre searchColumns. Debe ser una función estable (de módulo). */
  filtroOr?: (texto: string) => string | null
}) {
  const [filtro, setFiltro] = useState(filtroInicial)
  const eqClave = JSON.stringify(eq ?? {})
  const [rows, setRows] = useState<T[]>([])
  const [sel, setSel] = useState(0)
  // Cada búsqueda lleva su número: si llega tarde la respuesta de una búsqueda anterior (p. ej. la lista completa
  // del principio, que es la más lenta), se descarta. Antes tapaba el resultado filtrado (Rober, 27/11/2026).
  const busqueda = useRef(0)
  const caja = useRef<HTMLDivElement>(null)
  // La fila elegida siempre a la vista (al posicionar, empieza unas filas más abajo).
  useEffect(() => {
    caja.current?.querySelector('tr.gw-selected')?.scrollIntoView({ block: 'nearest' })
  }, [sel, rows])

  useEffect(() => {
    const yo = ++busqueda.current
    const t = setTimeout(async () => {
      const cols = [...new Set([...columns.map((c) => c.key), ...(ordenPrevio ? [ordenPrevio] : [])])].join(', ')
      const eqs = Object.entries(JSON.parse(eqClave) as Record<string, string>)
      const ini = filtroInicial.trim()
      if (posicionar && ini && filtro.trim() === ini) {
        let antes = supabase.from(table).select(cols).lt(posicionar, ini).order(posicionar, { ascending: false }).limit(30)
        let desde = supabase.from(table).select(cols).gte(posicionar, ini).order(posicionar).limit(200)
        for (const [c, v] of eqs) { antes = antes.eq(c, v); desde = desde.eq(c, v) }
        const [a, d] = await Promise.all([antes, desde])
        if (yo !== busqueda.current) return
        const previas = ((a.data ?? []) as unknown as T[]).reverse()
        setRows([...previas, ...((d.data ?? []) as unknown as T[])])
        setSel(previas.length)
        return
      }
      let q = supabase.from(table).select(cols)
      if (ordenPrevio) q = q.order(ordenPrevio)
      q = q.order(orderBy, { ascending: !descendente }).limit(200)
      // Comas, comillas y paréntesis rompen la expresión de PostgREST: se cambian por «cualquier cosa» (%), no por un
      // espacio, para que «… 210D (Kit maletin)» siga encontrando el artículo.
      const f = filtro.trim().replace(/[,()"]/g, '%').replace(/\s*%+\s*/g, '%').replace(/^%+|%+$/g, '')
      const expr = !f ? null : filtroOr ? filtroOr(f) : searchColumns.map((c) => `${c}.ilike.%${f}%`).join(',')
      if (expr) q = q.or(expr)
      for (const [c, v] of eqs) q = q.eq(c, v)
      const { data } = await q
      if (yo !== busqueda.current) return
      setRows((data ?? []) as unknown as T[])
      setSel(0)
    }, 200)
    return () => clearTimeout(t)
  }, [filtro, table, orderBy, columns, searchColumns, eqClave, ordenPrevio, filtroOr, descendente, posicionar, filtroInicial])

  return (
    <div className={`fixed inset-0 ${capa} flex items-start justify-center bg-black/20 pt-24`} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <GwWindow title={title} onClose={onClose} className="w-[640px] max-w-[95vw]">
        <div className="flex flex-col gap-1.5">
          <GwInput
            autoFocus
            placeholder="Escribe para filtrar…"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            onKeyDown={(e) => {
              // Flechas, AvPág/RePág y Ctrl+Inicio/Fin mueven la fila; Intro = Aceptar.
              const n = filaPorTecla(e, sel, rows.length, 12)
              if (n != null) {
                e.preventDefault()
                setSel(n)
              } else if (e.key === 'Enter' && rows[sel]) {
                e.preventDefault()
                onPick(rows[sel])
              }
            }}
          />
          <div ref={caja} className="max-h-[360px] overflow-y-auto border border-[var(--gw-border)]">
            <table className="gw-grid">
              <thead className="sticky top-0">
                <tr>
                  {columns.map((c) => (
                    <th key={c.key} style={c.width ? { width: c.width } : undefined}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={columns.length} className="text-center text-[#6d6d6d]">
                      Sin registros.
                    </td>
                  </tr>
                )}
                {rows.map((r, i) => (
                  <tr
                    key={`${i}-${String(r[keyColumn])}`}
                    className={i === sel ? 'gw-selected' : filaRoja?.(r) ? 'font-bold text-[#c42b1c]' : ''}
                    onClick={() => setSel(i)}
                    onDoubleClick={() => onPick(r)}
                  >
                    {columns.map((c) => (
                      <td key={c.key}>{String(r[c.key] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-1.5">
            <button type="button" className="gw-btn" disabled={!rows[sel]} onClick={() => rows[sel] && onPick(rows[sel])}>
              Aceptar
            </button>
            <button type="button" className="gw-btn" onClick={onClose}>
              Cancelar
            </button>
          </div>
        </div>
      </GwWindow>
    </div>
  )
}
