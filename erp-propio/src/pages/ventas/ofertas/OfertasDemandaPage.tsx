// Ofertas a demanda: el comercial elige unos artículos (por código, referencia, EAN o nombre) y sale
// una hoja A4 con el estilo de los catálogos, lista para imprimir o guardar como PDF.
// Los precios se leen de la tarifa cada vez que se abre la oferta: nunca quedan viejos.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CircleHelp, FilePlus2, Printer, Save, Search, Trash2, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'
import { htmlHojaOferta, nombreBonito, type ArticuloOferta, type ContactoOferta, type LineaOferta } from '../../../lib/ofertaHoja'

interface Oferta {
  id: number | null
  titulo: string
  subtitulo: string
  llamada: string
  valida_hasta: string
  nivel_tarifa: number
  por_hoja: number
  nota: string
  lineas: LineaOferta[]
}
interface Guardada { id: number; titulo: string; valida_hasta: string | null; actualizado_en: string; lineas: LineaOferta[] }
interface Tarifa { nivel: number; nombre: string }

const NUEVA: Oferta = { id: null, titulo: '', subtitulo: '', llamada: '', valida_hasta: '', nivel_tarifa: 1, por_hoja: 8, nota: '', lineas: [] }
const CAMPOS_CONTACTO: [keyof ContactoOferta, string][] = [['telefono', 'Teléfono'], ['whatsapp', 'WhatsApp'], ['correo', 'Correo'], ['web', 'Tienda (web)'], ['direccion', 'Dirección'], ['lema', 'Lema junto al logo']]
const euros = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €')
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Hacer una hoja de oferta',
    pasos: [
      'Pulsa «Oferta nueva» y ponle un título (es lo que sale arriba, en grande). Puedes añadir un subtítulo, una llamada a la acción («Pídelo hoy por WhatsApp») y la fecha hasta la que vale.',
      'Añade artículos: escribe el código, la referencia del proveedor, el código de barras o parte del nombre y pulsa Intro. Si pegas varios códigos seguidos (separados por espacios, comas o saltos de línea) entran todos de golpe.',
      'Si quieres un precio especial, escríbelo en «Precio oferta» (sin IGIC). La hoja tacha el de tarifa y marca el descuento. Si lo dejas vacío sale el de la tarifa.',
      'Elige cuántos artículos van por hoja (4, 6, 8 o 10). Si metes más, la oferta sigue en otra hoja.',
      'Pulsa «Imprimir / guardar PDF». En la ventana de imprimir, elige «Guardar como PDF» para mandarla por correo o WhatsApp.',
      'Pulsa «Guardar» para tenerla en la lista y volver a usarla otro día.',
    ],
  },
  {
    titulo: 'A tener en cuenta',
    notas: [
      'Los precios son sin IGIC y de la tarifa que elijas (por defecto la M-1, la misma de los catálogos y de la web).',
      'Cada vez que abres una oferta guardada, los precios de tarifa se leen de nuevo: siempre salen los de hoy. Los «precio oferta» que pusiste a mano no cambian.',
      'La foto es la que el artículo tiene en el ERP. Si no tiene, la casilla sale con «Sin foto».',
      'Un artículo dado de baja sale avisado en rojo: quítalo antes de imprimir.',
      'Al imprimir, marca «Gráficos de fondo» si la hoja sale sin colores, y márgenes «Ninguno».',
      'Los datos del pie (teléfono, correo, dirección) se cambian en «Datos del pie» y valen para todas las ofertas.',
    ],
  },
]

