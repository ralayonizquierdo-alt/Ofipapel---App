// Gestor 2.0 → «Propuestas de proveedor» → abonos (facturas en negativo) que han llegado por correo (Rober, 31/12/2026):
// un abono no se compara con el pedido, se cuadra con la reclamación abierta en el Gestor de Devoluciones. Al cuadrarlo se
// guarda el PDF en la reclamación, esta queda abonada, el correo atendido y Gemma recibe la compra negativa.

import { useCallback, useEffect, useState } from 'react'
import { Check, FileText, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { confirmarDocumentoProveedor } from '../../../roturas-app/datos'
import { avisarDocumentos } from './documentosAtendidos'

interface Reclamacion {
  id: number
  numero: string
  fecha: string
  articulo_codigo: string | null
  articulo_referencia: string | null
  articulo_descripcion: string | null
  cantidad: number
  importe_estimado: number | null
  origen_rotura: string | null
  numero_pedido_geminis: string | null
  numero_factura_proveedor: string | null
}
interface Abono {
  id: number
  recibido_en: string | null
  adjunto_nombre: string
  archivo: string | null
  proveedor_codigo: string | null
  documento_numero: string | null
  total: number
  pedido_numero: number | null
  lectura: unknown
  proveedor: { nombre: string | null } | null
}

const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('es-ES', { timeZone: 'Atlantic/Canary', day: '2-digit', month: '2-digit' }) : '')
const importe = (r: Reclamacion) => Math.round(Number(r.cantidad) * Number(r.importe_estimado ?? 0) * 100) / 100

/** Reclamaciones que responde el abono: las del pedido o la factura que cita; si no cita ninguna, la única de ese importe. */
export function reclamacionesDelAbono(a: Pick<Abono, 'pedido_numero' | 'lectura' | 'total'>, rs: Reclamacion[]): number[] {
  const texto = JSON.stringify(a.lectura ?? '')
  const cita = (n: string | null) => !!n && n.length >= 3 && new RegExp(`(^|[^0-9A-Za-z])${n.replace(/[^\w]/g, '\\$&')}([^0-9A-Za-z]|$)`).test(texto)
  const total = Math.abs(a.total)
  const cuadra = (r: Reclamacion) => Math.abs(importe(r) - total) <= 0.02
  const citadas = rs.filter((r) => (a.pedido_numero != null && Number(r.numero_pedido_geminis) === Number(a.pedido_numero)) || cita(r.numero_factura_proveedor))
  // Citadas pero solo una da el importe: esa es la que abonan; las demás siguen reclamadas.
  const candidatas = citadas.length ? citadas : rs
  const exactas = candidatas.filter(cuadra)
  if (exactas.length === 1) return [exactas[0].id]
  return citadas.map((r) => r.id)
}

