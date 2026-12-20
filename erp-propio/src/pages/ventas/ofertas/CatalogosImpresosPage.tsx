// Catálogos, de dos tipos:
//  · «familia»: se elige una familia y el catálogo sale solo, con los artículos y los precios de la tarifa de hoy.
//  · «excel» (de temporada, como el Escolar): se alimenta de un Excel que gerencia sube cada año (código de venta,
//    descripción y precio), NO de la tarifa. Se sube el Excel, se actualizan los precios y se imprime.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CircleHelp, Copy, ExternalLink, FilePlus2, ImageUp, Printer, RefreshCw, Save, Search, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'
import { leerExcelConLibreria } from '../../../lib/excelGeminiswin'
import { subirFotoWeb, WEB_NUEVA_URL } from '../../../lib/webNueva'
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
  tipo: 'excel' | 'familia'
  familia_codigo: string
  nivel_tarifa: number
  solo_con_foto: boolean
}
interface Guardado { id: number; titulo: string; subtitulo: string | null; archivo: string | null; cargado_en: string | null; tipo: 'excel' | 'familia'; familia_codigo: string | null; portada_url: string | null }
interface Familia { codigo: string; descripcion: string | null }
interface Tarifa { nivel: number; nombre: string }

const NUEVO: Catalogo = { id: null, titulo: '', subtitulo: '', llamada: '', valida_hasta: '', por_fila: 4, portada_url: '', archivo: null, cargado_en: null, tipo: 'excel', familia_codigo: '', nivel_tarifa: 1, solo_con_foto: true }
const TOPE_FAMILIA = 1500
const euros = (v: number | null | undefined) => (v == null ? '—' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €')
const fecha = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '')
const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Catálogo de una familia',
    pasos: [
      'Pulsa «Nuevo de una familia».',
      'Marca las familias que quieras (una o varias). Salen las grandes; para afinar, marca «Ver también las subfamilias» o escribe parte del nombre o del código. Al lado de cada una pone cuántos artículos tiene.',
      'Marcar una familia grande ya incluye todas sus subfamilias. Un catálogo lleva como mucho 1.500 artículos.',
      'Elige la tarifa de la que salen los precios y ponle título.',
      'Pulsa «Guardar»: el catálogo se hace solo, con los artículos activos de esa familia ordenados por subfamilia.',
      'Pulsa «Imprimir / guardar PDF». En la ventana de imprimir: tamaño A4, márgenes «Ninguno» y «Gráficos de fondo» marcado.',
    ],
    notas: [
      'Los precios y los artículos se leen de nuevo cada vez que abres el catálogo: siempre salen los de hoy, sin tocar nada.',
      '«Solo artículos con foto» viene marcado para que no salgan casillas vacías. Desmárcalo si quieres todos.',
      `No salen los artículos dados de baja ni los que no tienen precio. Si la familia tiene más de ${TOPE_FAMILIA.toLocaleString('es-ES')} artículos, elige una subfamilia.`,
    ],
  },
  {
    titulo: 'Catálogo de temporada (el Escolar)',
    pasos: [
      'Abre el catálogo (o pulsa «Nuevo de temporada» y ponle título).',
      'Pulsa «Subir Excel del año» y elige el Excel de GeminisWin. Tiene que llevar tres columnas: cod_venta, descrip y Precio.',
      'El catálogo se rehace entero con los artículos y precios de ese Excel, en el mismo orden en que vienen.',
      'Revisa los avisos: artículos sin foto, dados de baja o que no se han encontrado.',
      'Pulsa «Imprimir / guardar PDF».',
    ],
    notas: [
      'Los precios son los del Excel, no los de la tarifa del ERP. Para cambiarlos todos, sube un Excel nuevo.',
      'Precio de oferta de un artículo: búscalo abajo y escríbelo. Sale con el precio del Excel tachado y una cinta de «Oferta». Al subir un Excel nuevo se pierden.',
      'El orden es el del Excel. Los títulos de sección salen solos de la primera palabra de cada descripción (Rotuladores, Lápices, Ceras…).',
    ],
  },
  {
    titulo: 'Catálogos en PDF (los ya maquetados)',
    pasos: [
      'Están arriba del todo, cada uno con su portada.',
      'Pulsa «Abrir PDF»: se abre en otra pestaña y desde ahí lo descargas o lo imprimes.',
      'Pulsa «Copiar enlace» para pegarlo en un correo o en un WhatsApp.',
      'Si uno se ha quedado viejo, pulsa «Quitar»: deja de salir aquí y en la web nueva. No se borra; se vuelve a poner en Web nueva → Contenidos.',
    ],
    notas: [
      'Son los mismos que salen en la web nueva. Para añadir, quitar o cambiar uno: Web nueva → Contenidos, tipo «Catálogo (PDF)».',
      'Sus precios no se cambian aquí: vienen de la tarifa del proveedor. Cuando cambie una tarifa, se rehace el PDF y se sustituye.',
    ],
  },
  {
    titulo: 'Lo que puedes cambiar en los dos',
    notas: [
      'Título, temporada, llamada a la acción («Haz tu pedido por WhatsApp») y fecha hasta la que vale. Pulsa «Guardar» al terminar.',
      'La portada: «Subir portada» pone tu imagen a página completa (mejor una imagen A4 vertical). Si la quitas, sale la portada verde del ERP.',
      'Artículos por fila: 4 es lo normal. Con 3 salen más grandes y más páginas; con 5, más pequeños y menos páginas.',
      'Las fotos son las que cada artículo tiene en el ERP. El que no tiene sale con el trébol en lugar de la foto.',
      'Con muchas páginas, la vista previa tarda unos segundos en cargar todas las fotos. Espera a que termine antes de imprimir.',
    ],
  },
]

