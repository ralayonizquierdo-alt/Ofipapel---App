// Gestor 2.0 → «Propuestas de proveedor» → las propuestas (y albaranes y facturas con diferencias) que E-MILIO ha cogido del correo (Rober, 10/12/2026: «la decisión
// se debe hacer en propuestas de proveedor… ahí deben salir las diferencias y ahí mismo se debe poder aceptar o reclamar
// al proveedor el pedido»). Antes se decidía en «Correo de proveedores»; ahora allí solo queda el aviso.
//  · Cada diferencia se decide: reclamar, aceptar lo del proveedor o quitar la línea.
//  · Circuito (Rober, 19/12/2026): 1) «Pasar precios y cantidades al pedido del ERP»; 2) «Aceptar la propuesta al proveedor
//    y mandar a Gemma»: sale el correo de aceptación y, una vez enviado, se pregunta si se manda el pedido a Gemma.
//  · «Reclamar al proveedor»: correo al proveedor (buzón de compras) con las líneas a reclamar; el pedido no cambia.

import { useCallback, useEffect, useRef, useState } from 'react'
import { FileText, Mail, Send, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { cuadrarConDocumento, recalcularTotalesPedido } from '../pedidos/totales'
import { avisarDocumentos } from './documentosAtendidos'
import { useRevisarGemma } from './RevisarParaGemma'
import { AbonosCorreo } from './AbonosCorreo'
import { SubirDocumento } from './SubirDocumento'
import { DetalleComprobacion, excelGwConDecisiones, type Comprobacion, type Decision, type LineaDif } from './Comprobacion'

interface DocProp {
  id: number
  tipo: 'propuesta' | 'albaran' | 'factura'
  recibido_en: string | null
  adjunto_nombre: string
  archivo: string | null
  proveedor_codigo: string | null
  documento_numero: string | null
  documento_fecha: string | null
  total: number | null
  pedido_origen: 'ERP' | 'GW' | null
  pedido_tienda: string | null
  pedido_numero: number | null
  comprobacion: Comprobacion | null
  diferencias: number | null
  decisiones: Record<string, Decision> | null
  ajustes_aplicados_en: string | null
  propuesta_aplicada_en: string | null
  propuesta_aplicada_por: string | null
  reclamada_en: string | null
  reclamada_por: string | null
  cambios_gemma_en: string | null
  proveedor: { nombre: string | null; email: string | null } | null
  /** La propuesta anterior del mismo pedido, a la que esta sustituye (solo en pantalla). */
  anterior?: DocProp
}

const GRUPOS = ['faltan', 'menos', 'mas', 'precio'] as const
/** Una diferencia «es la misma» si coincide todo menos el texto de la descripción. */
const huella = (t: string, l: LineaDif) => {
  const { descripcion: _d, ...resto } = l as LineaDif & Record<string, unknown>
  void _d
  return t + JSON.stringify(Object.keys(resto).sort().map((k) => [k, (resto as Record<string, unknown>)[k]]))
}
/** Qué cambia entre la propuesta nueva y la anterior: diferencias nuevas (o cambiadas) y las que el proveedor ha corregido. */
type Anadido = { referencia?: string | null; descripcion?: string | null; cantidad?: number | null; precio?: number | null }
function cambios(d: DocProp): { nuevas: Set<string>; corregidas: LineaDif[]; iguales: number; anadidas: Anadido[] } | null {
  const a = d.anterior?.comprobacion
  const c = d.comprobacion
  if (!a || !c) return null
  const antes = new Set(GRUPOS.flatMap((t) => (a[t] ?? []).map((l) => huella(t, l))))
  const ahora = new Set(GRUPOS.flatMap((t) => (c[t] ?? []).map((l) => `${t}:${l.n}`)))
  const nuevas = new Set(GRUPOS.flatMap((t) => (c[t] ?? []).filter((l) => !antes.has(huella(t, l))).map((l) => `${t}:${l.n}`)))
  const corregidas = GRUPOS.flatMap((t) => (a[t] ?? []).filter((l) => !ahora.has(`${t}:${l.n}`)))
  // Líneas que el proveedor mete por su cuenta y que no venían en la propuesta anterior: también hay que decidirlas.
  const clave = (l: Anadido) => `${l.referencia ?? l.descripcion ?? ''}|${l.cantidad ?? ''}|${l.precio ?? ''}`
  const deAntes = new Set(((a as { anadidos?: Anadido[] }).anadidos ?? []).map(clave))
  const anadidas = ((c as { anadidos?: Anadido[] }).anadidos ?? []).filter((l) => !deAntes.has(clave(l)))
  return { nuevas, corregidas, iguales: ahora.size - nuevas.size, anadidas }
}

const fechaHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { timeZone: 'Atlantic/Canary', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
const eur = (n: number | null) => (n == null ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €')
const n2 = (v: number | undefined) => (v ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 2 })
const NOMBRE = { propuesta: 'propuesta', albaran: 'albarán', factura: 'factura' } as const
const pr = (v: number | undefined) => (v ?? 0).toLocaleString('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 })

/** Texto de la reclamación: las líneas marcadas «Reclamar» (si no hay ninguna, todas las diferencias). */
function textoReclamacion(d: DocProp): string {
  const c = d.comprobacion
  const dec = d.decisiones ?? {}
  const art = (l: LineaDif) => [l.referencia ? `Ref. ${l.referencia}` : null, l.descripcion].filter(Boolean).join(' · ')
  const todas: [string, LineaDif, string][] = c
    ? [
        ...c.faltan.map((l): [string, LineaDif, string] => ['faltan', l, `no viene en su ${NOMBRE[d.tipo]} (pedimos ${n2(l.pedido)}).`]),
        ...c.menos.map((l): [string, LineaDif, string] => ['menos', l, `pedimos ${n2(l.pedido)} y ${d.tipo === 'propuesta' ? 'nos proponen' : 'nos sirven'} ${n2(l.servido)}.`]),
        ...c.mas.map((l): [string, LineaDif, string] => ['mas', l, `pedimos ${n2(l.pedido)} y ${d.tipo === 'propuesta' ? 'nos proponen' : 'nos sirven'} ${n2(l.servido)}.`]),
        ...c.precio.map((l): [string, LineaDif, string] => ['precio', l, `el precio de nuestro pedido es ${pr(l.precio_pedido)} € y en su ${NOMBRE[d.tipo]} viene a ${pr(l.precio_documento)} €.`]),
      ]
    : []
  const marcadas = todas.filter(([t, l]) => dec[`${t}:${l.n}`] === 'reclamar')
  const lista = (marcadas.length ? marcadas : todas).map(([, l, motivo]) => `- ${art(l)}: ${motivo}`).join('\n')
  return (
    `Buenos días:\n\nHemos revisado su ${NOMBRE[d.tipo]}${d.documento_numero ? ` ${d.documento_numero}` : ''} de nuestro pedido ${d.pedido_numero}. ` +
    `Les rogamos que revisen estas líneas, que no coinciden con lo que pedimos:\n\n${lista || '- (sin líneas)'}\n\n` +
    'Quedamos a la espera de su respuesta para confirmar el pedido.\n\nUn saludo,\nOfipapel · Compras'
  )
}

/** Texto de la aceptación: la propuesta tal como viene, salvo las diferencias que no se han aceptado (quedan como se pidieron). */
function textoAceptacion(d: DocProp): string {
  const c = d.comprobacion
  const dec = d.decisiones ?? {}
  const art = (l: LineaDif) => [l.referencia ? `Ref. ${l.referencia}` : null, l.descripcion].filter(Boolean).join(' · ')
  const fuera = c
    ? GRUPOS.flatMap((t) => (c[t] ?? []).filter((l) => dec[`${t}:${l.n}`] !== 'aceptar').map((l) =>
        dec[`${t}:${l.n}`] === 'excluir' ? `- ${art(l)}: no la queremos, quítenla del pedido.`
        : t === 'precio' ? `- ${art(l)}: mantenemos el precio de nuestro pedido (${pr(l.precio_pedido)} €).`
        : `- ${art(l)}: mantenemos la cantidad de nuestro pedido (${n2(l.pedido)}).`))
    : []
  return (
    `Buenos días:\n\nHemos revisado su ${NOMBRE[d.tipo]}${d.documento_numero ? ` ${d.documento_numero}` : ''} de nuestro pedido ${d.pedido_numero} y la aceptamos` +
    (fuera.length ? `, salvo estas líneas:\n\n${fuera.join('\n')}\n\nEl resto, conforme.` : ' tal como nos la han enviado.') +
    ' Pueden servir el pedido.\n\nUn saludo,\nOfipapel · Compras'
  )
}

export function PropuestasCorreo() {
  const [docs, setDocs] = useState<DocProp[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<string | null>(null)
  const [aceptando, setAceptando] = useState<number | null>(null)
  const [reclamando, setReclamando] = useState<DocProp | null>(null)
  const [aceptandoProv, setAceptandoProv] = useState<DocProp | null>(null)
  // Reclamada: el pedido espera la respuesta del proveedor y «Aceptar» se esconde hasta que lo pidas (Rober, 18/12/2026).
  const [seguir, setSeguir] = useState<Set<number>>(new Set())
  // Pedido cuya propuesta se acaba de aceptar al proveedor: al mandarlo a Gemma sale el mensaje final del circuito.
  const recienAceptado = useRef<number | null>(null)
  const revision = useRevisarGemma((t) => {
    const n = recienAceptado.current
    recienAceptado.current = null
    setHecho(n != null && t.startsWith('Queda en la cola de Gemma') ? `Pedido ${n} aceptado según la propuesta del proveedor y enviado a Gemma.` : t)
  })

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('correo_proveedor_documento')
      .select(
        'id, tipo, recibido_en, adjunto_nombre, archivo, proveedor_codigo, documento_numero, documento_fecha, total, pedido_origen, pedido_tienda, pedido_numero, comprobacion, diferencias, decisiones, ajustes_aplicados_en, propuesta_aplicada_en, propuesta_aplicada_por, reclamada_en, reclamada_por, cambios_gemma_en, proveedor:proveedor_codigo(nombre, email)',
      )
      // Propuestas siempre; albaranes y facturas solo si traen diferencias con el pedido (Rober, 10/12/2026).
      .in('tipo', ['propuesta', 'albaran', 'factura'])
      .or('tipo.eq.propuesta,diferencias.gt.0')
      .in('estado', ['nuevo', 'error'])
      .not('pedido_numero', 'is', null)
      .order('recibido_en', { ascending: false })
      .limit(100)
    if (e) return setError(e.message)
    const todos = ((data ?? []) as unknown[]).map((x) => {
      const r = x as DocProp & { proveedor: DocProp['proveedor'] | DocProp['proveedor'][] }
      return { ...r, proveedor: Array.isArray(r.proveedor) ? (r.proveedor[0] ?? null) : r.proveedor } as DocProp
    })
    // Si el proveedor manda la propuesta corregida, solo se decide la última: la anterior no sale (Rober, 17/12/2026).
    const pedido = (x: DocProp) => `${x.pedido_origen}|${x.pedido_tienda}|${x.pedido_numero}`
    setDocs(
      todos
        .filter((x) => x.tipo !== 'propuesta' || !todos.some((y) => y.tipo === 'propuesta' && y.id > x.id && pedido(y) === pedido(x)))
        .map((x) => (x.tipo !== 'propuesta' ? x : { ...x, anterior: todos.filter((y) => y.tipo === 'propuesta' && y.id < x.id && pedido(y) === pedido(x)).sort((p, q) => q.id - p.id)[0] })),
    )
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  const cambiar = (id: number, p: Partial<DocProp>) => setDocs((ds) => (ds ?? []).map((x) => (x.id === id ? { ...x, ...p } : x)))

  async function decidir(d: DocProp, clave: string, valor: Decision | '') {
    const { data, error: e } = await supabase.rpc('fn_correo_decidir', { p_id: d.id, p_clave: clave, p_valor: valor })
    if (e) return setError(e.message)
    cambiar(d.id, { decisiones: (data ?? {}) as Record<string, Decision> })
  }

  // Varias de una vez («Aceptar todos los precios»): una detrás de otra, para que la última respuesta traiga todas.
  async function decidirVarias(d: DocProp, claves: string[], valor: Decision) {
    let ultimas: Record<string, Decision> | null = null
    for (const clave of claves) {
      const { data, error: e } = await supabase.rpc('fn_correo_decidir', { p_id: d.id, p_clave: clave, p_valor: valor })
      if (e) {
        setError(e.message)
        break
      }
      ultimas = (data ?? {}) as Record<string, Decision>
    }
    if (ultimas) cambiar(d.id, { decisiones: ultimas })
  }

  /** Paso 1: precios y cantidades de la propuesta al pedido del ERP (lo aceptado en cada diferencia). Devuelve si se ha hecho. */
  async function pasar(d: DocProp): Promise<boolean> {
    if (d.pedido_origen !== 'ERP' || d.pedido_numero == null) return false
    if (d.propuesta_aplicada_en) return true
    if (!window.confirm(`¿Pasar al pedido ${d.pedido_numero} los precios y las cantidades de la propuesta? Cambian las líneas que has aceptado; las que dejes sin decidir se quedan como las pediste.`)) return false
    setError(null)
    setHecho(null)
    setAceptando(d.id)
    try {
      const { data, error: e } = await supabase.rpc('fn_compras_propuesta_aceptar', { p_documento: d.id })
      if (e) { setError(e.message); return false }
      const r = data as { tienda: string; numero: number; cambiadas: number; quitadas: number; reclamadas: number }
      cambiar(d.id, { propuesta_aplicada_en: new Date().toISOString() })
      try {
        await recalcularTotalesPedido(r.tienda, r.numero)
      } catch (e2) {
        setError(`Precios y cantidades pasados, pero no se han podido recalcular los totales del pedido (ábrelo y guárdalo): ${e2 instanceof Error ? e2.message : ''}`)
        return true
      }
      // Regla fija (Rober, 22/12/2026): la base del pedido tiene que coincidir al céntimo con el documento del proveedor.
      let cuadre: string | null = null
      const totalDoc = Number(d.comprobacion?.total_documento)
      if (Number.isFinite(totalDoc) && totalDoc > 0) {
        try { cuadre = await cuadrarConDocumento(r.tienda, r.numero, totalDoc) } catch { cuadre = null }
      }
      setHecho(`Pedido ${r.numero}: ${r.cambiadas} línea(s) cambiada(s) y ${r.quitadas} quitada(s) con los datos de la propuesta.${cuadre ? ` ${cuadre}` : ''} Ahora acéptasela al proveedor.`)
      return true
    } finally {
      setAceptando(null)
    }
  }

  /** Paso 2: correo de aceptación al proveedor (si falta el paso 1, se hace antes) y después se pregunta por Gemma. */
  async function aceptar(d: DocProp) {
    if (!(await pasar(d))) return
    setAceptandoProv(d)
  }

  async function verPdf(d: DocProp) {
    if (!d.archivo) return
    const { data, error: e } = await supabase.storage.from('correo_proveedores').createSignedUrl(d.archivo, 600)
    if (e || !data) return setError(e?.message ?? 'No se ha podido abrir el PDF.')
    window.open(data.signedUrl, '_blank', 'noopener')
  }

  async function quitar(d: DocProp) {
    const { error: e } = await supabase.rpc('fn_correo_proveedor_marcar', { p_id: d.id, p_estado: 'revisado' })
    if (e) return setError(e.message)
    setDocs((ds) => (ds ?? []).filter((x) => x.id !== d.id))
    avisarDocumentos()
    void cargar()
  }

  if (docs === null && !error) return null
  return (
    <div className="flex flex-col gap-2">
      {revision.modal}
      <div className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h3 className="text-[16px] font-bold">Llegadas por correo (E-milio) · {docs?.length ?? 0} por decidir</h3>
        <p className="text-[13px] text-[#5b6680]">
          Las propuestas del proveedor, y los albaranes y facturas que no cuadran, ya vienen comparados con el pedido. Decide cada diferencia y después: <b>1 · Pasar precios y cantidades al pedido del ERP</b> y <b>2 · Aceptar la propuesta al proveedor y mandar a Gemma</b> (sale el correo de
          aceptación y, una vez enviado, te pregunta si lo mandas a Gemma); o <b>Reclamar al proveedor</b> (le sale un correo con las líneas a revisar; el pedido no cambia y queda esperando su respuesta, sin ir a Gemma). El correo propone a quien mandó el documento y a los que iban en copia; si no vino por correo, la dirección a la que reclamaste la última vez.
        </p>
        <SubirDocumento onSubido={() => void cargar()} />
        {error && <p className="mt-1 text-[14px] font-bold text-[#c42b1c]">{error}</p>}
        {hecho && <p role="status" className="mt-1 rounded-xl border border-[#b7dfc0] bg-[#effaf1] px-3 py-2 text-[14px] font-semibold text-[#185a18]">{hecho}</p>}
        {docs && !docs.length && <p className="mt-1 text-[14px] text-[#5b6680]">No hay nada del correo por decidir.</p>}
      </div>
      <AbonosCorreo />
      {(docs ?? []).map((d) => (
        <article key={d.id} className="flex flex-col gap-1 rounded-2xl border border-[#e1e7f3] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <b className="text-[15px]">{d.proveedor?.nombre ?? d.proveedor_codigo}</b>
            <span className="text-[13px]">
              Pedido {d.pedido_tienda}-{d.pedido_numero} {d.pedido_origen === 'GW' ? '(GeminisWin)' : ''} · {NOMBRE[d.tipo].replace(/^./, (x) => x.toUpperCase())} {d.documento_numero ?? '—'} · {eur(d.total)}
            </span>
            <span className="text-[12px] text-[#7a849c]">recibida {fechaHora(d.recibido_en)}</span>
            <span className="flex-1" />
            <button type="button" disabled={!d.archivo} onClick={() => void verPdf(d)} className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd] disabled:opacity-40">
              <FileText size={14} /> PDF
            </button>
            {(d.diferencias ?? 0) > 0 && !d.propuesta_aplicada_en && (
              <button
                type="button"
                onClick={() => setReclamando(d)}
                className="flex h-8 items-center gap-1 rounded-full border border-[#b3261e] px-3 text-[13px] font-semibold text-[#b3261e] hover:bg-[#fdecea]"
              >
                <Mail size={14} /> Reclamar al proveedor
              </button>
            )}
            {(d.pedido_origen !== 'ERP' || d.tipo !== 'propuesta') && (
              <button type="button" onClick={() => void quitar(d)} className="flex h-8 items-center gap-1 rounded-full border border-[#d5dcec] px-3 text-[13px] font-semibold hover:bg-[#f1f5fd]" title="Ya está decidido: quitarla de esta lista">
                <X size={14} /> Quitar de la lista
              </button>
            )}
          </div>
          {d.reclamada_en && (
            <div className="rounded-lg border border-[#f0d9a8] bg-[#fff8e6] px-3 py-1.5 text-[13px] font-semibold text-[#8a4b00]">
              Esperando la respuesta del proveedor: reclamada el {fechaHora(d.reclamada_en)}{d.reclamada_por ? ` por ${d.reclamada_por}` : ''}. El pedido no se manda a Gemma todavía. Si manda una
              propuesta nueva, sustituirá a esta sola.{' '}
              {d.pedido_origen === 'ERP' && !seguir.has(d.id) && (
                <button type="button" onClick={() => setSeguir((v) => new Set(v).add(d.id))} className="font-normal underline">
                  Ya ha contestado: aceptar el pedido
                </button>
              )}
            </div>
          )}
          {(() => {
            const k = cambios(d)
            if (!k || !d.anterior) return null
            return (
              <div className="rounded-lg border border-[#c9d3e8] bg-[#f3f6fd] px-3 py-1.5 text-[13px] text-[#1b2540]">
                <b>Propuesta corregida:</b> sustituye a la recibida el {fechaHora(d.anterior.recibido_en)}
                {d.anterior.reclamada_en ? ` (reclamada el ${fechaHora(d.anterior.reclamada_en)})` : ''}. Diferencias nuevas: <b>{k.nuevas.size}</b> · corregidas por el proveedor:{' '}
                <b>{k.corregidas.length}</b> · siguen igual, con tu decisión ya puesta: <b>{k.iguales}</b>.
                {k.corregidas.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-[12px]">Ver lo que ha corregido</summary>
                    <ul className="mt-0.5 list-disc pl-5">
                      {k.corregidas.map((l) => (
                        <li key={l.n}>{l.descripcion}{l.referencia ? ` (ref. ${l.referencia})` : ''}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {k.anadidas.length > 0 && (
                  <div className="mt-0.5 font-semibold text-[#8a1f11]">
                    Ojo: el proveedor ha añadido {k.anadidas.length === 1 ? 'una línea que no pediste' : `${k.anadidas.length} líneas que no pediste`}:
                    <ul className="list-disc pl-5 font-normal">
                      {k.anadidas.map((l, i) => (
                        <li key={i}>
                          {l.descripcion}{l.referencia ? ` (ref. ${l.referencia})` : ''}
                          {l.cantidad != null ? `, ${l.cantidad} uds.` : ''}{l.precio != null ? ` a ${String(l.precio).replace('.', ',')} €` : ''}
                        </li>
                      ))}
                    </ul>
                    Decide abajo si la aceptas o la reclamas.
                  </div>
                )}
                {k.nuevas.size === 0 && k.anadidas.length === 0 && ' No hay nada nuevo que decidir.'}
              </div>
            )
          })()}
          {d.comprobacion && (
            <DetalleComprobacion
              nuevas={d.anterior ? cambios(d)?.nuevas : undefined}
              c={d.comprobacion}
              diferencias={d.diferencias ?? 0}
              tipo={d.tipo}
              decisiones={d.decisiones ?? {}}
              onDecidir={(clave, valor) => void decidir(d, clave, valor)}
              onDecidirVarias={(claves, valor) => void decidirVarias(d, claves, valor)}
              onExportar={d.pedido_origen === 'GW' ? () => void excelGwConDecisiones(d).then((f) => f && setError(f)) : undefined}
              onAceptar={d.pedido_origen === 'ERP' && (!d.reclamada_en || seguir.has(d.id)) ? () => void aceptar(d) : undefined}
              aceptando={aceptando === d.id}
              onPasar={d.pedido_origen === 'ERP' && (!d.reclamada_en || seguir.has(d.id)) ? () => void pasar(d) : undefined}
              pasada={d.propuesta_aplicada_en ? fechaHora(d.propuesta_aplicada_en) : null}
            />
          )}
          {d.tipo !== 'propuesta' && d.comprobacion && d.comprobacion.faltan.length + d.comprobacion.menos.length > 0 && (
            <PendientesGemma
              d={d}
              onHecho={(t) => { cambiar(d.id, { cambios_gemma_en: new Date().toISOString() }); setHecho(t) }}
              onError={setError}
            />
          )}
        </article>
      ))}
      {aceptandoProv && (
        <Reclamar
          d={aceptandoProv}
          modo="aceptar"
          onClose={() => setAceptandoProv(null)}
          onHecho={(texto) => {
            const d = aceptandoProv
            setAceptandoProv(null)
            setDocs((ds) => (ds ?? []).filter((x) => x.id !== d.id))
            avisarDocumentos()
            void cargar()
            setHecho(texto)
            if (d.pedido_tienda && d.pedido_numero != null && window.confirm(`${texto}\n\n¿Mandar ahora el pedido ${d.pedido_numero} a Gemma?`)) {
              recienAceptado.current = d.pedido_numero
              revision.abrir(d.pedido_tienda, d.pedido_numero)
            }
          }}
        />
      )}
      {reclamando && (
        <Reclamar
          d={reclamando}
          onClose={() => setReclamando(null)}
          onHecho={(texto) => {
            cambiar(reclamando.id, { reclamada_en: new Date().toISOString() })
            setReclamando(null)
            avisarDocumentos()
            setHecho(texto)
          }}
        />
      )}
    </div>
  )
}

function Reclamar({ d, onClose, onHecho, modo = 'reclamar' }: { d: DocProp; onClose: () => void; onHecho: (texto: string) => void; modo?: 'reclamar' | 'aceptar' }) {
  const acepta = modo === 'aceptar'
  const [para, setPara] = useState(d.proveedor?.email ?? '')
  const [asunto, setAsunto] = useState(`Pedido ${d.pedido_numero} · Ofipapel: ${acepta ? 'aceptación' : 'revisión'} de su ${NOMBRE[d.tipo]}${d.documento_numero ? ` ${d.documento_numero}` : ''}`)
  const [texto, setTexto] = useState(() => (acepta ? textoAceptacion(d) : textoReclamacion(d)))
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Memoria de correos (Rober, 18/12/2026): se propone a quien mandó el documento y a los que iban en copia (o, si no vino
  // por correo, a quién se reclamó la última vez), antes que la dirección de la ficha.
  const [destinos, setDestinos] = useState<{ correo: string; origen: string }[]>([])
  const tocado = useRef(false)
  useEffect(() => {
    // Primero se miran en el buzón los demás destinatarios del correo que trajo el documento (Para y CC).
    void supabase.functions
      .invoke('correo-destinatarios', { body: { documento: d.id } })
      .catch(() => null)
      .then(() => supabase.rpc('fn_correo_propuesta_destinos', { p_documento: d.id }))
      .then(({ data }) => {
        const ds = (data ?? []) as { correo: string; origen: string; defecto?: boolean }[]
        setDestinos(ds)
        const porDefecto = ds.filter((x) => x.defecto).map((x) => x.correo)
        if (porDefecto.length && !tocado.current) setPara(porDefecto.join('; '))
      })
  }, [d.id])
  const puestos = para.split(/\s*[;,]\s*/).map((x) => x.trim().toLowerCase()).filter(Boolean)
  const alternar = (c: string) => {
    tocado.current = true
    setPara(puestos.includes(c) ? puestos.filter((x) => x !== c).join('; ') : [...puestos, c].join('; '))
  }

  async function enviar(sinCorreo = false) {
    setEnviando(true)
    setError(null)
    const { error: e } = acepta
      ? await supabase.rpc('fn_correo_propuesta_aceptar_proveedor', { p_documento: d.id, p_para: para, p_asunto: asunto, p_texto: texto, p_sin_correo: sinCorreo })
      : await supabase.rpc('fn_correo_propuesta_reclamar', { p_documento: d.id, p_para: para, p_asunto: asunto, p_texto: texto })
    setEnviando(false)
    if (e) return setError(e.message)
    onHecho(acepta ? (sinCorreo ? `Pedido ${d.pedido_numero}: propuesta aceptada (sin correo).` : `Aceptación del pedido ${d.pedido_numero} enviada a ${para}.`) : `Reclamación del pedido ${d.pedido_numero} enviada a ${para}.`)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 pt-16" role="dialog" aria-modal="true" aria-label={acepta ? 'Aceptar la propuesta al proveedor' : 'Reclamar al proveedor'} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="flex w-[680px] max-w-full flex-col gap-2 rounded-2xl bg-white p-4 shadow-xl">
        <h3 className="text-[17px] font-bold">{acepta ? 'Aceptar la propuesta al proveedor' : 'Reclamar al proveedor'} · pedido {d.pedido_numero}</h3>
        <p className="text-[13px] text-[#5b6680]">{acepta ? 'Le decimos al proveedor que aceptamos su propuesta (y qué líneas se quedan como las pedimos, si hay alguna). Puedes cambiar el texto antes de enviarlo. Después te pregunta si mandas el pedido a Gemma.' : 'Salen las líneas marcadas «Reclamar» (si no has marcado ninguna, todas las diferencias). Puedes cambiar el texto antes de enviarlo.'}</p>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-[#5b6680]">
          Para
          <input value={para} onChange={(e) => (tocado.current = true, setPara(e.target.value))} type="text" inputMode="email" className="h-10 rounded-lg border border-[#c9d3e8] px-2 text-[14px] font-normal text-[#1b2540]" />
        </label>
        {destinos.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="Direcciones conocidas de este proveedor">
            {destinos.map((x) => (
              <button key={x.correo} type="button" onClick={() => alternar(x.correo)} aria-pressed={puestos.includes(x.correo)}
                className={`min-h-9 rounded-full border px-3 py-1 text-left text-[13px] ${puestos.includes(x.correo) ? 'border-[#1d3a8a] bg-[#e6ecfb] font-semibold text-[#1d3a8a]' : 'border-[#d5dcec] text-[#1b2540] hover:bg-[#f1f5fd]'}`}>
                {x.correo} <span className="text-[11px] text-[#5b6680]">· {x.origen}</span>
              </button>
            ))}
          </div>
        )}
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-[#5b6680]">
          Asunto
          <input value={asunto} onChange={(e) => setAsunto(e.target.value)} className="h-10 rounded-lg border border-[#c9d3e8] px-2 text-[14px] font-normal text-[#1b2540]" />
        </label>
        <label className="flex flex-col gap-1 text-[13px] font-semibold text-[#5b6680]">
          Texto
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={12} className="rounded-lg border border-[#c9d3e8] p-2 text-[14px] font-normal text-[#1b2540]" />
        </label>
        {error && <p className="text-[14px] font-bold text-[#c42b1c]">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-10 rounded-full border border-[#d5dcec] px-4 text-[14px] font-semibold hover:bg-[#f1f5fd]">
            Cancelar
          </button>
          {acepta && (
            <button type="button" disabled={enviando} onClick={() => void enviar(true)} className="h-10 rounded-full border border-[#1A5C1A] px-4 text-[14px] font-semibold text-[#1A5C1A] hover:bg-[#effaf1] disabled:opacity-50"
              title="Apunta la propuesta como aceptada sin mandar ningún correo">
              Ya se lo he dicho: no enviar correo
            </button>
          )}
          <button
            type="button"
            disabled={enviando}
            onClick={() => void enviar()}
            className={`flex h-10 items-center gap-1 rounded-full px-4 text-[14px] font-semibold text-white disabled:opacity-50 ${acepta ? 'bg-[#1A5C1A] hover:bg-[#144a14]' : 'bg-[#b3261e] hover:bg-[#8f1e18]'}`}
          >
            <Send size={15} /> {enviando ? 'Enviando…' : acepta ? 'Enviar aceptación' : 'Enviar reclamación'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Pedido ya confirmado al que le falta género (Rober, 28/12/2026): se le manda a Gemma el encargo de confirmar la compra
 *  de GeminisWin menos las líneas marcadas, que se quedan pendientes en un pedido nuevo. Lo que no se quiera dejar
 *  pendiente se desmarca: eso lo quita Rober a mano. */
function PendientesGemma({ d, onHecho, onError }: { d: DocProp; onHecho: (t: string) => void; onError: (t: string) => void }) {
  const c = d.comprobacion!
  const filas = [...c.faltan.map((l) => ({ t: 'faltan', l })), ...c.menos.map((l) => ({ t: 'menos', l }))]
  const [abierto, setAbierto] = useState(false)
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [enviando, setEnviando] = useState(false)
  const marcadas = filas.filter((f) => !fuera.has(`${f.t}:${f.l.n}`))
  async function enviar() {
    setEnviando(true)
    try {
      const { data, error: e } = await supabase.rpc('fn_compras_cambios_a_gemma', {
        p_documento: d.id,
        p_pendientes: marcadas.map((f) => ({ t: f.t, n: f.l.n })),
      })
      if (e) return onError(e.message)
      const r = data as { orden: number; compra: string; lineas: number }
      setAbierto(false)
      onHecho(`Encargo en la cola de Gemma: confirmar la compra ${r.compra} de GeminisWin y dejar ${r.lineas} línea(s) pendiente(s) en un pedido nuevo.`)
    } finally {
      setEnviando(false)
    }
  }
  return (
    <div className="mt-2 rounded-md border border-[#c9d3ea] bg-[#f4f7fd] p-2 text-[13px]">
      {d.cambios_gemma_en && <p className="font-semibold text-[#185a18]">✓ Encargo mandado a Gemma el {fechaHora(d.cambios_gemma_en)}.</p>}
      {!abierto ? (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="flex h-9 items-center gap-1 rounded-full border-2 border-[#1d3a8a] px-3 font-semibold text-[#1d3a8a] hover:bg-[#e6ecfb]"
          title="Gemma confirma la compra en GeminisWin y deja en un pedido nuevo lo que no ha llegado"
        >
          <Send size={14} /> Mandar a Gemma: dejar pendiente lo que no ha llegado
        </button>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="font-semibold text-[#1d3a8a]">Gemma confirmará la compra en GeminisWin menos lo marcado, que pasa a un pedido nuevo.</p>
          <p className="text-[12px] text-[#5b6478]">Desmarca lo que no quieras dejar pendiente: eso lo quitas tú a mano.</p>
          {filas.map((f) => {
            const k = `${f.t}:${f.l.n}`
            return (
              <label key={k} className="flex min-h-[32px] cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={!fuera.has(k)}
                  onChange={() => setFuera((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })}
                />
                <span>
                  <b>{f.l.pedido - (f.l.servido ?? 0)}</b> de {f.l.articulo ?? '—'} · {f.l.descripcion} <span className="text-[#7a849c]">(ref. {f.l.referencia ?? '—'})</span>
                </span>
              </label>
            )
          })}
          <div className="mt-1 flex gap-2">
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={enviando || marcadas.length === 0}
              className="h-9 rounded-full bg-[#1A5C1A] px-3 font-semibold text-white hover:bg-[#144a14] disabled:opacity-50"
            >
              {enviando ? 'Mandando…' : 'Mandar a Gemma'}
            </button>
            <button type="button" onClick={() => setAbierto(false)} className="h-9 rounded-full border border-[#9aa3b8] px-3 font-semibold text-[#3d4660]">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
