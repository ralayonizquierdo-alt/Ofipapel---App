// Gestor de Pedidos 2.0 → Expositores, 4/12/2026 (migración 20261204b_expositores.sql).
//
// Rober: «que el ERP almacene el contenido de esos expositores… para que cuando se haga la compra de ese expositor… no se
// compre como expositor sino que automáticamente se desglose artículo por artículo precio por precio».
//  · Los desgloses llegan solos por correo (E-milio, Apli) o se suben aquí, varios Excel a la vez.
//  · Al descargar el Excel para GeminisWin, cada expositor guardado se cambia por su contenido (fn_compras_desglosar_lineas).
//  · Los componentes sin artículo nuestro salen marcados: hay que darlos de alta antes de importar en GeminisWin.
//  · Descripción de los nuevos al estilo de GeminisWin (20261204c): la IA la propone sola al entrar (mirando los artículos
//    parecidos que ya tenemos) y se corrige escribiendo, con autocompletar de las descripciones parecidas ya dadas de alta.

import { useEffect, useRef, useState } from 'react'
import { Sparkles, Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { leerExcelConLibreria } from '../../../lib/excelGeminiswin'
import { leerDesglose, type DesgloseExpositor } from '../../../lib/desgloseExpositor'

interface Prov { codigo: string; nombre: string; nif: string | null }
interface Linea {
  linea: number; referencia: string; descripcion: string | null; unidades: number; tarifa: number | null; articulo_codigo: string | null
  descripcion_propuesta: string | null; familia_propuesta: string | null; marca_propuesta: string | null; propuesta_por: string | null
}
interface Ejemplo { articulo_codigo: string; descripcion: string; referencia: string; familia_codigo: string | null; marca_codigo: string | null }
interface Expo {
  id: number; proveedor_codigo: string; referencia: string; descripcion: string | null; articulo_codigo: string | null
  unidades: number | null; tarifa_total: number | null; origen: string; actualizado_en: string
  compra_expositor_linea: Linea[]
}

const eur = (n: number | null) => (n == null ? '' : Number(n).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 }) + ' €')
const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const nif = (v: string | null) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const esImagen = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)
export const esPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)

/** Foto → JPEG de 2000 px como mucho (la IA no necesita más y así cabe en la petición). Devuelve el base64 sin cabecera. */
export async function fotoReducida(f: File): Promise<string> {
  const img = await createImageBitmap(f)
  const k = Math.min(1, 2000 / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k)
  c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.88).split(',')[1]
}
export const aBase64 = (f: File) =>
  new Promise<string>((ok, mal) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1])
    r.onerror = () => mal(new Error('No se pudo leer el fichero.'))
    r.readAsDataURL(f)
  })

/** Desglose desde una foto o un PDF: lo lee la IA en el servidor (función expositor-imagen-ia). */
async function leerConIa(f: File): Promise<DesgloseExpositor> {
  const pdf = esPdf(f)
  const { data, error } = await supabase.functions.invoke('expositor-imagen-ia', {
    body: { archivo: f.name, tipo: pdf ? 'application/pdf' : 'image/jpeg', base64: pdf ? await aBase64(f) : await fotoReducida(f) },
  })
  if (error) throw new Error(error.message)
  if (!data?.ok) throw new Error(data?.error ?? 'La IA no ha contestado.')
  const d = data.desglose as DesgloseExpositor
  if (!d.cab?.referencia) throw new Error('no se lee la referencia del expositor.')
  return d
}

/** Guarda el fichero original del desglose (Excel, foto o PDF) junto a los del correo, para tenerlo a mano después.
 *  Si falla no se para nada: el desglose ya está guardado en el ERP. */
async function guardarOriginal(f: File, proveedor: string) {
  try {
    const limpio = f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(-80)
    const ruta = `desgloses/${proveedor}/${Date.now()}-${limpio}`
    const { error } = await supabase.storage.from('correo_proveedores').upload(ruta, f, { contentType: f.type || undefined, upsert: false })
    if (error) return
    await supabase.rpc('fn_correo_desglose_subir', { p_archivo: ruta, p_nombre: f.name, p_proveedor: proveedor, p_tamano: f.size })
  } catch {
    /* sin copia del original: no es grave */
  }
}

