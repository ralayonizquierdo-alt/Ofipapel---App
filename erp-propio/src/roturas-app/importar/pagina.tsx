// TEMPORAL · Carga de las devoluciones de la app antigua (17/12/2026). Se usa UNA vez y después se borra,
// junto con las funciones fn_rotura_importar_app* (20261217b). No está en el menú: /roturas-peticion/importar,
// solo administradores. Se elige el zip «ficheros-devoluciones.zip» que exportó la app: lleva dentro
// expedientes.json y los ficheros. Primero hace un ENSAYO que no guarda nada. Se puede repetir sin duplicar.

import * as React from 'react'
import { unzipSync } from 'fflate'

import { supabase } from '../../lib/supabase'
import { usePermisos } from '../../lib/PermisosContext'
import { Button } from '../ui/button'
import { Cargando } from '../cargando'

interface DocAntiguo { id: string; tipo: string; storagePath: string; nombreOriginal: string; subidoPor: string; fecha: string; ficheroEnZip: string | null }
interface HistAntiguo { estadoAnterior: string | null; estadoNuevo: string; usuarioNombre: string; observaciones: string | null; fecha: string }
interface ExpAntiguo {
  id: string; numero: string; articuloCodigoInterno: string; articuloReferencia: string; articuloDescripcion: string
  proveedorNombre: string; cantidad: number; descripcion: string | null; origenRotura: string; procedenciaNombre: string | null
  empleadoSolicitanteNombre: string; numeroEmpleadoEntrega: string; nombreEmpleadoEntrega: string; numeroTraspaso: string
  fechaCompra: string | null; numeroPeticion: string | null; importeEstimado: number | null; observaciones: string | null
  creadoOffline: boolean; anuladoAt: string | null; anuladoMotivo: string | null; createdAt: string; updatedAt: string
  motivo: string; estadoActual: string; historialEstados: HistAntiguo[]; documentos: DocAntiguo[]
  reclamacionPdfPath?: string | null; reclamacionEnviadaAt?: string | null
  abonoProveedorArchivos?: { storagePath: string; nombreArchivo: string }[] | null
  loteAbonoId?: string | null; tipoCuadre?: string | null; gerenciaAvisadaAt?: string | null
  compensacionObservaciones?: string | null; traspasoAlmacen4Numero?: string | null
}
interface Ensayo {
  exps: ExpAntiguo[]
  ficheros: Map<string, Uint8Array>
  proveedor: Map<string, string>
  sinProveedor: string[]
  sinArticulo: string[]
  sinFichero: number
  porEstado: Record<string, number>
}

const norm = (x: string) => x.normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, '').toUpperCase()
const seguro = (x: string) => x.normalize('NFD').replace(/[^\w.-]+/g, '_').slice(-80) || 'fichero'
const mensaje = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e))
/** Nombre del fichero dentro de la carpeta del expediente que lo guarda (siempre el mismo, para poder repetir). */
const nombreEnCarpeta = (d: DocAntiguo) => `hist-${d.id.replace(/[^\w-]/g, '')}-${seguro(d.nombreOriginal)}`