export function AbonosCorreo() {
  const [abonos, setAbonos] = useState<{ a: Abono; rs: Reclamacion[]; marcadas: Set<number> }[]>([])
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('correo_proveedor_documento')
      .select('id, recibido_en, adjunto_nombre, archivo, proveedor_codigo, documento_numero, total, pedido_numero, lectura, proveedor(nombre)')
      .in('tipo', ['factura', 'albaran'])
      .lt('total', 0)
      .in('estado', ['nuevo', 'error'])
      .order('recibido_en', { ascending: false })
      .limit(50)
    if (e) return setError(e.message)
    const as = ((data ?? []) as unknown[]).map((x) => {
      const r = x as Abono & { proveedor: Abono['proveedor'] | Abono['proveedor'][] }
      return { ...r, total: Number(r.total), proveedor: Array.isArray(r.proveedor) ? (r.proveedor[0] ?? null) : r.proveedor } as Abono
    })
    const provs = [...new Set(as.map((a) => a.proveedor_codigo).filter((x): x is string => !!x))]
    let rs: (Reclamacion & { proveedor_codigo: string })[] = []
    if (provs.length) {
      const { data: d, error: e2 } = await supabase
        .from('rotura_expediente')
        .select('id, numero, fecha, proveedor_codigo, articulo_codigo, articulo_referencia, articulo_descripcion, cantidad, importe_estimado, origen_rotura, numero_pedido_geminis, numero_factura_proveedor')
        .in('proveedor_codigo', provs)
        .in('estado', ['ABONO_PROVEEDOR', 'PENDIENTE', 'SEPARADO_PROVEEDOR'])
        .is('anulado_en', null)
        .is('tipo_cuadre', null)
        .order('id', { ascending: false })
      if (e2) return setError(e2.message)
      rs = (d ?? []) as typeof rs
    }
    setAbonos(as.map((a) => {
      const suyas = rs.filter((r) => r.proveedor_codigo === a.proveedor_codigo)
      return { a, rs: suyas, marcadas: new Set(reclamacionesDelAbono(a, suyas)) }
    }))
  }, [])
  useEffect(() => {
    void cargar()
  }, [cargar])

  async function verPdf(a: Abono) {
    if (!a.archivo) return
    const { data, error: e } = await supabase.storage.from('correo_proveedores').createSignedUrl(a.archivo, 600)
    if (e || !data) return setError(e?.message ?? 'No se ha podido abrir el PDF.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function quitar(a: Abono) {
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', { p_id: a.id, p_estado: 'revisado' })
    if (e) return setError(e.message)
    avisarDocumentos()
    void cargar()
  }

  async function cuadrar(a: Abono, rs: Reclamacion[]) {
    if (!a.archivo) return
    setOcupado(a.id)
    setError(null)
    setHecho(null)
    try {
      const { data: pdf, error: e } = await supabase.storage.from('correo_proveedores').download(a.archivo)
      if (e || !pdf) return setError(e?.message ?? 'No se ha podido leer el PDF del abono.')
      const f = new FormData()
      for (const r of rs) f.append('expedienteIdsAbono', String(r.id))
      f.append('archivo', new File([pdf], a.adjunto_nombre, { type: 'application/pdf' }))
      f.set('observaciones', `Abono ${a.documento_numero ?? ''} recibido por correo el ${fecha(a.recibido_en)}: ${eur(a.total)}.`)
      f.set('documentoCorreo', String(a.id))
      const r = await confirmarDocumentoProveedor(f)
      if (!r.ok) return setError(r.error)
      setHecho(`Abono ${a.documento_numero ?? ''} de ${r.proveedorNombre} cuadrado con ${rs.map((x) => x.numero).join(', ')}.${r.gemma ? ' Gemma tiene el encargo de meterlo en GeminisWin.' : ''}`)
      avisarDocumentos()
      await cargar()
    } finally {
      setOcupado(null)
    }
  }

  return (
    <>
      {error && <p role="alert" className="text-[14px] font-bold text-[#c42b1c]">{error}</p>}
      {hecho && <p role="status" className="rounded-xl border border-[#b7dfc0] bg-[#effaf1] px-3 py-2 text-[14px] font-semibold text-[#185a18]">{hecho}</p>}
      {abonos.map(({ a, rs, marcadas }) => {
        const elegidas = rs.filter((r) => marcadas.has(r.id))
        const sinPrecio = elegidas.some((r) => r.importe_estimado == null)
        const dif = Math.round((Math.abs(a.total) - elegidas.reduce((s, r) => s + importe(r), 0)) * 100) / 100
        return (
          <article key={a.id} className="flex flex-col gap-2 rounded-2xl border border-[#c9d3e8] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="rounded-full bg-[#1d3a8a] px-2 py-0.5 text-[12px] font-bold text-white">ABONO</span>
              <b className="text-[15px]">{a.proveedor?.nombre ?? a.proveedor_codigo ?? 'Proveedor sin identificar'}</b>
              <span className="text-[13px]">
                {a.documento_numero ?? '—'} · {eur(a.total)}
                {a.pedido_numero != null && ` · del pedido ${a.pedido_numero}`}
              </span>
              <span className="text-[12px] text-[#5b6680]">recibido {fecha(a.recibido_en)}</span>
              <span className="flex-1" />
              <button type="button" disabled={!a.archivo} onClick={() => void verPdf(a)} className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd] disabled:opacity-40">
                <FileText size={14} /> PDF
              </button>
              <button type="button" disabled={ocupado === a.id} onClick={() => void quitar(a)} title="No tiene que ver con ninguna reclamación: quitarlo de esta lista" className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd] disabled:opacity-40">
                <X size={14} /> Quitar de la lista
              </button>
            </div>
            {rs.length === 0 ? (
              <p className="text-[13px] text-[#5b6680]">Este proveedor no tiene ninguna reclamación abierta en Devoluciones.</p>
            ) : (
              <>
                <p className="text-[13px] font-semibold">{marcadas.size ? 'Responde a esta reclamación:' : 'Marca la reclamación a la que responde:'}</p>
                <div className="flex max-h-[260px] flex-col overflow-y-auto">
                  {[...rs].sort((x, y) => Number(elegidas.includes(y)) - Number(elegidas.includes(x))).map((r) => (
                    <label key={r.id} className="flex min-h-[32px] cursor-pointer items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0"
                        checked={marcadas.has(r.id)}
                        onChange={() => setAbonos((v) => v.map((x) => {
                          if (x.a.id !== a.id) return x
                          const m = new Set(x.marcadas)
                          if (m.has(r.id)) m.delete(r.id)
                          else m.add(r.id)
                          return { ...x, marcadas: m }
                        }))}
                      />
                      <span>
                        <b>{r.numero}</b> · {r.origen_rotura === 'FALTA' ? 'falta' : 'rotura'} · {Number(r.cantidad).toLocaleString('de-DE')} × {r.articulo_codigo} {r.articulo_descripcion} (ref. {r.articulo_referencia ?? '—'}) ·{' '}
                        {r.importe_estimado == null ? 'sin precio' : eur(importe(r))}
                      </span>
                    </label>
                  ))}
                </div>
                {elegidas.length > 0 && (
                  <p className={`text-[13px] font-semibold ${dif === 0 && !sinPrecio ? 'text-[#185a18]' : 'text-[#8a4b00]'}`}>
                    {dif === 0 && !sinPrecio
                      ? '✓ El importe coincide al céntimo.'
                      : sinPrecio
                        ? 'Ojo: hay reclamaciones sin precio, no se puede comprobar el importe.'
                        : `Ojo: el abono es de ${eur(Math.abs(a.total))} y lo marcado suma ${eur(Math.abs(a.total) - dif)} (${eur(Math.abs(dif))} de diferencia).`}
                  </p>
                )}
                <button
                  type="button"
                  disabled={!elegidas.length || !a.archivo || ocupado != null}
                  onClick={() => void cuadrar(a, elegidas)}
                  className="flex h-9 items-center gap-1 self-start rounded-full bg-[#1A5C1A] px-4 text-[14px] font-semibold text-white hover:bg-[#144a14] disabled:opacity-50"
                >
                  <Check size={15} /> {ocupado === a.id ? 'Cuadrando…' : 'Cuadrar el abono con la reclamación'}
                </button>
              </>
            )}
          </article>
        )
      })}
    </>
  )
}