/** Descripción de un componente nuevo: se escribe con autocompletar (descripciones parecidas ya dadas de alta) y se guarda al salir. */
function DescripcionNueva({ expo, l, onGuardada }: { expo: Expo; l: Linea; onGuardada: () => void }) {
  const [texto, setTexto] = useState(l.descripcion_propuesta ?? '')
  const [ejemplos, setEjemplos] = useState<Ejemplo[]>([])
  const reloj = useRef<number | undefined>(undefined)
  useEffect(() => setTexto(l.descripcion_propuesta ?? ''), [l.descripcion_propuesta])
  const buscar = (t: string) => {
    window.clearTimeout(reloj.current)
    reloj.current = window.setTimeout(() => {
      void supabase.rpc('fn_expositor_ejemplos', { p_proveedor: expo.proveedor_codigo, p_texto: t || l.descripcion || l.referencia, p_ref: l.referencia, p_limite: 12 })
        .then(({ data }) => setEjemplos((data ?? []) as Ejemplo[]))
    }, 250)
  }
  async function guardar() {
    const t = texto.trim().toUpperCase().slice(0, 60)
    if (t === (l.descripcion_propuesta ?? '')) return
    // Familia y marca: las de la propuesta; si no hay, las del ejemplo elegido o el más parecido.
    const ej = ejemplos.find((x) => x.descripcion.toUpperCase() === t) ?? ejemplos[0]
    await supabase.rpc('fn_expositor_propuesta_guardar', {
      p_expositor: expo.id, p_linea: l.linea, p_descripcion: t,
      p_familia: l.familia_propuesta ?? ej?.familia_codigo ?? null, p_marca: l.marca_propuesta ?? ej?.marca_codigo ?? null, p_por: 'manual',
    })
    onGuardada()
  }
  const id = `sug-${expo.id}-${l.linea}`
  return (
    <div className="flex flex-col gap-0.5">
      <input
        value={texto} maxLength={60} list={id} aria-label={`Descripción para GeminisWin de ${l.referencia}`}
        placeholder="Descripción para GeminisWin"
        onFocus={() => buscar(texto)} onChange={(e) => { setTexto(e.target.value.toUpperCase()); buscar(e.target.value) }} onBlur={() => void guardar()}
        className="h-8 w-full min-w-[260px] rounded-md border border-[#e3b56b] bg-[#fffaf0] px-2 font-mono text-[12px] uppercase"
      />
      <datalist id={id}>{ejemplos.map((x) => <option key={x.articulo_codigo} value={x.descripcion}>{x.referencia}</option>)}</datalist>
      <span className="text-[11px] text-[#7a849c]">
        {texto.length}/60{l.propuesta_por === 'ia' ? ' · propuesta por la IA' : l.propuesta_por === 'manual' ? ' · corregida a mano' : ''}
        {l.familia_propuesta ? ` · familia ${l.familia_propuesta}` : ''}
      </span>
    </div>
  )
}