interface CatalogoPdf { id: number; titulo: string; subtitulo: string | null; imagen_url: string | null; enlace_url: string; actualizado_en: string | null }
/** Las rutas de web_bloque son relativas al sitio de la web nueva. */
const urlWeb = (ruta: string | null) => (!ruta ? '' : /^https?:\/\//.test(ruta) ? ruta : `${WEB_NUEVA_URL}/${ruta.replace(/^\//, '')}`)

export function CatalogosImpresosPage() {
  const [lista, setLista] = useState<Guardado[]>([])
  const [familias, setFamilias] = useState<Familia[]>([])
  const [tarifas, setTarifas] = useState<Tarifa[]>([])
  const [buscaFamilia, setBuscaFamilia] = useState('')
  const [verSub, setVerSub] = useState(false)
  const [conteo, setConteo] = useState<{ familia: string; articulos: number; con_foto: number }[]>([])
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
  const [pdfs, setPdfs] = useState<CatalogoPdf[]>([])
  const [copiado, setCopiado] = useState<number | null>(null)
  useEffect(() => {
    let vivo = true
    void supabase.from('web_bloque').select('id,titulo,subtitulo,imagen_url,enlace_url,actualizado_en').eq('tipo', 'catalogo').eq('publicado', true).order('orden')
      .then(({ data }) => { if (vivo) setPdfs(((data ?? []) as CatalogoPdf[]).filter((x) => x.enlace_url)) })
    return () => { vivo = false }
  }, [])
  const copiarEnlace = async (x: CatalogoPdf) => {
    try {
      await navigator.clipboard.writeText(urlWeb(x.enlace_url))
      setCopiado(x.id)
      window.setTimeout(() => setCopiado((v) => (v === x.id ? null : v)), 2500)
    } catch {
      setError('No se pudo copiar el enlace. Abre el PDF y copia la dirección de la barra del navegador.')
    }
  }
  // Quitar un PDF viejo: se despublica (no se borra), así que deja de salir aquí y en la web nueva y se puede volver a poner.
  const quitarPdf = async (x: CatalogoPdf) => {
    if (!window.confirm(`¿Quitar «${x.titulo}»?\n\nDeja de salir aquí y en la web nueva. No se borra: se puede volver a poner en Web nueva → Contenidos.`)) return
    const { data, error: e } = await supabase.from('web_bloque').update({ publicado: false }).eq('id', x.id).select('id')
    if (e || !data?.length) return setError(`No se pudo quitar: ${e?.message ?? 'tu usuario no tiene permiso para cambiar los contenidos de la web. Pídeselo a gerencia.'}`)
    setPdfs((v) => v.filter((y) => y.id !== x.id))
    setAviso(`«${x.titulo}» quitado. Para volver a ponerlo: Web nueva → Contenidos.`)
  }
  const borrarGuardado = async (g: Guardado) => {
    if (!window.confirm(`¿Borrar el catálogo «${g.titulo}» con todos sus artículos? No se puede deshacer.`)) return
    const { error: e } = await supabase.from('catalogo_impreso').delete().eq('id', g.id)
    if (e) return setError(`No se pudo borrar: ${e.message}`)
    setAviso('Catálogo borrado.')
    await cargarLista()
  }
  const excel = useRef<HTMLInputElement>(null)
  const portada = useRef<HTMLInputElement>(null)

  const cargarLista = useCallback(async () => {
    const { data, error: e } = await supabase.from('catalogo_impreso').select('id,titulo,subtitulo,archivo,cargado_en,tipo,familia_codigo,portada_url').order('actualizado_en', { ascending: false })
    if (e) return setError(`No se pudo leer la lista de catálogos: ${e.message}`)
    setLista((data ?? []) as Guardado[])
  }, [])

  useEffect(() => {
    void cargarLista()
    void supabase.rpc('fn_oferta_contacto').then(({ data }) => setContacto((data ?? {}) as ContactoOferta))
    void supabase.from('familia').select('codigo,descripcion').order('codigo').limit(3000).then(({ data }) => setFamilias((data ?? []) as Familia[]))
    void supabase.rpc('fn_catalogo_familias_conteo').then(({ data }) => setConteo((data ?? []) as { familia: string; articulos: number; con_foto: number }[]))
    void supabase.from('nivel_tarifa').select('nivel,nombre').order('nivel').then(({ data }) => setTarifas((data ?? []) as Tarifa[]))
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
    const cat: Catalogo = { id: data.id, titulo: data.titulo ?? '', subtitulo: data.subtitulo ?? '', llamada: data.llamada ?? '', valida_hasta: data.valida_hasta ?? '', por_fila: data.por_fila ?? 4, portada_url: data.portada_url ?? '', archivo: data.archivo, cargado_en: data.cargado_en, tipo: data.tipo === 'familia' ? 'familia' : 'excel', familia_codigo: data.familia_codigo ?? '', nivel_tarifa: data.nivel_tarifa ?? 1, solo_con_foto: data.solo_con_foto ?? true }
    const ls = await traerLineas(id)
    setC(cat); setLineas(ls); setSucio(false); setFiltro(''); setSoloAvisos(''); setBuscaFamilia(''); setOcupado(false)
    pintar(cat, ls)
  }

  function nuevo(tipo: 'excel' | 'familia') {
    if (!cerrarSiProcede()) return
    setBuscaFamilia('')
    setC({ ...NUEVO, tipo }); setLineas([]); setVista(''); setSucio(false); setError(null); setAviso(null)
  }

  async function guardar(): Promise<number | null> {
    if (!c) return null
    setError(null); setAviso(null)
    if (!c.titulo.trim()) { setError('Ponle un título al catálogo antes de guardarlo (por ejemplo, «Catálogo Escolar»).'); return null }
    if (c.tipo === 'familia' && !c.familia_codigo) { setError('Marca al menos una familia para el catálogo.'); return null }
    setOcupado(true)
    const fila = { tipo: c.tipo, familia_codigo: c.tipo === 'familia' ? c.familia_codigo : null, nivel_tarifa: c.nivel_tarifa, solo_con_foto: c.solo_con_foto, titulo: c.titulo.trim(), subtitulo: c.subtitulo.trim() || null, llamada: c.llamada.trim() || null, valida_hasta: c.valida_hasta || null, por_fila: c.por_fila, portada_url: c.portada_url || null, actualizado_en: new Date().toISOString() }
    const r = c.id == null
      ? await supabase.from('catalogo_impreso').insert(fila).select('id').single()
      : await supabase.from('catalogo_impreso').update(fila).eq('id', c.id).select('id').single()
    setOcupado(false)
    if (r.error || !r.data) { setError(`No se pudo guardar: ${r.error?.message ?? 'sin respuesta'}. Si dice que no tienes permiso, pídele a gerencia el permiso «Catálogos impresos».`); return null }
    const cat = { ...c, id: r.data.id as number }
    let ls = lineas
    if (cat.tipo === 'familia') {
      ls = await traerLineas(cat.id)
      setLineas(ls)
    }
    setC(cat); setSucio(false)
    setAviso(cat.tipo !== 'familia' ? 'Catálogo guardado.'
      : ls.length === 0 ? 'Catálogo guardado, pero esa familia no tiene artículos activos con precio' + (cat.solo_con_foto ? ' y foto. Prueba a desmarcar «Solo artículos con foto».' : '.')
      : ls.length >= TOPE_FAMILIA ? `Catálogo guardado con los primeros ${TOPE_FAMILIA.toLocaleString('es-ES')} artículos: la familia tiene más. Elige una subfamilia para que salgan todos.`
      : `Catálogo guardado: ${ls.length} artículos de la familia, con los precios de hoy.`)
    pintar(cat, ls)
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
    if (!lineas.length) return setError(c?.tipo === 'familia' ? 'El catálogo no tiene artículos. Elige la familia y pulsa «Guardar».' : 'El catálogo no tiene artículos. Sube primero el Excel del año.')
    if (sucio && !window.confirm('Hay cambios sin guardar y la vista previa puede no estar al día. ¿Imprimir igualmente?')) return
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

  // Un catálogo puede llevar varias familias: se guardan en familia_codigo separadas por comas. Cada una cubre sus subfamilias.
  const elegidas = useMemo(() => (c?.familia_codigo ?? '').split(',').map((x) => x.trim()).filter(Boolean), [c?.familia_codigo])
  const nombreFamilia = useCallback((codigos: string | null) => {
    const l = (codigos ?? '').split(',').map((x) => x.trim()).filter(Boolean)
    const n = l.map((cod) => { const f = familias.find((x) => x.codigo === cod); return f ? nombreBonito(f.descripcion ?? '') || cod : cod })
    return n.length > 3 ? `${n.slice(0, 3).join(', ')} y ${n.length - 3} más` : n.join(', ')
  }, [familias])
  // Artículos vendibles de cada familia contando sus subfamilias (y cuántos de ellos tienen foto).
  const cuenta = useMemo(() => {
    const m = new Map<string, { n: number; foto: number }>()
    for (const f of familias) {
      let n = 0, foto = 0
      for (const x of conteo) if (x.familia.startsWith(f.codigo)) { n += x.articulos; foto += x.con_foto }
      m.set(f.codigo, { n, foto })
    }
    return m
  }, [familias, conteo])
  const numArt = useCallback((cod: string) => { const x = cuenta.get(cod); return !x ? 0 : c?.solo_con_foto ? x.foto : x.n }, [cuenta, c?.solo_con_foto])
  const familiasVisibles = useMemo(() => {
    const t = sinTildes(buscaFamilia.trim())
    return familias.filter((f) =>
      elegidas.includes(f.codigo) ||
      ((!conteo.length || (cuenta.get(f.codigo)?.n ?? 0) > 0) &&
        (t === '' ? verSub || f.codigo.length <= 4 : f.codigo.startsWith(t) || sinTildes(f.descripcion ?? '').includes(t))))
  }, [familias, buscaFamilia, elegidas, verSub, cuenta, conteo.length])
  // Marcar una familia quita de la lista sus subfamilias (ya van dentro); una subfamilia de una ya marcada no se puede desmarcar sola.
  const cubierta = (cod: string) => elegidas.some((e) => e !== cod && cod.startsWith(e))
  const marcarFamilia = (cod: string, on: boolean) => {
    if (!c) return
    const l = on ? [...elegidas.filter((e) => !e.startsWith(cod)), cod] : elegidas.filter((e) => e !== cod)
    l.sort()
    const primera = familias.find((f) => f.codigo === l[0])
    cambiar({ familia_codigo: l.join(','), ...(c.titulo.trim() || !primera ? {} : { titulo: nombreBonito(primera.descripcion ?? '') }) })
  }
  const totalElegido = useMemo(() => elegidas.reduce((t, e) => t + numArt(e), 0), [elegidas, numArt])
  const esFamilia = c?.tipo === 'familia'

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
    <section className="flex flex-col gap-4">
      <div className={`${caja} flex flex-wrap items-end justify-between gap-3`}>
        <div>
          <h2 className="text-[17px] font-bold">Catálogos</h2>
          <p className="max-w-[720px] text-[14px] text-[#5b6680]">De una familia: la eliges y sale solo con los precios de la tarifa. De temporada (como el Escolar): subes el Excel del año y se imprime.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => nuevo('familia')} className={btnAzul}><FilePlus2 size={15} aria-hidden /> Nuevo de una familia</button>
          <button type="button" onClick={() => nuevo('excel')} className={btnAzul}><Upload size={15} aria-hidden /> Nuevo de temporada (Excel)</button>
          <button type="button" onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} className={btn}><CircleHelp size={15} aria-hidden /> Operativa</button>
        </div>
      </div>

      {ayuda && <div className={caja}><GwOperativa bloques={OPERATIVA} /></div>}
      {error && <p role="alert" className="rounded-xl border border-[#f3c2c2] bg-[#fdf0f0] px-4 py-2 text-[14px] text-[#9b1c1c]">{error}</p>}
      {aviso && <p role="status" className="rounded-xl border border-[#bfe3c6] bg-[#eefaf0] px-4 py-2 text-[14px] text-[#1f6b33]">{aviso}</p>}

      {!c && pdfs.length > 0 && (
        <div className={caja}>
          <h3 className="text-[15px] font-bold">Catálogos en PDF</h3>
          <p className="mb-3 text-[14px] text-[#5b6680]">Ya maquetados, listos para descargar, imprimir o mandar el enlace.</p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {pdfs.map((x) => (
              <li key={x.id} className="flex flex-col overflow-hidden rounded-xl border border-[#d5dcec] bg-white">
                <a href={urlWeb(x.enlace_url)} target="_blank" rel="noreferrer" className="block bg-[#f1f5fd]" aria-label={`Abrir el PDF de ${x.titulo}`}>
                  {x.imagen_url ? <img src={urlWeb(x.imagen_url)} alt="" loading="lazy" className="aspect-[210/297] w-full object-cover" /> : <div className="aspect-[210/297] w-full" />}
                </a>
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <p className="text-[14px] font-semibold leading-snug">{x.titulo}</p>
                  <p className="text-[12.5px] text-[#5b6680]">Puesto el {fecha(x.actualizado_en)}</p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <a href={urlWeb(x.enlace_url)} target="_blank" rel="noreferrer" className={btnAzul}><ExternalLink size={15} aria-hidden /> Abrir PDF</a>
                    <button type="button" onClick={() => void copiarEnlace(x)} className={btn}><Copy size={15} aria-hidden /> {copiado === x.id ? 'Copiado' : 'Copiar enlace'}</button>
                    <button type="button" onClick={() => void quitarPdf(x)} className={`${btn} text-[#9b1c1c]`}><Trash2 size={15} aria-hidden /> Quitar</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!c && (
        <div className={caja}>
          <h3 className="mb-2 text-[15px] font-bold">Catálogos guardados</h3>
          {lista.length === 0 ? (
            <p className="text-[14px] text-[#5b6680]">Todavía no hay ninguno. Pulsa «Nuevo de una familia» o «Nuevo de temporada (Excel)».</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {lista.map((g) => (
                <li key={g.id} className="flex flex-col overflow-hidden rounded-xl border border-[#d5dcec] bg-white">
                  <button type="button" disabled={ocupado} onClick={() => void abrir(g.id)} className="block bg-[#e9f3ea]" aria-label={`Abrir el catálogo ${g.titulo}`}>
                    {g.portada_url ? (
                      <img src={g.portada_url.startsWith('/') ? base + g.portada_url : g.portada_url} alt="" loading="lazy" className="aspect-[210/297] w-full object-cover" />
                    ) : (
                      <div className="flex aspect-[210/297] w-full items-center justify-center bg-[#1f6b33] p-4 text-center text-[17px] font-bold text-white">{g.titulo}</div>
                    )}
                  </button>
                  <div className="flex flex-1 flex-col gap-2 p-3">
                    <p className="text-[14px] font-semibold leading-snug">{g.titulo}{g.subtitulo ? ` · ${g.subtitulo}` : ''}</p>
                    <p className="text-[12.5px] text-[#5b6680]">{g.tipo === 'familia' ? `De la familia ${nombreFamilia(g.familia_codigo)} · precios de la tarifa de hoy` : g.archivo ? `De temporada · Excel «${g.archivo}», subido el ${fecha(g.cargado_en)}` : 'De temporada · sin Excel todavía'}</p>
                    <div className="mt-auto flex flex-wrap gap-2">
                      <button type="button" disabled={ocupado} onClick={() => void abrir(g.id)} className={btnAzul}>Abrir</button>
                      <button type="button" disabled={ocupado} onClick={() => void borrarGuardado(g)} className={`${btn} text-[#9b1c1c]`}><Trash2 size={15} aria-hidden /> Borrar</button>
                    </div>
                  </div>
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
              <p className="text-[14px] font-semibold md:col-span-4">{esFamilia ? 'Catálogo de una familia: los artículos y los precios salen solos de la tarifa.' : 'Catálogo de temporada: los artículos y los precios salen del Excel que subas.'}</p>
              {esFamilia && (
                <>
                  <div className="flex flex-col gap-2 md:col-span-4">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className={rotulo}>Familias * (marca las que quieras)</span><input value={buscaFamilia} onChange={(e) => setBuscaFamilia(e.target.value)} placeholder="Buscar: archivo, 05, rotuladores…" className={campo} /></label>
                      <label className="flex h-10 items-center gap-2 text-[14px]"><input type="checkbox" checked={verSub} onChange={(e) => setVerSub(e.target.checked)} className="h-5 w-5" /> Ver también las subfamilias</label>
                    </div>
                    <ul className="max-h-[280px] overflow-y-auto rounded-lg border border-[#d6deec]" aria-label="Familias">
                      {familiasVisibles.map((f) => {
                        const dentro = cubierta(f.codigo)
                        return (
                          <li key={f.codigo} className="border-b border-[#edf1f8] last:border-0">
                            <label className={`flex min-h-[40px] cursor-pointer items-center gap-2 py-1 pr-3 text-[14px] hover:bg-[#f6f8fd] ${f.codigo.length <= 2 ? 'font-bold' : ''}`} style={{ paddingLeft: 10 + (f.codigo.length - 2) * 9 }}>
                              <input type="checkbox" className="h-5 w-5 flex-none" checked={dentro || elegidas.includes(f.codigo)} disabled={dentro} onChange={(e) => marcarFamilia(f.codigo, e.target.checked)} />
                              <span className="min-w-0 flex-1">{nombreBonito((f.descripcion ?? '').replace(/^[-<>{}\s]+|[<>\s]+$/g, '')) || f.codigo} <span className="font-normal text-[#8a93a8]">{f.codigo}</span></span>
                              <span className="flex-none tabular-nums text-[#5b6680]">{numArt(f.codigo).toLocaleString('es-ES')} art.</span>
                            </label>
                          </li>
                        )
                      })}
                      {familiasVisibles.length === 0 && <li className="px-3 py-2 text-[14px] text-[#5b6680]">Ninguna familia con ese nombre o código.</li>}
                    </ul>
                    <p className="text-[13px] text-[#5b6680]">
                      {elegidas.length ? `Marcadas: ${nombreFamilia(c.familia_codigo)} · ${totalElegido.toLocaleString('es-ES')} artículos${c.solo_con_foto ? ' con foto' : ''}.` : 'Todavía no has marcado ninguna.'}
                      {totalElegido > 1500 && <b className="text-[#9b1c1c]"> Un catálogo lleva como mucho 1.500 artículos: marca menos familias.</b>}
                    </p>
                  </div>
                  <label className="flex flex-col gap-1 md:col-span-2"><span className={rotulo}>Tarifa de los precios (sin IGIC)</span>
                    <select value={c.nivel_tarifa} onChange={(e) => cambiar({ nivel_tarifa: Number(e.target.value) })} className={campo}>
                      {tarifas.map((t) => <option key={t.nivel} value={t.nivel}>{t.nivel} · {t.nombre}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-[14px] md:col-span-2 md:pt-6"><input type="checkbox" checked={c.solo_con_foto} onChange={(e) => cambiar({ solo_con_foto: e.target.checked })} className="h-5 w-5" /> Solo artículos con foto</label>
                </>
              )}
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
                <button type="button" onClick={() => void guardar()} disabled={ocupado} className={btnAzul}><Save size={15} aria-hidden /> {esFamilia ? 'Guardar y hacer el catálogo' : 'Guardar'}</button>
                {!esFamilia && <button type="button" onClick={() => excel.current?.click()} disabled={ocupado} className={btn}><Upload size={15} aria-hidden /> {ocupado ? 'Trabajando…' : 'Subir Excel del año'}</button>}
                <input ref={excel} type="file" accept=".xls,.xlsx" className="hidden" onChange={(e) => void subirExcel(e.target.files?.[0])} />
                <button type="button" onClick={() => portada.current?.click()} disabled={ocupado} className={btn}><ImageUp size={15} aria-hidden /> Subir portada</button>
                <input ref={portada} type="file" accept="image/*" className="hidden" onChange={(e) => void subirPortada(e.target.files?.[0])} />
                {c.portada_url && <button type="button" onClick={() => cambiar({ portada_url: '' })} className={btn}>Quitar portada</button>}
                <button type="button" onClick={imprimir} className={btn}><Printer size={15} aria-hidden /> Imprimir / guardar PDF</button>
                <button type="button" onClick={() => { if (cerrarSiProcede()) { setC(null); setSucio(false) } }} className={btn}>Volver a la lista</button>
                {c.id != null && <button type="button" onClick={() => void borrar()} className={`${btn} text-[#9b1c1c]`}><Trash2 size={15} aria-hidden /> Borrar</button>}
              </div>
              <p className="text-[13px] text-[#5b6680] md:col-span-4">
                {esFamilia ? (c.familia_codigo ? `Familia ${nombreFamilia(c.familia_codigo)}. Precios de la tarifa, leídos al abrir o guardar.` : 'Todavía no has elegido familia.') : c.archivo ? `Precios del Excel «${c.archivo}», subido el ${fecha(c.cargado_en)}.` : 'Todavía no se ha subido ningún Excel.'}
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
                    <span className={rotulo}>{esFamilia ? 'Buscar un artículo del catálogo (código o nombre)' : 'Buscar un artículo del catálogo (código o nombre) para ponerle precio de oferta'}</span>
                    <span className="relative"><Search size={15} aria-hidden className="absolute left-2.5 top-3 text-[#8a94ab]" /><input value={filtro} onChange={(e) => setFiltro(e.target.value)} className={`${campo} w-full pl-8`} /></span>
                  </label>
                  <button type="button" onClick={() => setSoloAvisos('')} className={chip(soloAvisos === '')}>Todos</button>
                  <button type="button" onClick={() => setSoloAvisos('sinfoto')} className={chip(soloAvisos === 'sinfoto')}>Sin foto ({resumen.sinFoto})</button>
                  {!esFamilia && <button type="button" onClick={() => setSoloAvisos('baja')} className={chip(soloAvisos === 'baja')}>De baja ({resumen.baja + resumen.perdidos})</button>}
                  {!esFamilia && <button type="button" onClick={() => setSoloAvisos('oferta')} className={chip(soloAvisos === 'oferta')}>En oferta ({resumen.oferta})</button>}
                </div>
                <div className="mt-3 max-h-[46vh] overflow-auto">
                  <table className="w-full min-w-[560px] text-[14px]">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-left text-[12px] text-[#5b6680]">
                        <th className="py-1 pr-2 font-semibold">Artículo</th>
                        <th className="py-1 pr-2 text-right font-semibold">{esFamilia ? 'Precio tarifa' : 'Precio Excel'}</th>
                        {!esFamilia && <th className="py-1 text-right font-semibold">Precio oferta</th>}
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
                          {!esFamilia && <td className="py-1.5 text-right">
                            <input key={`${l.orden}-${l.precio_oferta ?? ''}`} type="number" min="0" step="0.01" defaultValue={l.precio_oferta ?? ''} onBlur={(e) => void precioOferta(l, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} aria-label={`Precio de oferta de ${l.codigo}`} className="h-9 w-[96px] rounded-lg border border-[#d6deec] px-2 text-right" />
                          </td>}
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
              <p className="text-[13px] text-[#5b6680]">{vista ? 'Así queda el catálogo. Espera a que carguen las fotos antes de imprimir.' : esFamilia ? 'Elige la familia y pulsa «Guardar y hacer el catálogo».' : 'Sube el Excel del año para ver el catálogo.'}</p>
              <button type="button" onClick={() => pintar(c, lineas)} disabled={!lineas.length} className={btn}><RefreshCw size={15} aria-hidden /> Actualizar vista</button>
            </div>
            <iframe ref={marco} title="Vista previa del catálogo" srcDoc={vista} className="h-[78vh] w-full rounded-lg border border-[#e1e7f3] bg-[#d9dad5]" />
          </div>
        </div>
      )}
    </section>
  )
}