export default function ImportarHistoricoPage() {
  const { realAdmin, cargando } = usePermisos()
  const [paso, setPaso] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [ensayo, setEnsayo] = React.useState<Ensayo | null>(null)
  const [hecho, setHecho] = React.useState<{ nuevos: number; yaEstaban: number; ficheros: number; fallos: string[]; contador: string } | null>(null)

  async function leer(f: File) {
    setError(null); setHecho(null); setEnsayo(null)
    try {
      setPaso('Abriendo el zip…')
      const zip = unzipSync(new Uint8Array(await f.arrayBuffer()))
      const ficheros = new Map(Object.entries(zip))
      const json = [...ficheros.keys()].find((k) => k.endsWith('expedientes.json'))
      if (!json) throw new Error('Este zip no lleva expedientes.json: tiene que ser el de los ficheros.')
      const exps = (JSON.parse(new TextDecoder().decode(ficheros.get(json)!)) as ExpAntiguo[]).sort((a, b) => a.numero.localeCompare(b.numero))

      setPaso('Comparando con el ERP…')
      const provErp: { codigo: string; nombre: string | null }[] = []
      for (let d = 0; ; d += 1000) {
        const { data, error: e } = await supabase.from('proveedor').select('codigo, nombre').order('codigo').range(d, d + 999)
        if (e) throw new Error(e.message)
        provErp.push(...(data ?? []))
        if (!data || data.length < 1000) break
      }
      const porNombre = new Map<string, string[]>()
      for (const p of provErp) if (p.nombre) porNombre.set(norm(p.nombre), [...(porNombre.get(norm(p.nombre)) ?? []), p.codigo])
      const proveedor = new Map<string, string>()
      const sinProveedor: string[] = []
      for (const n of new Set(exps.map((e) => e.proveedorNombre))) {
        const c = porNombre.get(norm(n)) ?? []
        if (c.length === 1) proveedor.set(n, c[0])
        else sinProveedor.push(`${n} (${c.length ? 'hay ' + c.length + ' con ese nombre' : 'no está'})`)
      }
      const codigos = [...new Set(exps.map((e) => e.articuloCodigoInterno.trim()))]
      const existen = new Set<string>()
      for (let i = 0; i < codigos.length; i += 200) {
        const { data, error: e } = await supabase.from('articulo').select('codigo_interno').in('codigo_interno', codigos.slice(i, i + 200))
        if (e) throw new Error(e.message)
        for (const x of data ?? []) existen.add(x.codigo_interno as string)
      }
      const porEstado: Record<string, number> = {}
      let sinFichero = 0
      for (const e of exps) {
        porEstado[e.estadoActual] = (porEstado[e.estadoActual] ?? 0) + 1
        for (const d of e.documentos) if (!d.ficheroEnZip || !ficheros.has(d.ficheroEnZip)) sinFichero++
      }
      setEnsayo({ exps, ficheros, proveedor, sinProveedor, sinArticulo: codigos.filter((c) => !existen.has(c)), sinFichero, porEstado })
    } catch (e) {
      setError(mensaje(e))
    } finally {
      setPaso(null)
    }
  }

  async function importar() {
    if (!ensayo) return
    if (!confirm(`Se van a cargar ${ensayo.exps.length} devoluciones y sus ficheros en el ERP.\n\n¿Seguir?`)) return
    setError(null)
    const r = { nuevos: 0, yaEstaban: 0, ficheros: 0, fallos: [] as string[], contador: '' }
    const { exps, ficheros } = ensayo
    try {
      // Cada fichero se guarda una sola vez, en la carpeta de la primera devolución que lo nombra (van por número).
      // Los del cuadre de un lote, en la primera devolución del lote: ahí es donde los busca la pantalla.
      const guarda = new Map<string, { exp: ExpAntiguo; doc: DocAntiguo }>()
      for (const e of exps) for (const d of e.documentos) if (d.ficheroEnZip && ficheros.has(d.ficheroEnZip) && !guarda.has(d.storagePath)) guarda.set(d.storagePath, { exp: e, doc: d })
      const idErp = new Map<string, number>()
      const ruta = (origen: string | null | undefined, e: ExpAntiguo): string | null => {
        const g = origen ? guarda.get(origen) : undefined
        if (!g) return null
        return `${g.exp.id === e.id ? '{ID}' : idErp.get(g.exp.id)}/${nombreEnCarpeta(g.doc)}`
      }
      const lotes = new Set<string>()

      let n = 0
      for (const e of exps) {
        setPaso(`Cargando devoluciones: ${++n} de ${exps.length}…`)
        const primeraDelLote = !!e.loteAbonoId && !lotes.has(e.loteAbonoId)
        if (e.loteAbonoId) lotes.add(e.loteAbonoId)
        const delLote = e.loteAbonoId ? exps.filter((x) => x.loteAbonoId === e.loteAbonoId) : []
        const { data, error: err } = await supabase.rpc('fn_rotura_importar_app', {
          p: {
            origen_id: e.id, numero: e.numero, estado: e.estadoActual, articulo_codigo: e.articuloCodigoInterno.trim(),
            articulo_referencia: e.articuloReferencia, articulo_descripcion: e.articuloDescripcion, proveedor_codigo: ensayo.proveedor.get(e.proveedorNombre) ?? '',
            cantidad: e.cantidad, motivo: e.motivo, descripcion: e.descripcion, origen_rotura: e.origenRotura, procedencia: e.procedenciaNombre,
            empleado_entrega: e.nombreEmpleadoEntrega, empleado_entrega_numero: e.numeroEmpleadoEntrega, fecha_compra: e.fechaCompra,
            coste_unitario: e.importeEstimado, observaciones: e.observaciones, reclamacion_enviada_en: e.reclamacionEnviadaAt ?? null,
            reclamacion_pdf: ruta(e.reclamacionPdfPath, e), tipo_cuadre: e.tipoCuadre ?? null, compensacion_observaciones: e.compensacionObservaciones ?? null,
            creado_offline: e.creadoOffline, anulado_en: e.anuladoAt, anulado_motivo: e.anuladoMotivo, creado_por: e.empleadoSolicitanteNombre,
            creado_en: e.createdAt, actualizado_en: e.updatedAt, numero_traspaso: e.numeroTraspaso, numero_peticion: e.numeroPeticion,
            traspaso_almacen4_numero: e.traspasoAlmacen4Numero ?? null,
            lote: e.loteAbonoId
              ? {
                  id: e.loteAbonoId,
                  tipo: delLote.some((x) => x.tipoCuadre === 'ABONO') ? 'ABONO' : 'COMPENSACION_GENERO',
                  pdf_ruta: primeraDelLote ? ruta(e.abonoProveedorArchivos?.[0]?.storagePath, e) : null,
                  en: delLote.reduce((m, x) => (x.updatedAt > m ? x.updatedAt : m), e.updatedAt),
                  registrado_en: e.gerenciaAvisadaAt ?? null,
                  traspaso_almacen4_numero: e.traspasoAlmacen4Numero ?? null,
                }
              : null,
            historial: e.historialEstados.map((h) => ({ estado_anterior: h.estadoAnterior, estado_nuevo: h.estadoNuevo, quien: h.usuarioNombre, observaciones: h.observaciones, en: h.fecha })),
          },
        })
        if (err) { r.fallos.push(`${e.numero}: ${err.message}`); continue }
        const res = data as { id: number; nuevo: boolean }
        idErp.set(e.id, res.id)
        if (res.nuevo) r.nuevos++
        else r.yaEstaban++
      }

      n = 0
      for (const [origen, g] of guarda) {
        setPaso(`Subiendo ficheros: ${++n} de ${guarda.size}…`)
        const id = idErp.get(g.exp.id)
        if (!id) continue
        const destino = `${id}/${nombreEnCarpeta(g.doc)}`
        const pdf = g.doc.ficheroEnZip!.toLowerCase().endsWith('.pdf')
        const { error: eSube } = await supabase.storage.from('roturas').upload(destino, new Blob([ficheros.get(g.doc.ficheroEnZip!)! as BlobPart], { type: pdf ? 'application/pdf' : 'image/jpeg' }), { contentType: pdf ? 'application/pdf' : 'image/jpeg', upsert: false })
        if (eSube && !/exist|duplicate/i.test(eSube.message)) { r.fallos.push(`${g.exp.numero} · ${g.doc.nombreOriginal}: ${eSube.message}`); continue }
        const { error: eDoc } = await supabase.rpc('fn_rotura_importar_app_doc', { p_expediente: id, p_tipo: g.doc.tipo, p_nombre: g.doc.nombreOriginal, p_ruta: destino, p_origen_ruta: origen, p_en: g.doc.fecha, p_por: g.doc.subidoPor })
        if (eDoc) r.fallos.push(`${g.exp.numero} · ${g.doc.nombreOriginal}: ${eDoc.message}`)
        else r.ficheros++
      }

      setPaso('Poniendo el contador…')
      const { data: cont, error: eFin } = await supabase.rpc('fn_rotura_importar_fin')
      if (eFin) r.fallos.push(`Contador: ${eFin.message}`)
      else r.contador = Object.entries((cont ?? {}) as Record<string, number>).map(([a, u]) => `${a}: ${u}`).join(' · ')
      setHecho(r)
    } catch (e) {
      setError(mensaje(e))
      setHecho(r)
    } finally {
      setPaso(null)
    }
  }

  if (cargando) return <Cargando />
  if (!realAdmin) return <Cargando error="Esta pantalla es solo para administradores." />
  const listo = ensayo && !ensayo.sinProveedor.length && !ensayo.sinArticulo.length

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Cargar las devoluciones antiguas</h1>
      <p className="text-muted-foreground text-sm">
        Elige el zip de ficheros que exportó la aplicación antigua (el que lleva dentro «expedientes.json»). Primero se comprueba
        todo sin guardar nada; después pulsas «Cargar». Se puede repetir: lo ya cargado no se duplica.
      </p>
      <input type="file" accept=".zip" disabled={!!paso} onChange={(e) => e.target.files?.[0] && void leer(e.target.files[0])} className="text-sm" />
      {paso && <p className="text-sm font-medium">{paso}</p>}
      {error && <p className="border-destructive/40 bg-destructive/5 text-destructive rounded-md border p-3 text-sm">{error}</p>}
      {ensayo && (
        <section className="bg-card flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <h2 className="text-base font-semibold">Comprobación (no se ha guardado nada)</h2>
          <p>{ensayo.exps.length} devoluciones · {new Set(ensayo.exps.flatMap((e) => e.documentos.filter((d) => d.ficheroEnZip).map((d) => d.storagePath))).size} ficheros distintos.</p>
          <ul className="text-muted-foreground ml-5 list-disc">
            {Object.entries(ensayo.porEstado).sort().map(([k, v]) => <li key={k}>{k}: {v}</li>)}
          </ul>
          {ensayo.sinFichero > 0 && <p>Aviso: {ensayo.sinFichero} anotación(es) de documento no tienen fichero en el zip; la devolución se carga igual, sin ese PDF.</p>}
          {ensayo.sinProveedor.length > 0 && <p className="text-destructive">Proveedores que no casan con el ERP: {ensayo.sinProveedor.join(' · ')}</p>}
          {ensayo.sinArticulo.length > 0 && <p className="text-destructive">Artículos que no están en el ERP: {ensayo.sinArticulo.join(', ')}</p>}
          {listo ? (
            <Button disabled={!!paso} onClick={() => void importar()} className="self-start">Cargar las {ensayo.exps.length} devoluciones</Button>
          ) : (
            <p className="text-destructive font-medium">Hay que resolver lo de arriba antes de cargar.</p>
          )}
        </section>
      )}
      {hecho && (
        <section className="bg-card flex flex-col gap-1 rounded-lg border p-4 text-sm">
          <h2 className="text-base font-semibold">Resultado</h2>
          <p>Nuevas: {hecho.nuevos} · Ya estaban: {hecho.yaEstaban} · Ficheros guardados: {hecho.ficheros}</p>
          {hecho.contador && <p>Último número de expediente: {hecho.contador}</p>}
          {hecho.fallos.length > 0 && (
            <ul className="text-destructive ml-5 list-disc">{hecho.fallos.map((f) => <li key={f}>{f}</li>)}</ul>
          )}
        </section>
      )}
    </div>
  )
}