export function Expositores() {
  const [provs, setProvs] = useState<Prov[]>([])
  const [expos, setExpos] = useState<Expo[]>([])
  // Foto de cada artículo de dentro (la busca el Fotógrafo): proveedor|referencia → estado.
  const [fotos, setFotos] = useState<Record<string, string>>({})
  const [prov, setProv] = useState('')
  const [abierto, setAbierto] = useState<number | null>(null)
  const [mensajes, setMensajes] = useState<string[]>([])
  const [subiendo, setSubiendo] = useState(false)
  const [proponiendo, setProponiendo] = useState<number | null>(null)
  const intentados = useRef(new Set<number>())

  const cargar = () =>
    supabase
      .from('compra_expositor')
      .select('id, proveedor_codigo, referencia, descripcion, articulo_codigo, unidades, tarifa_total, origen, actualizado_en, compra_expositor_linea(linea, referencia, descripcion, unidades, tarifa, articulo_codigo, descripcion_propuesta, familia_propuesta, marca_propuesta, propuesta_por)')
      .order('actualizado_en', { ascending: false })
      .limit(500)
      .then(({ data }) => {
        setExpos((data ?? []) as Expo[])
        void supabase.from('foto_articulo_nuevo').select('proveedor_codigo, referencia, estado').eq('tipo', 'nuevo').limit(5000)
          .then(({ data: fs }) => setFotos(Object.fromEntries(((fs ?? []) as { proveedor_codigo: string | null; referencia: string | null; estado: string }[]).map((x) => [`${x.proveedor_codigo}|${x.referencia}`, x.estado]))))
      })

  useEffect(() => {
    supabase.from('proveedor').select('codigo, nombre, nif').order('nombre').limit(2000).then(({ data }) => setProvs((data ?? []) as Prov[]))
    void cargar()
  }, [])

  const nombre = (c: string) => provs.find((p) => p.codigo === c)?.nombre ?? c

  async function proponer(id: number) {
    setProponiendo(id)
    const { data, error } = await supabase.functions.invoke('expositor-imagen-ia', { body: { modo: 'descripciones', expositor: id } })
    setProponiendo(null)
    if (error || !data?.ok) setMensajes([`No se pudieron proponer las descripciones: ${error?.message ?? data?.error ?? 'sin respuesta'}`])
    void cargar()
  }

  // Al entrar (y al subir uno nuevo): la IA propone sola la descripción de los nuevos que aún no tienen ninguna. Una vez por sesión.
  useEffect(() => {
    const pendiente = expos.find((e) => !intentados.current.has(e.id) && e.compra_expositor_linea.some((l) => !l.articulo_codigo && !l.propuesta_por))
    if (!pendiente || proponiendo != null) return
    intentados.current.add(pendiente.id)
    void proponer(pendiente.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expos, proponiendo])

  async function subir(files: FileList | null) {
    if (!files?.length) return
    setSubiendo(true)
    const out: string[] = []
    for (const f of Array.from(files)) {
      try {
        const ia = esImagen(f) || esPdf(f)
        const d = ia ? await leerConIa(f) : leerDesglose(await leerExcelConLibreria(f))
        if (!d) { out.push(`${f.name}: no parece un desglose de expositor.`); continue }
        // Leído de una foto: se comprueba que las unidades de los artículos sumen las del expositor (si no, algo se leyó mal).
        const suma = d.lineas.reduce((s, l) => s + l.unidades, 0)
        const cuadra = !ia || d.cab.unidades == null || d.cab.unidades === suma
        if (ia && d.cab.unidades == null) d.cab.unidades = suma
        // Proveedor: por el CIF del pie (si hay varias fichas con el mismo, cualquiera vale: el desglose se busca en todas).
        const porCif = d.cif ? provs.find((p) => nif(p.nif) === d.cif) : undefined
        const codigo = porCif?.codigo ?? prov
        if (!codigo) { out.push(`${f.name}: no sé de qué proveedor es; elígelo arriba y vuelve a subirlo.`); continue }
        const { data, error } = await supabase.rpc('fn_expositor_guardar', { p_proveedor: codigo, p_cab: d.cab, p_lineas: d.lineas, p_origen: ia ? 'foto' : 'manual', p_archivo: f.name })
        if (error) { out.push(`${f.name}: ${error.message}`); continue }
        await guardarOriginal(f, codigo)
        const r = data as { referencia: string; articulos: number; emparejados: number }
        const faltan = r.articulos - r.emparejados
        out.push(`${r.referencia} (${nombre(codigo)}): ${r.articulos} artículos${faltan ? `, ${faltan} sin dar de alta` : ', todos dados de alta'}${ia ? ' (leído de la foto: revísalo abajo)' : ''}.${cuadra ? '' : ` OJO: los artículos suman ${suma} unidades y el expositor dice ${d.cab.unidades}; revisa la foto.`}`)
      } catch (e) {
        out.push(`${f.name}: ${e instanceof Error ? e.message : 'no se pudo leer'}`)
      }
    }
    setMensajes(out)
    setSubiendo(false)
    void cargar()
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h2 className="text-[17px] font-bold">Subir desgloses de expositores</h2>
        <p className="mb-3 text-[14px] text-[#5b6680]">
          Los de Apli llegan solos con la factura por correo. Aquí se pueden subir a mano, varios a la vez: Excel, o foto (JPG, PNG) o PDF, que lee la IA. Al descargar el Excel para GeminisWin, el expositor
          sale desglosado artículo por artículo, con su precio.
        </p>
        <div className="flex flex-wrap items-end gap-3 text-[14px]">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">Proveedor (si el Excel no trae el CIF)</span>
            <select value={prov} onChange={(e) => setProv(e.target.value)} className="h-9 min-w-[260px] rounded-lg border border-[#d6deec] px-2">
              <option value="">— Detectar por el CIF —</option>
              {provs.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre} ({p.codigo})</option>)}
            </select>
          </label>
          <label className={`inline-flex h-9 cursor-pointer items-center gap-2 rounded-full px-5 font-semibold text-white ${subiendo ? 'bg-[#8a97b8]' : 'bg-[#1d3a8a] hover:bg-[#16306f]'}`}>
            <Upload size={16} aria-hidden /> {subiendo ? 'Leyendo…' : 'Subir Excel o foto'}
            <input type="file" multiple accept=".xlsx,.xls,.csv,.jpg,.jpeg,.png,.webp,.pdf,image/*" className="sr-only" disabled={subiendo} onChange={(e) => { void subir(e.target.files); e.target.value = '' }} />
          </label>
        </div>
        {mensajes.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-[14px]" aria-live="polite">
            {mensajes.map((m, i) => <li key={i}>{m}</li>)}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-[#e1e7f3] bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <h2 className="border-b border-[#e1e7f3] px-4 py-3 text-[17px] font-bold">Expositores guardados ({expos.length})</h2>
        {expos.length === 0 && <p className="px-4 py-3 text-[14px] text-[#5b6680]">Todavía no hay ninguno.</p>}
        <ul>
          {expos.map((e) => {
            const ls = [...e.compra_expositor_linea].sort((a, b) => a.linea - b.linea)
            const faltan = ls.filter((l) => !l.articulo_codigo).length
            const foto = (l: Linea) => fotos[`${e.proveedor_codigo}|${l.referencia}`]
            const sinFoto = ls.filter((l) => foto(l) === 'sin_foto').length
            return (
              <li key={e.id} className="border-t border-[#eef2f8] first:border-t-0">
                <button type="button" onClick={() => setAbierto(abierto === e.id ? null : e.id)} aria-expanded={abierto === e.id}
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-2 text-left hover:bg-[#f6f8fc]">
                  <span>
                    <span className="font-semibold">{e.referencia}</span> · {e.descripcion}
                    <span className="block text-[12px] text-[#7a849c]">
                      {nombre(e.proveedor_codigo)} · {e.unidades ?? '?'} uds · tarifa {eur(e.tarifa_total)} · {e.origen === 'correo' ? 'por correo' : e.origen === 'foto' ? 'leído de una foto' : 'subido a mano'} el {fecha(e.actualizado_en)}
                      {!e.articulo_codigo && ' · el expositor no tiene artículo nuestro (se reconoce por la referencia)'}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-1.5">
                    <span className={`rounded-full px-3 py-0.5 text-[12px] font-semibold ${faltan ? 'bg-[#fbeedd] text-[#7a3e00]' : 'bg-[#e3f4e8] text-[#1e6b35]'}`}>
                      {faltan ? `${faltan} de ${ls.length} sin dar de alta` : `${ls.length} artículos, todos dados de alta`}
                    </span>
                    {sinFoto > 0 && <span className="rounded-full bg-[#fbeedd] px-3 py-0.5 text-[12px] font-semibold text-[#7a3e00]">{sinFoto} sin foto</span>}
                  </span>
                </button>
                {abierto === e.id && (
                  <div className="mb-2">
                  {faltan > 0 && (
                    <div className="flex flex-wrap items-center gap-2 px-4 pb-2 text-[13px] text-[#5b6680]">
                      Los nuevos llevan al Excel la descripción de la columna «Para GeminisWin» (en mayúsculas, 60 caracteres como mucho). Escribe y elige de la lista para copiar el estilo de uno parecido.
                      <button type="button" disabled={proponiendo != null} onClick={() => void proponer(e.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-full border border-[#1d3a8a] px-3 font-semibold text-[#1d3a8a] hover:bg-[#eef2fb] disabled:opacity-50">
                        <Sparkles size={14} aria-hidden /> {proponiendo === e.id ? 'Proponiendo…' : 'Volver a proponer con IA'}
                      </button>
                    </div>
                  )}
                  <table className="w-full border-collapse text-[13px]">
                    <thead className="text-left text-[12px] text-[#7a849c]">
                      <tr><th className="px-4 py-1">Ref.</th><th className="px-2 py-1">Descripción del proveedor</th><th className="px-2 py-1 text-right">Uds</th><th className="px-2 py-1 text-right">Tarifa</th><th className="px-4 py-1">Artículo nuestro / Para GeminisWin</th><th className="px-4 py-1">Foto</th></tr>
                    </thead>
                    <tbody>
                      {ls.map((l) => (
                        <tr key={l.linea} className="border-t border-[#f1f4f9]">
                          <td className="px-4 py-1 font-mono">{l.referencia}</td>
                          <td className="px-2 py-1">{l.descripcion}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{l.unidades}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{eur(l.tarifa)}</td>
                          <td className="px-4 py-1">{l.articulo_codigo ?? <DescripcionNueva expo={e} l={l} onGuardada={() => void cargar()} />}</td>
                          <td className="whitespace-nowrap px-4 py-1">
                            {(() => {
                              const f = foto(l)
                              if (!f) return <span className="text-[#7a849c]">—</span>
                              if (f === 'sin_foto') return <span className="font-semibold text-[#7a3e00]">Sin foto</span>
                              if (f === 'revisar') return <span className="font-semibold text-[#1d3a8a]">Para aprobar</span>
                              if (f === 'descartada') return <span className="text-[#7a849c]">Descartada</span>
                              return <span className="font-semibold text-[#1e6b35]">Con foto</span>
                            })()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