export function OfertasDemandaPage() {
  const [lista, setLista] = useState<Guardada[]>([])
  const [tarifas, setTarifas] = useState<Tarifa[]>([])
  const [contacto, setContacto] = useState<ContactoOferta>({})
  const [o, setO] = useState<Oferta | null>(null)
  const [arts, setArts] = useState<Record<string, ArticuloOferta>>({})
  const [texto, setTexto] = useState('')
  const [hallados, setHallados] = useState<ArticuloOferta[]>([])
  const [ocupado, setOcupado] = useState(false)
  const [sucio, setSucio] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [verPie, setVerPie] = useState(false)
  const marco = useRef<HTMLIFrameElement>(null)

  const cargarLista = useCallback(async () => {
    const { data, error: e } = await supabase.from('oferta_demanda').select('id,titulo,valida_hasta,actualizado_en,lineas').order('actualizado_en', { ascending: false })
    if (e) return setError(`No se pudo leer la lista de ofertas: ${e.message}`)
    setLista((data ?? []) as Guardada[])
  }, [])

  useEffect(() => {
    void cargarLista()
    void supabase.from('nivel_tarifa').select('nivel,nombre').order('nivel').then(({ data }) => setTarifas((data ?? []) as Tarifa[]))
    void supabase.rpc('fn_oferta_contacto').then(({ data }) => setContacto((data ?? {}) as ContactoOferta))
  }, [cargarLista])

  const traer = useCallback(async (codigos: string[], nivel: number) => {
    if (!codigos.length) return setArts({})
    const { data, error: e } = await supabase.rpc('fn_oferta_articulos', { p_codigos: codigos, p_nivel: nivel })
    if (e) return setError(`No se pudieron leer los artículos: ${e.message}`)
    setArts(Object.fromEntries(((data ?? []) as ArticuloOferta[]).map((a) => [a.codigo, a])))
  }, [])

  const cambiar = (c: Partial<Oferta>) => { setO((v) => (v ? { ...v, ...c } : v)); setSucio(true) }
  const cerrarSiProcede = () => !sucio || window.confirm('Hay cambios sin guardar. ¿Los descartas?')

  async function abrir(id: number) {
    if (!cerrarSiProcede()) return
    setError(null); setAviso(null)
    const { data, error: e } = await supabase.from('oferta_demanda').select('*').eq('id', id).single()
    if (e || !data) return setError(`No se pudo abrir la oferta: ${e?.message ?? 'no existe'}`)
    const of: Oferta = { id: data.id, titulo: data.titulo ?? '', subtitulo: data.subtitulo ?? '', llamada: data.llamada ?? '', valida_hasta: data.valida_hasta ?? '', nivel_tarifa: data.nivel_tarifa ?? 1, por_hoja: data.por_hoja ?? 8, nota: data.nota ?? '', lineas: (data.lineas ?? []) as LineaOferta[] }
    setO(of); setSucio(false); setHallados([]); setTexto('')
    await traer(of.lineas.map((l) => l.codigo), of.nivel_tarifa)
  }

  function nueva() {
    if (!cerrarSiProcede()) return
    setO({ ...NUEVA }); setArts({}); setSucio(false); setHallados([]); setTexto(''); setError(null); setAviso(null)
  }

  function meter(nuevos: ArticuloOferta[]) {
    if (!o) return
    const ya = new Set(o.lineas.map((l) => l.codigo))
    const entran = nuevos.filter((a) => !ya.has(a.codigo))
    setArts((v) => ({ ...v, ...Object.fromEntries(entran.map((a) => [a.codigo, a])) }))
    cambiar({ lineas: [...o.lineas, ...entran.map((a) => ({ codigo: a.codigo, precio_oferta: null, nombre: null }))] })
    return entran.length
  }

  async function buscar() {
    if (!o) return
    const t = texto.trim()
    if (!t) return
    setError(null); setAviso(null); setHallados([]); setOcupado(true)
    try {
      const trozos = t.split(/[\s,;]+/).filter(Boolean)
      const variosCodigos = trozos.length > 1 && trozos.every((x) => /\d/.test(x))
      if (variosCodigos) {
        const dentro: ArticuloOferta[] = []
        const fuera: string[] = []
        for (const c of trozos) {
          const { data, error: e } = await supabase.rpc('fn_oferta_buscar', { p_texto: c, p_nivel: o.nivel_tarifa })
          if (e) throw new Error(e.message)
          const r = (data ?? []) as ArticuloOferta[]
          if (r.length === 1) dentro.push(r[0])
          else fuera.push(c)
        }
        const n = meter(dentro) ?? 0
        setTexto(fuera.join(' '))
        setAviso(`${n} artículos añadidos.${fuera.length ? ` Sin encontrar (o con varios resultados): ${fuera.join(', ')}. Búscalos de uno en uno.` : ''}`)
        return
      }
      const { data, error: e } = await supabase.rpc('fn_oferta_buscar', { p_texto: t, p_nivel: o.nivel_tarifa })
      if (e) throw new Error(e.message)
      const r = (data ?? []) as ArticuloOferta[]
      if (!r.length) return setError(`No hay ningún artículo activo con «${t}». Prueba con el código, la referencia del proveedor o menos palabras.`)
      if (r.length === 1) { meter(r); setTexto(''); return }
      setHallados(r)
    } catch (e) {
      setError(`No se pudo buscar: ${e instanceof Error ? e.message : 'error'}`)
    } finally {
      setOcupado(false)
    }
  }

  function linea(i: number, c: Partial<LineaOferta>) {
    if (!o) return
    cambiar({ lineas: o.lineas.map((l, j) => (j === i ? { ...l, ...c } : l)) })
  }
  function mover(i: number, d: -1 | 1) {
    if (!o) return
    const j = i + d
    if (j < 0 || j >= o.lineas.length) return
    const l = [...o.lineas]
    ;[l[i], l[j]] = [l[j], l[i]]
    cambiar({ lineas: l })
  }

  async function guardar() {
    if (!o) return
    setError(null); setAviso(null)
    if (!o.titulo.trim()) return setError('Ponle un título a la oferta antes de guardarla (es lo que sale arriba en la hoja).')
    if (!o.lineas.length) return setError('La oferta no tiene artículos. Añade al menos uno antes de guardar.')
    setOcupado(true)
    const fila = { titulo: o.titulo.trim(), subtitulo: o.subtitulo.trim() || null, llamada: o.llamada.trim() || null, valida_hasta: o.valida_hasta || null, nivel_tarifa: o.nivel_tarifa, por_hoja: o.por_hoja, nota: o.nota.trim() || null, lineas: o.lineas, actualizado_en: new Date().toISOString() }
    const r = o.id == null
      ? await supabase.from('oferta_demanda').insert(fila).select('id').single()
      : await supabase.from('oferta_demanda').update(fila).eq('id', o.id).select('id').single()
    setOcupado(false)
    if (r.error || !r.data) return setError(`No se pudo guardar: ${r.error?.message ?? 'sin respuesta'}. Si dice que no tienes permiso, pídele a gerencia el permiso «Ofertas a demanda».`)
    setO({ ...o, id: r.data.id }); setSucio(false); setAviso('Oferta guardada.')
    await cargarLista()
  }

  async function borrar() {
    if (!o?.id || !window.confirm(`¿Borrar la oferta «${o.titulo}»? No se puede deshacer.`)) return
    const { error: e } = await supabase.from('oferta_demanda').delete().eq('id', o.id)
    if (e) return setError(`No se pudo borrar: ${e.message}`)
    setO(null); setSucio(false); setAviso('Oferta borrada.')
    await cargarLista()
  }

  async function guardarPie() {
    const { error: e } = await supabase.rpc('fn_oferta_contacto_guardar', { p_datos: contacto })
    if (e) return setError(`No se pudieron guardar los datos del pie: ${e.message}`)
    setVerPie(false); setAviso('Datos del pie guardados. Valen para todas las ofertas.')
  }

  async function cambiarTarifa(nivel: number) {
    if (!o) return
    cambiar({ nivel_tarifa: nivel })
    await traer(o.lineas.map((l) => l.codigo), nivel)
  }

  const html = useMemo(
    () => (o ? htmlHojaOferta({ ...o, titulo: o.titulo.trim() || 'Oferta' }, Object.values(arts), contacto, window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, '')) : ''),
    [o, arts, contacto],
  )
  const hojas = o ? Math.max(1, Math.ceil(o.lineas.length / o.por_hoja)) : 0
  const deBaja = o ? o.lineas.filter((l) => arts[l.codigo]?.de_baja).length : 0

  function imprimir() {
    if (!o?.lineas.length) return setError('Añade algún artículo antes de imprimir.')
    if (deBaja && !window.confirm(`Hay ${deBaja} artículo(s) dados de baja en la oferta. ¿Imprimir igualmente?`)) return
    marco.current?.contentWindow?.focus()
    marco.current?.contentWindow?.print()
  }

  const caja = 'rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]'
  const campo = 'h-10 rounded-lg border border-[#d6deec] px-2 text-[14px]'
  const rotulo = 'text-[12px] font-semibold text-[#5b6680]'
  const btn = 'flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd] disabled:opacity-50'
  const btnAzul = 'flex h-9 items-center gap-1.5 rounded-full bg-[#1d3a8a] px-4 text-[14px] font-semibold text-white hover:bg-[#16306f] disabled:opacity-50'

  return (
    <section className="flex flex-col gap-4 p-4">
      <div className={`${caja} flex flex-wrap items-end justify-between gap-3`}>
        <div>
          <h2 className="text-[17px] font-bold">Ofertas a demanda</h2>
          <p className="max-w-[720px] text-[14px] text-[#5b6680]">Elige unos artículos y sale una hoja de oferta con el estilo de los catálogos, lista para imprimir o mandar en PDF.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={nueva} className={btnAzul}><FilePlus2 size={15} aria-hidden /> Oferta nueva</button>
          <button type="button" onClick={() => setVerPie((v) => !v)} aria-expanded={verPie} className={btn}>Datos del pie</button>
          <button type="button" onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} className={btn}><CircleHelp size={15} aria-hidden /> Operativa</button>
        </div>
      </div>

      {ayuda && <div className={caja}><GwOperativa bloques={OPERATIVA} /></div>}
      {error && <p role="alert" className="rounded-xl border border-[#f3c2c2] bg-[#fdf0f0] px-4 py-2 text-[14px] text-[#9b1c1c]">{error}</p>}
      {aviso && <p role="status" className="rounded-xl border border-[#bfe3c6] bg-[#eefaf0] px-4 py-2 text-[14px] text-[#1f6b33]">{aviso}</p>}

      {verPie && (
        <div className={`${caja} grid gap-3 md:grid-cols-3`}>
          {CAMPOS_CONTACTO.map(([k, t]) => (
            <label key={k} className="flex flex-col gap-1">
              <span className={rotulo}>{t}</span>
              <input value={contacto[k] ?? ''} onChange={(e) => setContacto({ ...contacto, [k]: e.target.value })} className={campo} />
            </label>
          ))}
          <div className="md:col-span-3"><button type="button" onClick={() => void guardarPie()} className={btnAzul}><Save size={15} aria-hidden /> Guardar datos del pie</button></div>
        </div>
      )}

      {!o && (
        <div className={caja}>
          <h3 className="mb-2 text-[15px] font-bold">Ofertas guardadas</h3>
          {lista.length === 0 ? (
            <p className="text-[14px] text-[#5b6680]">Todavía no hay ninguna. Pulsa «Oferta nueva» para hacer la primera.</p>
          ) : (
            <ul className="divide-y divide-[#edf1f8]">
              {lista.map((g) => (
                <li key={g.id}>
                  <button type="button" onClick={() => void abrir(g.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-1 py-2.5 text-left text-[14px] hover:bg-[#f6f8fd]">
                    <span className="font-semibold">{g.titulo}</span>
                    <span className="text-[#5b6680]">{g.lineas?.length ?? 0} artículos{g.valida_hasta ? ` · válida hasta ${fecha(g.valida_hasta)}` : ''} · cambiada el {fecha(g.actualizado_en)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {o && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.9fr)]">
          <div className="flex flex-col gap-4">
            <div className={`${caja} grid gap-3 md:grid-cols-4`}>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Título *</span><input value={o.titulo} onChange={(e) => cambiar({ titulo: e.target.value })} placeholder="Ej.: Vuelta a la oficina" className={campo} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Subtítulo</span><input value={o.subtitulo} onChange={(e) => cambiar({ subtitulo: e.target.value })} className={campo} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Llamada a la acción</span><input value={o.llamada} onChange={(e) => cambiar({ llamada: e.target.value })} placeholder="Ej.: Pídelo hoy por WhatsApp" className={campo} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Nota al pie</span><input value={o.nota} onChange={(e) => cambiar({ nota: e.target.value })} placeholder="Ej.: Portes no incluidos" className={campo} /></label>
              <label className="flex flex-col gap-1"><span className={rotulo}>Válida hasta</span><input type="date" value={o.valida_hasta} onChange={(e) => cambiar({ valida_hasta: e.target.value })} className={campo} /></label>
              <label className="flex flex-col gap-1"><span className={rotulo}>Tarifa (sin IGIC)</span>
                <select value={o.nivel_tarifa} onChange={(e) => void cambiarTarifa(Number(e.target.value))} className={campo}>
                  {tarifas.map((t) => <option key={t.nivel} value={t.nivel}>{t.nivel} · {t.nombre}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-1"><span className={rotulo}>Artículos por hoja</span>
                <select value={o.por_hoja} onChange={(e) => cambiar({ por_hoja: Number(e.target.value) })} className={campo}>
                  {[4, 6, 8, 10].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>

            <div className={caja}>
              <form onSubmit={(e) => { e.preventDefault(); void buscar() }} className="flex flex-wrap items-end gap-2">
                <label className="flex min-w-[240px] flex-1 flex-col gap-1">
                  <span className={rotulo}>Añadir artículo: código, referencia, código de barras o nombre (o pega varios códigos)</span>
                  <input value={texto} onChange={(e) => setTexto(e.target.value)} className={campo} />
                </label>
                <button type="submit" disabled={ocupado || !texto.trim()} className={btnAzul}><Search size={15} aria-hidden /> {ocupado ? 'Buscando…' : 'Buscar y añadir'}</button>
              </form>

              {hallados.length > 0 && (
                <div className="mt-3 rounded-xl border border-[#e1e7f3]">
                  <div className="flex items-center justify-between px-3 py-2 text-[13px] text-[#5b6680]">
                    <span>Hay {hallados.length} que encajan. Pulsa el que quieras añadir.</span>
                    <button type="button" onClick={() => setHallados([])} aria-label="Cerrar resultados" className="rounded p-1 hover:bg-[#f1f5fd]"><X size={15} aria-hidden /></button>
                  </div>
                  <ul className="max-h-[260px] divide-y divide-[#edf1f8] overflow-auto">
                    {hallados.map((a) => (
                      <li key={a.codigo}>
                        <button type="button" onClick={() => { meter([a]); setHallados((h) => h.filter((x) => x.codigo !== a.codigo)) }} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[14px] hover:bg-[#f6f8fd]">
                          <span><span className="font-mono text-[#5b6680]">{a.codigo}</span> · {nombreBonito(a.nombre)}{a.referencia ? <span className="text-[#5b6680]"> · {a.referencia}</span> : null}</span>
                          <span className="whitespace-nowrap font-semibold">{euros(a.precio)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="mt-4 overflow-x-auto">
                {o.lineas.length === 0 ? (
                  <p className="text-[14px] text-[#5b6680]">La oferta está vacía. Busca arriba el primer artículo.</p>
                ) : (
                  <table className="w-full min-w-[620px] text-[14px]">
                    <thead>
                      <tr className="text-left text-[12px] text-[#5b6680]">
                        <th className="py-1 pr-2 font-semibold">Artículo</th>
                        <th className="py-1 pr-2 font-semibold">Nombre en la hoja (opcional)</th>
                        <th className="py-1 pr-2 text-right font-semibold">Tarifa</th>
                        <th className="py-1 pr-2 text-right font-semibold">Precio oferta</th>
                        <th className="py-1 font-semibold"><span className="sr-only">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf1f8]">
                      {o.lineas.map((l, i) => {
                        const a = arts[l.codigo]
                        return (
                          <tr key={l.codigo} className={a?.de_baja || !a ? 'bg-[#fdf0f0]' : ''}>
                            <td className="py-1.5 pr-2">
                              <span className="font-mono text-[#5b6680]">{l.codigo}</span> {a ? nombreBonito(a.nombre) : <span className="text-[#9b1c1c]">Ya no existe: quítalo</span>}
                              {a?.de_baja && <span className="ml-1 font-semibold text-[#9b1c1c]">· De baja</span>}
                              {a && !a.imagen && <span className="ml-1 text-[#a35a00]">· Sin foto</span>}
                            </td>
                            <td className="py-1.5 pr-2"><input value={l.nombre ?? ''} onChange={(e) => linea(i, { nombre: e.target.value || null })} aria-label={`Nombre en la hoja de ${l.codigo}`} className="h-9 w-full min-w-[150px] rounded-lg border border-[#d6deec] px-2" /></td>
                            <td className="whitespace-nowrap py-1.5 pr-2 text-right">{euros(a?.precio)}</td>
                            <td className="py-1.5 pr-2 text-right"><input type="number" min="0" step="0.01" value={l.precio_oferta ?? ''} onChange={(e) => linea(i, { precio_oferta: e.target.value === '' ? null : Number(e.target.value) })} aria-label={`Precio de oferta de ${l.codigo}`} className="h-9 w-[96px] rounded-lg border border-[#d6deec] px-2 text-right" /></td>
                            <td className="whitespace-nowrap py-1.5 text-right">
                              <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir" className="rounded p-1.5 hover:bg-[#f1f5fd] disabled:opacity-30"><ArrowUp size={15} aria-hidden /></button>
                              <button type="button" onClick={() => mover(i, 1)} disabled={i === o.lineas.length - 1} aria-label="Bajar" className="rounded p-1.5 hover:bg-[#f1f5fd] disabled:opacity-30"><ArrowDown size={15} aria-hidden /></button>
                              <button type="button" onClick={() => cambiar({ lineas: o.lineas.filter((_, j) => j !== i) })} aria-label={`Quitar ${l.codigo}`} className="rounded p-1.5 text-[#9b1c1c] hover:bg-[#fdf0f0]"><Trash2 size={15} aria-hidden /></button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void guardar()} disabled={ocupado} className={btnAzul}><Save size={15} aria-hidden /> Guardar</button>
              <button type="button" onClick={imprimir} className={btn}><Printer size={15} aria-hidden /> Imprimir / guardar PDF</button>
              <button type="button" onClick={() => { if (cerrarSiProcede()) { setO(null); setSucio(false) } }} className={btn}>Volver a la lista</button>
              {o.id != null && <button type="button" onClick={() => void borrar()} className={`${btn} text-[#9b1c1c]`}><Trash2 size={15} aria-hidden /> Borrar oferta</button>}
            </div>
          </div>

          <div className={`${caja} flex flex-col gap-2`}>
            <p className="text-[13px] text-[#5b6680]">Así queda: {o.lineas.length} artículos en {hojas} {hojas === 1 ? 'hoja' : 'hojas'}.</p>
            <iframe ref={marco} title="Vista previa de la hoja de oferta" srcDoc={html} className="h-[78vh] w-full rounded-lg border border-[#e1e7f3] bg-[#d9dad5]" />
          </div>
        </div>
      )}
    </section>
  )
}
