// Catálogos impresos (el Escolar): se alimentan de un Excel que gerencia sube cada año (código de venta,
// descripción y precio), NO de la tarifa. Se sube el Excel, se actualizan los precios y se imprime.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleHelp, FilePlus2, ImageUp, Printer, RefreshCw, Save, Search, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'
import { leerExcelConLibreria } from '../../../lib/excelGeminiswin'
import { subirFotoWeb } from '../../../lib/webNueva'
import { nombreBonito, type ContactoOferta } from '../../../lib/ofertaHoja'
import { htmlCatalogo, paginasCatalogo, seccionesCatalogo, type LineaCatalogo } from '../../../lib/catalogoHoja'

interface Catalogo {
  id: number | null
  titulo: string
  subtitulo: string
  llamada: string
  valida_hasta: string
  por_fila: number
  portada_url: string
  archivo: string | null
  cargado_en: string | null
}
interface Guardado { id: number; titulo: string; subtitulo: string | null; archivo: string | null; cargado_en: string | null }

const NUEVO: Catalogo = { id: null, titulo: '', subtitulo: '', llamada: '', valida_hasta: '', por_fila: 4, portada_url: '', archivo: null, cargado_en: null }
const euros = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €')
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Cada año, en campaña escolar',
    pasos: [
      'Abre el catálogo (o pulsa «Catálogo nuevo» y ponle título).',
      'Pulsa «Subir Excel del año» y elige el Excel de GeminisWin. Tiene que llevar tres columnas: cod_venta, descrip y Precio.',
      'El catálogo se rehace entero con los artículos y precios de ese Excel, en el mismo orden en que vienen.',
      'Revisa los avisos: artículos sin foto, dados de baja o que no se han encontrado.',
      'Pulsa «Imprimir / guardar PDF». En la ventana de imprimir: tamaño A4, márgenes «Ninguno» y «Gráficos de fondo» marcado.',
    ],
  },
  {
    titulo: 'Lo que puedes cambiar',
    notas: [
      'Título, temporada, llamada a la acción («Haz tu pedido por WhatsApp») y fecha hasta la que vale. Pulsa «Guardar» al terminar.',
      'Precio de oferta de cualquier artículo: búscalo abajo y escríbelo. Sale con el precio del Excel tachado y una cinta de «Oferta». Si lo borras, vuelve el precio del Excel.',
      'La portada: «Subir portada» pone tu imagen a página completa (mejor una imagen A4 vertical). Si la quitas, sale la portada verde del ERP.',
      'Artículos por fila: 4 es lo normal. Con 3 salen más grandes y más páginas; con 5, más pequeños y menos páginas.',
    ],
  },
  {
    titulo: 'A tener en cuenta',
    notas: [
      'Los precios son los del Excel, no los de la tarifa del ERP. Para cambiarlos todos, sube un Excel nuevo.',
      'Al subir un Excel nuevo se pierden los precios de oferta puestos a mano: es un catálogo nuevo.',
      'El orden del catálogo es el orden del Excel. Los títulos de sección salen solos de la primera palabra de cada descripción (Rotuladores, Lápices, Ceras…).',
      'Las fotos son las que cada artículo tiene en el ERP. El que no tiene sale con el trébol en lugar de la foto.',
      'El catálogo tiene muchas páginas: la vista previa tarda unos segundos en cargar todas las fotos. Espera a que termine antes de imprimir.',
    ],
  },
]

export function CatalogosImpresosPage() {
  const [lista, setLista] = useState<Guardado[]>([])
  const [contacto, setContacto] = useState<ContactoOferta>({})
  const [c, setC] = useState<Catalogo | null>(null)
  const [lineas, setLineas] = useState<LineaCatalogo[]>([])
  const [vista, setVista] = useState('')
  const [filtro, setFiltro] = useState('')
  const [soloAvisos, setSoloAvisos] = useState<'' | 'sinfoto' | 'baja' | 'oferta'>('')
  const [ocupado, setOcupado] = useState(false)
  const [sucio, setSucio] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const marco = useRef<HTMLIFrameElement>(null)
  const excel = useRef<HTMLInputElement>(null)
  const portada = useRef<HTMLInputElement>(null)

  const cargarLista = useCallback(async () => {
    const { data, error: e } = await supabase.from('catalogo_impreso').select('id,titulo,subtitulo,archivo,cargado_en').order('actualizado_en', { ascending: false })
    if (e) return setError(`No se pudo leer la lista de catálogos: ${e.message}`)
    setLista((data ?? []) as Guardado[])
  }, [])

  useEffect(() => {
    void cargarLista()
    void supabase.rpc('fn_oferta_contacto').then(({ data }) => setContacto((data ?? {}) as ContactoOferta))
  }, [cargarLista])

  const base = window.location.origin + import.meta.env.BASE_URL.replace(/\/$/, '')
  const pintar = useCallback((cat: Catalogo, ls: LineaCatalogo[]) => {
    setVista(ls.length ? htmlCatalogo({ ...cat, titulo: cat.titulo.trim() || 'Catálogo' }, ls, contacto, base) : '')
  }, [contacto, base])

  const traerLineas = useCallback(async (id: number): Promise<LineaCatalogo[]> => {
    const { data, error: e } = await supabase.rpc('fn_catalogo_datos', { p_id: id })
    if (e) { setError(`No se pudieron leer los artículos del catálogo: ${e.message}`); return [] }
    return ((data ?? []) as LineaCatalogo[]).map((l) => ({ ...l, precio: l.precio == null ? null : Number(l.precio), precio_oferta: l.precio_oferta == null ? null : Number(l.precio_oferta) }))
  }, [])

  const cambiar = (x: Partial<Catalogo>) => { setC((v) => (v ? { ...v, ...x } : v)); setSucio(true) }
  const cerrarSiProcede = () => !sucio || window.confirm('Hay cambios sin guardar. ¿Los descartas?')

  async function abrir(id: number) {
    if (!cerrarSiProcede()) return
    setError(null); setAviso(null); setOcupado(true)
    const { data, error: e } = await supabase.from('catalogo_impreso').select('*').eq('id', id).single()
    if (e || !data) { setOcupado(false); return setError(`No se pudo abrir el catálogo: ${e?.message ?? 'no existe'}`) }
    const cat: Catalogo = { id: data.id, titulo: data.titulo ?? '', subtitulo: data.subtitulo ?? '', llamada: data.llamada ?? '', valida_hasta: data.valida_hasta ?? '', por_fila: data.por_fila ?? 4, portada_url: data.portada_url ?? '', archivo: data.archivo, cargado_en: data.cargado_en }
    const ls = await traerLineas(id)
    setC(cat); setLineas(ls); setSucio(false); setFiltro(''); setSoloAvisos(''); setOcupado(false)
    pintar(cat, ls)
  }

  function nuevo() {
    if (!cerrarSiProcede()) return
    setC({ ...NUEVO }); setLineas([]); setVista(''); setSucio(false); setError(null); setAviso(null)
  }

  async function guardar(): Promise<number | null> {
    if (!c) return null
    setError(null); setAviso(null)
    if (!c.titulo.trim()) { setError('Ponle un título al catálogo antes de guardarlo (por ejemplo, «Catálogo Escolar»).'); return null }
    setOcupado(true)
    const fila = { titulo: c.titulo.trim(), subtitulo: c.subtitulo.trim() || null, llamada: c.llamada.trim() || null, valida_hasta: c.valida_hasta || null, por_fila: c.por_fila, portada_url: c.portada_url || null, actualizado_en: new Date().toISOString() }
    const r = c.id == null
      ? await supabase.from('catalogo_impreso').insert(fila).select('id').single()
      : await supabase.from('catalogo_impreso').update(fila).eq('id', c.id).select('id').single()
    setOcupado(false)
    if (r.error || !r.data) { setError(`No se pudo guardar: ${r.error?.message ?? 'sin respuesta'}. Si dice que no tienes permiso, pídele a gerencia el permiso «Catálogos impresos».`); return null }
    const cat = { ...c, id: r.data.id as number }
    setC(cat); setSucio(false); setAviso('Catálogo guardado.')
    pintar(cat, lineas)
    await cargarLista()
    return cat.id
  }

  async function subirExcel(f: File | undefined) {
    if (!f || !c) return
    setError(null); setAviso(null)
    const id = c.id ?? (await guardar())
    if (id == null) return
    if (lineas.length && !window.confirm(`Se van a sustituir los ${lineas.length} artículos del catálogo por los del Excel «${f.name}», y se pierden los precios de oferta puestos a mano. ¿Seguimos?`)) return
    setOcupado(true)
    try {
      const filas = await leerExcelConLibreria(f)
      const cab = (filas[0] ?? []).map((x) => sinTildes(x.trim()))
      const col = (...nombres: string[]) => cab.findIndex((x) => nombres.some((n) => x === n || x.startsWith(n)))
      const iCod = col('cod_venta', 'codigo', 'cod')
      const iDes = col('descrip')
      const iPre = col('precio', 'pvp')
      if (iCod < 0 || iPre < 0) throw new Error('El Excel tiene que llevar en la primera fila los rótulos cod_venta, descrip y Precio. Ábrelo y comprueba que la primera fila es esa.')
      const datos = filas.slice(1)
        .map((r) => ({ codigo: (r[iCod] ?? '').trim().replace(/\.0+$/, ''), descripcion: iDes >= 0 ? (r[iDes] ?? '').trim() : '', precio: (r[iPre] ?? '').trim().replace(',', '.') }))
        .filter((r) => r.codigo !== '')
      if (!datos.length) throw new Error('El Excel no trae ningún artículo debajo de los rótulos.')
      const malos = datos.filter((r) => !/^\d+(\.\d+)?$/.test(r.precio))
      if (malos.length) throw new Error(`Hay ${malos.length} artículos sin precio válido en el Excel (el primero, ${malos[0].codigo}). Corrígelo y vuelve a subirlo.`)
      const { data, error: e } = await supabase.rpc('fn_catalogo_cargar', { p_id: id, p_archivo: f.name, p_lineas: datos })
      if (e) throw new Error(e.message)
      const r = (data ?? {}) as { lineas?: number; sin_articulo?: number }
      const ls = await traerLineas(id)
      const cat = { ...c, id, archivo: f.name, cargado_en: new Date().toISOString() }
      setC(cat); setLineas(ls); pintar(cat, ls)
      setAviso(`Excel cargado: ${r.lineas ?? ls.length} artículos.${r.sin_articulo ? ` ${r.sin_articulo} no se han encontrado en el ERP (salen sin foto): revísalos abajo.` : ' Todos encontrados en el ERP.'}`)
      await cargarLista()
    } catch (e) {
      setError(`No se pudo cargar el Excel: ${e instanceof Error ? e.message : 'error'}`)
    } finally {
      setOcupado(false)
      if (excel.current) excel.current.value = ''
    }
  }

  async function subirPortada(f: File | undefined) {
    if (!f || !c) return
    setError(null)
    setOcupado(true)
    try {
      const url = await subirFotoWeb('bloques', f, 'portada-catalogo')
      cambiar({ portada_url: url })
      setAviso('Portada subida. Pulsa «Guardar» para que se quede.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la portada.')
    } finally {
      setOcupado(false)
      if (portada.current) portada.current.value = ''
    }
  }

  async function precioOferta(l: LineaCatalogo, texto: string) {
    if (!c?.id) return
    const v = texto.trim() === '' ? null : Number(texto.replace(',', '.'))
    if (v != null && !(v > 0)) return setError('El precio de oferta tiene que ser un número mayor que cero. Déjalo vacío para quitarlo.')
    if ((l.precio_oferta ?? null) === v) return
    setError(null)
    const { error: e } = await supabase.rpc('fn_catalogo_precio_oferta', { p_id: c.id, p_orden: l.orden, p_precio: v })
    if (e) return setError(`No se pudo guardar el precio de oferta de ${l.codigo}: ${e.message}`)
    setLineas((ls) => ls.map((x) => (x.orden === l.orden ? { ...x, precio_oferta: v } : x)))
    setAviso(`Precio de oferta de ${l.codigo} ${v == null ? 'quitado' : 'guardado'}. Pulsa «Actualizar vista» para verlo en el catálogo.`)
  }

  async function borrar() {
    if (!c?.id || !window.confirm(`¿Borrar el catálogo «${c.titulo}» con todos sus artículos? No se puede deshacer.`)) return
    const { error: e } = await supabase.from('catalogo_impreso').delete().eq('id', c.id)
    if (e) return setError(`No se pudo borrar: ${e.message}`)
    setC(null); setLineas([]); setVista(''); setSucio(false); setAviso('Catálogo borrado.')
    await cargarLista()
  }

  function imprimir() {
    if (!lineas.length) return setError('El catálogo no tiene artículos. Sube primero el Excel del año.')
    marco.current?.contentWindow?.focus()
    marco.current?.contentWindow?.print()
  }

  const resumen = useMemo(() => ({
    paginas: lineas.length && c ? paginasCatalogo(seccionesCatalogo(lineas), c.por_fila).length + 1 : 0,
    sinFoto: lineas.filter((l) => !l.imagen).length,
    baja: lineas.filter((l) => l.de_baja).length,
    perdidos: lineas.filter((l) => !l.encontrado).length,
    oferta: lineas.filter((l) => l.precio_oferta != null).length,
  }), [lineas, c])

  const visibles = useMemo(() => {
    const t = sinTildes(filtro.trim())
    return lineas.filter((l) =>
      (soloAvisos === '' || (soloAvisos === 'sinfoto' && !l.imagen) || (soloAvisos === 'baja' && (l.de_baja || !l.encontrado)) || (soloAvisos === 'oferta' && l.precio_oferta != null)) &&
      (t === '' || l.codigo.includes(t) || sinTildes(l.nombre ?? '').includes(t)))
  }, [lineas, filtro, soloAvisos])

  const caja = 'rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]'
  const campo = 'h-10 rounded-lg border border-[#d6deec] px-2 text-[14px]'
  const rotulo = 'text-[12px] font-semibold text-[#5b6680]'
  const btn = 'flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd] disabled:opacity-50'
  const btnAzul = 'flex h-9 items-center gap-1.5 rounded-full bg-[#1d3a8a] px-4 text-[14px] font-semibold text-white hover:bg-[#16306f] disabled:opacity-50'
  const chip = (activo: boolean) => `rounded-full border px-3 py-1 text-[13px] ${activo ? 'border-[#1d3a8a] bg-[#1d3a8a] font-semibold text-white' : 'border-[#d5dcec] bg-white hover:bg-[#f1f5fd]'}`

  return (
    <section className="flex flex-col gap-4 p-4">
      <div className={`${caja} flex flex-wrap items-end justify-between gap-3`}>
        <div>
          <h2 className="text-[17px] font-bold">Catálogos</h2>
          <p className="max-w-[720px] text-[14px] text-[#5b6680]">El Catálogo Escolar y los que se hagan como él: subes el Excel del año, se actualizan los precios y se imprime.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={nuevo} className={btnAzul}><FilePlus2 size={15} aria-hidden /> Catálogo nuevo</button>
          <button type="button" onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} className={btn}><CircleHelp size={15} aria-hidden /> Operativa</button>
        </div>
      </div>

      {ayuda && <div className={caja}><GwOperativa bloques={OPERATIVA} /></div>}
      {error && <p role="alert" className="rounded-xl border border-[#f3c2c2] bg-[#fdf0f0] px-4 py-2 text-[14px] text-[#9b1c1c]">{error}</p>}
      {aviso && <p role="status" className="rounded-xl border border-[#bfe3c6] bg-[#eefaf0] px-4 py-2 text-[14px] text-[#1f6b33]">{aviso}</p>}

      {!c && (
        <div className={caja}>
          <h3 className="mb-2 text-[15px] font-bold">Catálogos guardados</h3>
          {lista.length === 0 ? (
            <p className="text-[14px] text-[#5b6680]">Todavía no hay ninguno. Pulsa «Catálogo nuevo».</p>
          ) : (
            <ul className="divide-y divide-[#edf1f8]">
              {lista.map((g) => (
                <li key={g.id}>
                  <button type="button" disabled={ocupado} onClick={() => void abrir(g.id)} className="flex w-full flex-wrap items-center justify-between gap-2 px-1 py-2.5 text-left text-[14px] hover:bg-[#f6f8fd]">
                    <span className="font-semibold">{g.titulo}{g.subtitulo ? ` · ${g.subtitulo}` : ''}</span>
                    <span className="text-[#5b6680]">{g.archivo ? `Excel «${g.archivo}», subido el ${fecha(g.cargado_en)}` : 'Sin Excel todavía'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {c && (
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(420px,0.9fr)]">
          <div className="flex flex-col gap-4">
            <div className={`${caja} grid gap-3 md:grid-cols-4`}>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Título *</span><input value={c.titulo} onChange={(e) => cambiar({ titulo: e.target.value })} placeholder="Ej.: Catálogo Escolar" className={campo} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Temporada o subtítulo</span><input value={c.subtitulo} onChange={(e) => cambiar({ subtitulo: e.target.value })} placeholder="Ej.: 2027 / 2028" className={campo} /></label>
              <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Llamada a la acción</span><input value={c.llamada} onChange={(e) => cambiar({ llamada: e.target.value })} placeholder="Ej.: Haz tu pedido por WhatsApp" className={campo} /></label>
              <label className="flex flex-col gap-1"><span className={rotulo}>Válido hasta</span><input type="date" value={c.valida_hasta} onChange={(e) => cambiar({ valida_hasta: e.target.value })} className={campo} /></label>
              <label className="flex flex-col gap-1"><span className={rotulo}>Artículos por fila</span>
                <select value={c.por_fila} onChange={(e) => cambiar({ por_fila: Number(e.target.value) })} className={campo}>
                  {[3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2 md:col-span-4">
                <button type="button" onClick={() => void guardar()} disabled={ocupado} className={btnAzul}><Save size={15} aria-hidden /> Guardar</button>
                <button type="button" onClick={() => excel.current?.click()} disabled={ocupado} className={btn}><Upload size={15} aria-hidden /> {ocupado ? 'Trabajando…' : 'Subir Excel del año'}</button>
                <input ref={excel} type="file" accept=".xls,.xlsx" className="hidden" onChange={(e) => void subirExcel(e.target.files?.[0])} />
                <button type="button" onClick={() => portada.current?.click()} disabled={ocupado} className={btn}><ImageUp size={15} aria-hidden /> Subir portada</button>
                <input ref={portada} type="file" accept="image/*" className="hidden" onChange={(e) => void subirPortada(e.target.files?.[0])} />
                {c.portada_url && <button type="button" onClick={() => cambiar({ portada_url: '' })} className={btn}>Quitar portada</button>}
                <button type="button" onClick={imprimir} className={btn}><Printer size={15} aria-hidden /> Imprimir / guardar PDF</button>
                <button type="button" onClick={() => { if (cerrarSiProcede()) { setC(null); setSucio(false) } }} className={btn}>Volver a la lista</button>
                {c.id != null && <button type="button" onClick={() => void borrar()} className={`${btn} text-[#9b1c1c]`}><Trash2 size={15} aria-hidden /> Borrar</button>}
              </div>
              <p className="text-[13px] text-[#5b6680] md:col-span-4">
                {c.archivo ? `Precios del Excel «${c.archivo}», subido el ${fecha(c.cargado_en)}.` : 'Todavía no se ha subido ningún Excel.'}
                {c.portada_url ? ' Con portada propia.' : ' Con la portada verde del ERP.'}
              </p>
            </div>

            {lineas.length > 0 && (
              <div className={caja}>
                <p className="text-[14px]">
                  <b>{lineas.length}</b> artículos en <b>{resumen.paginas}</b> páginas.
                  {resumen.perdidos > 0 && <span className="text-[#9b1c1c]"> {resumen.perdidos} no encontrados en el ERP.</span>}
                  {resumen.baja > 0 && <span className="text-[#9b1c1c]"> {resumen.baja} dados de baja.</span>}
                  {resumen.sinFoto > 0 && <span className="text-[#a35a00]"> {resumen.sinFoto} sin foto.</span>}
                  {resumen.oferta > 0 && <span> {resumen.oferta} con precio de oferta.</span>}
                </p>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className="flex min-w-[220px] flex-1 flex-col gap-1">
                    <span className={rotulo}>Buscar un artículo del catálogo (código o nombre) para ponerle precio de oferta</span>
                    <span className="relative"><Search size={15} aria-hidden className="absolute left-2.5 top-3 text-[#8a94ab]" /><input value={filtro} onChange={(e) => setFiltro(e.target.value)} className={`${campo} w-full pl-8`} /></span>
                  </label>
                  <button type="button" onClick={() => setSoloAvisos('')} className={chip(soloAvisos === '')}>Todos</button>
                  <button type="button" onClick={() => setSoloAvisos('sinfoto')} className={chip(soloAvisos === 'sinfoto')}>Sin foto ({resumen.sinFoto})</button>
                  <button type="button" onClick={() => setSoloAvisos('baja')} className={chip(soloAvisos === 'baja')}>De baja ({resumen.baja + resumen.perdidos})</button>
                  <button type="button" onClick={() => setSoloAvisos('oferta')} className={chip(soloAvisos === 'oferta')}>En oferta ({resumen.oferta})</button>
                </div>
                <div className="mt-3 max-h-[46vh] overflow-auto">
                  <table className="w-full min-w-[560px] text-[14px]">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-left text-[12px] text-[#5b6680]">
                        <th className="py-1 pr-2 font-semibold">Artículo</th>
                        <th className="py-1 pr-2 text-right font-semibold">Precio Excel</th>
                        <th className="py-1 text-right font-semibold">Precio oferta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#edf1f8]">
                      {visibles.slice(0, 80).map((l) => (
                        <tr key={l.orden} className={l.de_baja || !l.encontrado ? 'bg-[#fdf0f0]' : ''}>
                          <td className="py-1.5 pr-2">
                            <span className="font-mono text-[#5b6680]">{l.codigo}</span> {nombreBonito(l.nombre)}
                            {!l.encontrado && <span className="ml-1 font-semibold text-[#9b1c1c]">· No está en el ERP</span>}
                            {l.de_baja && <span className="ml-1 font-semibold text-[#9b1c1c]">· De baja</span>}
                            {!l.imagen && <span className="ml-1 text-[#a35a00]">· Sin foto</span>}
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-2 text-right">{euros(l.precio)}</td>
                          <td className="py-1.5 text-right">
                            <input key={`${l.orden}-${l.precio_oferta ?? ''}`} type="number" min="0" step="0.01" defaultValue={l.precio_oferta ?? ''} onBlur={(e) => void precioOferta(l, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} aria-label={`Precio de oferta de ${l.codigo}`} className="h-9 w-[96px] rounded-lg border border-[#d6deec] px-2 text-right" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {visibles.length > 80 && <p className="py-2 text-[13px] text-[#5b6680]">Se ven los 80 primeros de {visibles.length}. Escribe en el buscador para encontrar el que quieres.</p>}
                  {visibles.length === 0 && <p className="py-2 text-[13px] text-[#5b6680]">Ninguno con ese filtro.</p>}
                </div>
              </div>
            )}
          </div>

          <div className={`${caja} flex flex-col gap-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-[#5b6680]">{vista ? 'Así queda el catálogo. Espera a que carguen las fotos antes de imprimir.' : 'Sube el Excel del año para ver el catálogo.'}</p>
              <button type="button" onClick={() => pintar(c, lineas)} disabled={!lineas.length} className={btn}><RefreshCw size={15} aria-hidden /> Actualizar vista</button>
            </div>
            <iframe ref={marco} title="Vista previa del catálogo" srcDoc={vista} className="h-[78vh] w-full rounded-lg border border-[#e1e7f3] bg-[#d9dad5]" />
          </div>
        </div>
      )}
    </section>
  )
}
