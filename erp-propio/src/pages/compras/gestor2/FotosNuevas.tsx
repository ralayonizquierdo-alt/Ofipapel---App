// Gestor de Pedidos 2.0 → «Fotos de artículos nuevos», el sitio del FOTÓGRAFO (Rober, 5/12/2026; migración
// 20261205_agente_fotografo.sql; diseño en erp-propio/docs/AGENTE_FOTOGRAFO.md).
//
// Fase 1: los artículos nuevos de una compra se añaden aquí (proveedor + referencia del proveedor, y EAN si lo hay), se
// sube su foto y se aprueba con un clic. Cuando GeminisWin crea el artículo, el ERP lo empareja solo con su código
// (cron cada 10 minutos). El Fotógrafo busca las fotos solo cuando entra un pedido (Edge Function «fotografo»); en la fase 3 su «mano» las dejará
// en la carpeta del servidor como <código>.jpg. Nada de esta pantalla escribe en GeminisWin.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Camera, Check, CircleHelp, ExternalLink, Plus, RefreshCw, RotateCcw, Search, Upload, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'
import { conFotoDeHoy } from './FotografoMovil'

type Estado = 'sin_foto' | 'revisar' | 'aprobada' | 'emparejada' | 'escrita' | 'descartada' | 'ya_tenia'
const MARCA_GENERICA = /^(VARIAS|VARIASMARCAS|COMPATIBLE|COMPATIBLES|QOFFICE|QCONNECT|ALDEAS)/
const ES_MODELO = /^[A-Za-z]{1,6}-?\d{2,}[A-Za-z0-9-]*$/
/** Fabricante + referencia + descripción limpia, para buscar la foto en Google. */
function textoParaGoogle(marca: string | null, referencia: string | null, descripcion: string | null): string {
  const d = descripcion ?? ''
  // De cada paréntesis se queda el modelo («LC-426XL», «Nº308» → 308) o el color si es una o dos palabras («AZUL»).
  const parentesis = [...d.matchAll(/\(([^)]*)(\)|$)/g)].map((m) => m[1].trim())
  const modelos = parentesis.flatMap((p) => p.split(/[\s,;/]+/)).map((t) => t.replace(/^N[ºo°]\.?/i, '')).filter((t) => ES_MODELO.test(t) || /^\d{3,}[A-Za-z]{0,3}$/.test(t))
  const colores = parentesis.filter((p) => /^[A-Za-zÁÉÍÓÚÑáéíóúñ]{3,}( [A-Za-zÁÉÍÓÚÑáéíóúñ]{3,})?$/.test(p))
  const limpia = d.replace(/\([^)]*(\)|$)/g, ' ').replace(/["«»]/g, ' ').split(/\s+/)
    .filter((t) => t && !/^[-+.,/]+$/.test(t) && !/^\d{1,2}[ªº]?$/.test(t))
  const generica = !marca || MARCA_GENERICA.test(marca.toUpperCase().normalize('NFD').replace(/[^A-Z0-9]/g, ''))
  // Con marca genérica («Compatible») la referencia del distribuidor no la conoce nadie: manda el modelo.
  const ref = generica && modelos.length ? null : referencia
  // Rober, 24/12/2026: «referencia, marca o fabricante y modelo. Esa es una buena búsqueda». El modelo se coge también de
  // la descripción («TWSS-500»), no solo de los paréntesis, y va delante del resto de palabras.
  const enTexto = limpia.filter((t) => ES_MODELO.test(t))
  const todos = [...new Set([...modelos, ...enTexto])].filter((m) => m !== ref)
  return [ref, generica ? null : marca, ...todos, limpia.filter((t) => !enTexto.includes(t)).slice(0, 8).join(' '), ...colores].filter(Boolean).join(' ')
}

interface Fila {
  id: number
  tipo: 'nuevo' | 'sustituir'
  fichero: string | null
  foto_actual_url: string | null
  calidad_actual: string | null
  icecat_buscado_en: string | null
  proveedor_codigo: string | null
  referencia: string | null
  ean: string | null
  descripcion: string | null
  marca: string | null
  estado: Estado
  foto_ruta: string | null
  foto_fuente: string | null
  foto_ancho: number | null
  foto_alto: number | null
  aprobada_por: string | null
  articulo_codigo: string | null
  emparejada_como: string | null
  aviso: string | null
  creado_en: string
  origen: string | null
}
interface Prov { codigo: string; nombre: string }

// Dos pestañas: lo que es trabajo (artículos marcados para la web que necesitan foto) y el historial.
// Lo que todavía no está dado de alta o marcado para la web no sale en ninguna: no es tarea de nadie.
const FILTROS: { id: string; titulo: string; estados: Estado[] }[] = [
  { id: 'pendientes', titulo: 'Pendientes', estados: ['sin_foto', 'revisar', 'descartada'] },
  { id: 'hechas', titulo: 'Hechas', estados: ['aprobada', 'emparejada', 'escrita', 'ya_tenia'] },
]
const ORDEN: Partial<Record<Estado, number>> = { revisar: 0, sin_foto: 1, descartada: 2 }

const ETIQUETA: Record<Estado, { texto: string; clase: string }> = {
  sin_foto: { texto: 'Sin foto', clase: 'bg-[#fbeedd] text-[#7a3e00]' },
  revisar: { texto: 'Para aprobar', clase: 'bg-[#e6eefc] text-[#1d3a8a]' },
  aprobada: { texto: 'Aprobada · esperando código', clase: 'bg-[#e3f4e8] text-[#1e6b35]' },
  emparejada: { texto: 'Con código · va a la carpeta', clase: 'bg-[#e3f4e8] text-[#1e6b35]' },
  escrita: { texto: 'En la carpeta', clase: 'bg-[#e3f4e8] text-[#1e6b35]' },
  descartada: { texto: 'Descartada', clase: 'bg-[#eef1f6] text-[#5b6680]' },
  ya_tenia: { texto: 'Ya tenía foto', clase: 'bg-[#eef1f6] text-[#5b6680]' },
}

const OPERATIVA: BloqueOperativa[] = [
  {
    titulo: 'Fotos de artículos nuevos (el Fotógrafo)',
    pasos: [
      'El Fotógrafo trabaja solo, pero solo busca la foto de un artículo nuevo cuando ya está dado de alta (tiene código) y está marcado para la web; así no se buscan fotos de artículos que no van a la web. Mientras tanto no sale en ninguna pestaña ni cuenta como pendiente; aparece solo en «Pendientes» en cuanto se marca para la web en GeminisWin. Los que se añaden aquí a mano se buscan siempre. No hay que pulsar nada. Por cada artículo sin foto busca 1) en Icecat por el código de barras del fabricante, 2) si no está, en Google (Lens o Imágenes) y 3) si tampoco sale, deja el aviso «buscarla a mano» con los enlaces de «Lens» y «Google Imágenes».',
      'Cada foto encontrada la mira la IA: que sea el mismo artículo y una foto limpia de producto de al menos 600 px. Si está bien, la aprueba él; si duda, queda en «Pendientes», arriba del todo, con el motivo.',
      'Los artículos que solo vienen del desglose de un expositor no salen aquí mientras no estén dados de alta y marcados para la web (puede que ese expositor no se compre): su foto se ve en la pestaña «Expositores», artículo por artículo. En cuanto se dan de alta y se marcan para la web, entran aquí como cualquier otro. Escribiendo su código en «Buscar» sí aparecen.',
      'Los artículos nuevos le llegan solos de los pedidos a proveedor (las líneas sin dar de alta). El Excel para GeminisWin trae una hoja aparte, «INFORME», con qué fotos están listas y cuáles faltan.',
      '«Añadir artículo nuevo» (solo si no viene en un pedido): elige el proveedor y escribe su referencia (la del proveedor, la que lleva la importación). El EAN, el nombre y la marca ayudan a encontrar la foto, pero no son obligatorios. Si el artículo ya existe en GeminisWin con foto, no se añade.',
      'En «Pendientes»: «Aprobar» si la foto es buena, «Descartar» si no sirve (el Fotógrafo busca otra él solo, una vez y sin repetir la descartada; esa nunca se aprueba sola; si también se descarta, sigue en «Pendientes» para buscarla a mano con los enlaces), o «Subir foto» con una mejor (JPG, PNG o WebP; mismo producto, 600 px o más, fondo blanco).',
      'Para cambiar la foto de un artículo concreto: escribe su código en «Buscar» (busca en todas las pestañas) o, desde la ficha del artículo, pestaña de la imagen, pulsa la carpeta amarilla: te trae aquí con el artículo ya buscado. Luego «Subir foto» (o, en el ordenador, arrastra la foto desde la carpeta y suéltala encima de la tarjeta) y «Aprobar». No hace falta ajustarla: la «mano» la encuadra sola (cuadrado blanco de 800 px con margen) al dejarla en la carpeta de imágenes del servidor.',
      'Las aprobadas esperan el código: cuando se crea el pedido en GeminisWin, nace el artículo, el espejo lo trae y el ERP lo empareja solo por el proveedor y su referencia (o por el EAN). Si hay varios artículos con la misma referencia, sale un aviso: escribe el código bueno en «Elegir artículo».',
    ],
  },
  {
    titulo: 'Fotos malas de la web (etiqueta «Sustituir»)',
    pasos: [
      'En «Pendientes», con la etiqueta «Sustituir», están las fotos malas de artículos que ya salen en la web (las del Excel de Lens). El Fotógrafo las busca igual, solo (en Google, con Lens a partir de la foto de ahora), y la IA compara la nueva con la de ahora.',
      'Cada ficha enseña la foto de ahora y la nueva, una al lado de la otra. Si sale el aviso «Icecat dice que este código de barras es de otra marca», la foto es de otro producto: revisa el código de barras en GeminisWin.',
    ],
    notas: [
      'La foto de ahora nunca se borra: al cambiarla se guarda como «.anterior». Hasta que el programa del Fotógrafo esté instalado en el PC de Mónica, las aprobadas esperan en «Hechas».',
    ],
  },
  {
    titulo: 'Bueno es saber',
    notas: [
      'Google se consulta con SerpApi (plan gratuito): como mucho 200 búsquedas al mes. Si se acaban, lo que falte sigue el mes siguiente.',
      'Las fotos de galería (las de una subcarpeta, como 101777/foto2.jpg) no se buscan solas: se dejan con los enlaces.',
      'Queda constancia de cada foto: de dónde salió (Icecat, Google o subida a mano), quién la aprobó (el Fotógrafo o una persona) y con qué código se emparejó.',
    ],
  },
]

const fecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

function medidas(f: File): Promise<{ ancho: number; alto: number } | null> {
  return new Promise((ok) => {
    const url = URL.createObjectURL(f)
    const img = new Image()
    img.onload = () => { ok({ ancho: img.naturalWidth, alto: img.naturalHeight }); URL.revokeObjectURL(url) }
    img.onerror = () => { ok(null); URL.revokeObjectURL(url) }
    img.src = url
  })
}

export function FotosNuevas({ articuloInicial }: { articuloInicial?: string | null } = {}) {
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [espera, setEspera] = useState<Record<number, string>>({})
  const [provs, setProvs] = useState<Prov[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [filtro, setFiltro] = useState('pendientes')
  const [q, setQ] = useState(articuloInicial ?? '')
  const [encima, setEncima] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [alta, setAlta] = useState(false)
  const [form, setForm] = useState({ proveedor: '', referencia: '', ean: '', descripcion: '', marca: '' })

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('foto_articulo_nuevo')
      .select('id, tipo, fichero, foto_actual_url, calidad_actual, icecat_buscado_en, proveedor_codigo, referencia, ean, descripcion, marca, estado, foto_ruta, foto_fuente, foto_ancho, foto_alto, aprobada_por, articulo_codigo, emparejada_como, aviso, creado_en, origen')
      .order('creado_en', { ascending: false })
      .limit(1000)
    if (e) return setError(e.message)
    const { data: esp } = await supabase.rpc('fn_fotografo_en_espera')
    setEspera(Object.fromEntries(((esp ?? []) as { id: number; motivo: string }[]).map((x) => [x.id, x.motivo])))
    const fs = await conFotoDeHoy((data ?? []) as Fila[])
    setFilas(fs)
    void cargarRefs(fs)
    const rutas = fs.map((f) => f.foto_ruta).filter((r): r is string => !!r)
    if (rutas.length) {
      const { data: firmadas } = await supabase.storage.from('fotografo').createSignedUrls(rutas, 3600)
      const m: Record<string, string> = {}
      for (const s of firmadas ?? []) if (s.path && s.signedUrl) m[s.path] = s.signedUrl
      setUrls(m)
    }
  }, [])

  useEffect(() => {
    supabase.from('proveedor').select('codigo, nombre').order('nombre').limit(2000).then(({ data }) => setProvs((data ?? []) as Prov[]))
    void cargar()
  }, [cargar])

  const nombre = (c: string) => provs.find((p) => p.codigo === c)?.nombre ?? c
  const entra = (x: (typeof FILTROS)[number], f: Fila) => x.estados.includes(f.estado) && !(f.id in espera)
  const cuenta = useMemo(() => Object.fromEntries(FILTROS.map((x) => [x.id, (filas ?? []).filter((f) => entra(x, f)).length])), [filas, espera])
  // Con algo escrito en «Buscar» se busca en TODAS las pestañas (código, descripción, referencia o código de barras).
  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return (filas ?? []).filter((f) => entra(FILTROS.find((x) => x.id === filtro)!, f)).sort((a, b) => (ORDEN[a.estado] ?? 9) - (ORDEN[b.estado] ?? 9))
    return (filas ?? []).filter((f) => [f.articulo_codigo, f.descripcion, f.referencia, f.ean].some((v) => (v ?? '').toLowerCase().includes(t)))
  }, [filas, filtro, q, espera])

  async function anadir(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setAviso(null)
    const { data, error: er } = await supabase.rpc('fn_fotografo_anadir', {
      p_proveedor: form.proveedor, p_referencia: form.referencia, p_ean: form.ean || null,
      p_descripcion: form.descripcion || null, p_marca: form.marca || null, p_origen: 'manual',
    })
    if (er) return setError(er.message)
    const r = data as { ok: boolean; motivo?: string; articulo?: string }
    if (!r.ok) return setAviso(`Ese artículo ya existe en GeminisWin con foto (código ${r.articulo}): el Fotógrafo no la cambia.`)
    setAviso(`Añadido: ${form.referencia}. Ahora sube su foto.`)
    setForm({ ...form, referencia: '', ean: '', descripcion: '', marca: '' })
    setFiltro('pendientes')
    await cargar()
  }

  async function subir(f: Fila, file: File | undefined) {
    if (!file) return
    setError(null)
    setOcupado(f.id)
    try {
      const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace('jpeg', 'jpg')
      if (!['jpg', 'png', 'webp'].includes(ext)) throw new Error('La foto tiene que ser JPG, PNG o WebP.')
      const m = await medidas(file)
      if (!m) throw new Error('No se puede leer esa imagen.')
      const ruta = `${f.id}/${Date.now()}.${ext}`
      const { error: eu } = await supabase.storage.from('fotografo').upload(ruta, file, { contentType: file.type || 'image/jpeg' })
      if (eu) throw new Error(eu.message)
      const { error: ef } = await supabase.rpc('fn_fotografo_foto', { p_id: f.id, p_ruta: ruta, p_fuente: 'manual', p_origen_url: null, p_ancho: m.ancho, p_alto: m.alto, p_revision: null })
      if (ef) throw new Error(ef.message)
      setAviso(m.ancho < 600 || m.alto < 600 ? `Foto subida, pero es pequeña (${m.ancho} × ${m.alto} px): mejor una de 600 px o más.` : 'Foto subida. Revísala y pulsa «Aprobar».')
      await cargar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la foto.')
    } finally {
      setOcupado(null)
    }
  }

  async function decidir(f: Fila, accion: 'aprobar' | 'descartar' | 'reabrir' | 'articulo', articulo?: string) {
    setError(null)
    setOcupado(f.id)
    const { error: e } = await supabase.rpc('fn_fotografo_decidir', { p_id: f.id, p_accion: accion, p_articulo: articulo ?? null, p_ruta: accion === 'aprobar' || accion === 'descartar' ? f.foto_ruta : null })
    setOcupado(null)
    if (e) return setError(e.message)
    await cargar()
  }

  async function emparejarAhora() {
    setError(null)
    const { data, error: e } = await supabase.rpc('fn_fotografo_emparejar', { p_id: null })
    if (e) return setError(e.message)
    setAviso(Number(data) ? `${data} emparejados con su código.` : 'Ninguno nuevo: GeminisWin todavía no ha creado esos artículos.')
    await cargar()
  }

  // Marca + referencia y, detrás, solo tres palabras limpias de la descripción (Rober, 21/12/2026): con la descripción entera
  // de GeminisWin (abreviaturas, paréntesis) Google se pierde. Sin referencia, la descripción limpia.
  const [refs, setRefs] = useState<Record<string, string>>({})
  async function cargarRefs(fs: Fila[]) {
    const cods = [...new Set(fs.filter((x) => !x.referencia && x.articulo_codigo && ['sin_foto', 'revisar'].includes(x.estado)).map((x) => x.articulo_codigo as string))]
    const votos: Record<string, Record<string, number>> = {}
    for (let i = 0; i < cods.length; i += 150) {
      const { data } = await supabase.from('articulo_proveedor').select('articulo_codigo, codigo_compra').in('articulo_codigo', cods.slice(i, i + 150))
      for (const x of (data ?? []) as { articulo_codigo: string; codigo_compra: string | null }[]) {
        const c = (x.codigo_compra ?? '').trim()
        if (!c || /^\d{12,14}$/.test(c)) continue
        ;(votos[x.articulo_codigo] ??= {})[c] = (votos[x.articulo_codigo][c] ?? 0) + 1
      }
    }
    setRefs(Object.fromEntries(Object.entries(votos).map(([k, v]) => [k, Object.entries(v).sort((p, q) => q[1] - p[1])[0][0]])))
  }

  // Palabras para Google (Rober, 23/12/2026): fabricante + referencia + descripción, que es como lo buscaría él. La
  // referencia de las fotos «a sustituir» no viene en la ficha: sale de los códigos de compra del artículo. De los
  // paréntesis de GeminisWin solo se conserva lo que es un modelo («LC-426XL»): antes se tiraba y la búsqueda no valía.
  const textoBusqueda = (f: Fila) => textoParaGoogle(f.marca, f.referencia ?? (f.articulo_codigo ? refs[f.articulo_codigo] : null) ?? null, f.descripcion)

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <div>
          <h2 className="flex items-center gap-2 text-[17px] font-bold"><Camera size={18} aria-hidden /> Fotos de artículos nuevos</h2>
          <p className="max-w-[720px] text-[14px] text-[#5b6680]">
            En cuanto entra un pedido con artículos nuevos, el Fotógrafo busca solo su foto (Icecat, luego Google) y la IA la revisa. Cuando GeminisWin le da el código, la
            empareja y la deja en la carpeta de imágenes del servidor. Aquí solo hay que mirar las que quedan «para revisar» o «a mano».
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAlta((v) => !v)} className="flex h-9 items-center gap-1.5 rounded-full bg-[#1d3a8a] px-4 text-[14px] font-semibold text-white hover:bg-[#16306f]">
            <Plus size={15} aria-hidden /> Añadir artículo nuevo
          </button>
          <button type="button" onClick={() => void emparejarAhora()} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd]">
            <RefreshCw size={15} aria-hidden /> Buscar códigos ahora
          </button>
          <button type="button" onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd]">
            <CircleHelp size={15} aria-hidden /> Operativa
          </button>
        </div>
      </div>

      {ayuda && (
        <div className="rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
          <GwOperativa bloques={OPERATIVA} />
        </div>
      )}

      {alta && (
        <form onSubmit={(e) => void anadir(e)} className="grid gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 text-[14px] shadow-[0_1px_3px_rgba(20,40,90,0.08)] md:grid-cols-3">
          <label className="flex flex-col gap-1 md:col-span-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">Proveedor *</span>
            <select required value={form.proveedor} onChange={(e) => setForm({ ...form, proveedor: e.target.value })} className="h-10 rounded-lg border border-[#d6deec] px-2">
              <option value="">— Elige —</option>
              {provs.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre} ({p.codigo})</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">Referencia del proveedor *</span>
            <input required value={form.referencia} onChange={(e) => setForm({ ...form, referencia: e.target.value })} className="h-10 rounded-lg border border-[#d6deec] px-2 font-mono" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">EAN (código de barras), si lo hay</span>
            <input inputMode="numeric" value={form.ean} onChange={(e) => setForm({ ...form, ean: e.target.value })} className="h-10 rounded-lg border border-[#d6deec] px-2 font-mono" />
          </label>
          <label className="flex flex-col gap-1 md:col-span-2">
            <span className="text-[12px] font-semibold text-[#5b6680]">Nombre del artículo</span>
            <input value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} className="h-10 rounded-lg border border-[#d6deec] px-2" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-semibold text-[#5b6680]">Marca</span>
            <input value={form.marca} onChange={(e) => setForm({ ...form, marca: e.target.value })} className="h-10 rounded-lg border border-[#d6deec] px-2" />
          </label>
          <div className="flex gap-2 md:col-span-3">
            <button type="submit" className="h-10 rounded-full bg-[#1d3a8a] px-5 font-semibold text-white hover:bg-[#16306f]">Añadir</button>
            <button type="button" onClick={() => setAlta(false)} className="h-10 rounded-full border border-[#d5dcec] px-4 hover:bg-[#f1f5fd]">Cerrar</button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Estado de las fotos">
        {FILTROS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={filtro === x.id} onClick={() => setFiltro(x.id)}
            className={x.id === 'pendientes'
              ? `h-10 rounded-full px-5 text-[15px] font-bold shadow-sm ${filtro === x.id ? 'bg-[#c2410c] text-white ring-2 ring-[#fdba74]' : 'border-2 border-[#ea580c] bg-[#fff3e6] text-[#9a3412] hover:bg-[#ffe4c7]'}`
              : `h-9 rounded-full px-4 text-[14px] font-semibold ${filtro === x.id ? 'bg-[#1d3a8a] text-white' : 'border border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}>
            {x.titulo} · {cuenta[x.id] ?? 0}
          </button>
        ))}
        <label className="ml-auto flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3">
          <Search size={15} aria-hidden className="text-[#5b6680]" />
          <span className="sr-only">Buscar un artículo</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar código o descripción"
            className="w-[210px] bg-transparent text-[14px] outline-none" />
        </label>
        {error && <span role="alert" className="text-[14px] font-bold text-[#c42b1c]">{error}</span>}
        {aviso && !error && <span role="status" className="text-[14px] font-bold text-[#127a12]">{aviso}</span>}
      </div>

      {filas === null && !error && <p className="text-[15px] text-[#5b6680]">Cargando…</p>}
      {filas !== null && lista.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[#d5dcec] bg-white px-4 py-6 text-center text-[14px] text-[#5b6680]">
          {q.trim() ? `«${q.trim()}» no está en la lista del Fotógrafo. Si es un artículo con foto mala, díselo a Claude y lo añade a «Pendientes».` : filtro === 'pendientes' ? 'No hay ningún artículo de la web esperando foto.' : 'Nada por aquí.'}
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((f) => {
          const url = f.foto_ruta ? urls[f.foto_ruta] : undefined
          const et = ETIQUETA[f.estado]
          const pequena = f.foto_ancho != null && f.foto_alto != null && (f.foto_ancho < 600 || f.foto_alto < 600)
          const cerrada = f.estado === 'escrita' || f.estado === 'ya_tenia'
          return (
            <li key={f.id}
              // En el ordenador, como en GeminisWin: se arrastra la foto desde la carpeta y se suelta encima de la tarjeta.
              onDragOver={(e) => { if (!cerrada && f.estado !== 'descartada' && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setEncima(f.id) } }}
              onDragLeave={() => setEncima((x) => (x === f.id ? null : x))}
              onDrop={(e) => { e.preventDefault(); setEncima(null); if (!cerrada && f.estado !== 'descartada') void subir(f, e.dataTransfer.files?.[0]) }}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)] ${encima === f.id ? 'border-[#1d3a8a] ring-2 ring-[#1d3a8a]' : 'border-[#e1e7f3]'}`}>
              {f.tipo === 'sustituir' ? (
                <div className="relative grid grid-cols-2 gap-px bg-[#e1e7f3]">
                  {[['Ahora', f.foto_actual_url], ['Nueva', url]].map(([t, u]) => (
                    <figure key={t} className="flex flex-col bg-[#f6f8fc]">
                      <div className="flex aspect-square items-center justify-center">
                        {u ? <img src={u} alt={`${t}: ${f.descripcion ?? f.fichero}`} className="h-full w-full object-contain" loading="lazy" />
                          : <span className="flex flex-col items-center gap-1 px-2 text-center text-[12px] text-[#7a849c]"><Camera size={22} aria-hidden />{t === 'Ahora' ? 'Foto de galería' : 'Sin foto nueva'}</span>}
                      </div>
                      <figcaption className="py-1 text-center text-[12px] font-semibold text-[#5b6680]">{t}</figcaption>
                    </figure>
                  ))}
                  <span className={`absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${et.clase}`}>{et.texto}</span>
                </div>
              ) : (
              <div className="relative flex aspect-square items-center justify-center bg-[#f6f8fc]">
                {url ? (
                  <img src={url} alt={f.descripcion ?? f.referencia ?? ''} className="h-full w-full object-contain" loading="lazy" />
                ) : (
                  <span className="flex flex-col items-center gap-1 text-[13px] text-[#7a849c]"><Camera size={28} aria-hidden /> Sin foto</span>
                )}
                <span className={`absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${et.clase}`}>{et.texto}</span>
              </div>
              )}
              <div className="flex flex-1 flex-col gap-2 p-3 text-[14px]">
                <div>
                  <p className="font-semibold leading-snug">{f.descripcion ?? <span className="text-[#7a849c]">(sin nombre)</span>}</p>
                  <p className="text-[12px] text-[#5b6680]">
                    <span className={`mr-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ${f.tipo === 'sustituir' ? 'bg-[#ede9fe] text-[#4c1d95]' : 'bg-[#e6eefc] text-[#1d3a8a]'}`}>{f.tipo === 'sustituir' ? 'Sustituir' : 'Nuevo'}</span>
                    {f.tipo === 'sustituir'
                      ? <>Código <b>{f.articulo_codigo}</b> · fichero <span className="font-mono">{f.fichero}</span>{f.calidad_actual && <> · la de ahora es {f.calidad_actual}</>}</>
                      : <>{nombre(f.proveedor_codigo ?? '')} · ref. <span className="font-mono">{f.referencia}</span></>}
                    {f.ean && <> · EAN <span className="font-mono">{f.ean}</span></>}
                    {f.marca && <> · {f.marca}</>}
                  </p>
                  <p className="text-[12px] text-[#5b6680]">
                    Añadido el {fecha(f.creado_en)}
                    {f.foto_fuente === 'icecat' && ' · foto de Icecat'}
                    {f.tipo === 'sustituir' ? null : f.articulo_codigo ? <> · código <b>{f.articulo_codigo}</b>{f.emparejada_como === 'a_mano' ? ' (elegido a mano)' : ''}</> : ' · sin código todavía'}
                    {f.foto_ancho != null && <> · {f.foto_ancho} × {f.foto_alto} px</>}
                    {f.aprobada_por && <> · aprobó {f.aprobada_por}</>}
                  </p>
                  {pequena && <p className="text-[12px] font-semibold text-[#7a3e00]">Foto pequeña: mejor una de 600 px o más.</p>}
                  {espera[f.id] && <p className="mt-1 rounded-lg bg-[#eef1f6] px-2 py-1 text-[12px] text-[#3d4763]">No está en ninguna pestaña: {espera[f.id].toLowerCase()}. El Fotógrafo la busca cuando esté dado de alta y marcado para la web.</p>}
                  {f.aviso && <p role="alert" className="mt-1 rounded-lg bg-[#fff8e1] px-2 py-1 text-[12px] text-[#6b4a00]">{f.aviso}</p>}
                </div>

                <div className="mt-auto flex flex-wrap gap-2">
                  {!cerrada && f.estado !== 'descartada' && (
                    <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-[#d5dcec] px-3 hover:bg-[#f1f5fd] ${ocupado === f.id ? 'pointer-events-none opacity-50' : ''}`}>
                      <Upload size={15} aria-hidden /> {f.foto_ruta ? 'Cambiar foto' : 'Subir foto'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void subir(f, e.target.files?.[0]); e.target.value = '' }} />
                    </label>
                  )}
                  {f.estado === 'revisar' && (
                    <button type="button" disabled={ocupado === f.id} onClick={() => void decidir(f, 'aprobar')} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1e7a3c] px-4 font-semibold text-white hover:bg-[#186832] disabled:opacity-50">
                      <Check size={15} aria-hidden /> Aprobar
                    </button>
                  )}
                  {(f.estado === 'sin_foto' || f.estado === 'revisar') && (
                    <button type="button" disabled={ocupado === f.id} onClick={() => void decidir(f, 'descartar')} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] px-3 text-[#5b6680] hover:bg-[#f1f5fd] disabled:opacity-50">
                      <X size={15} aria-hidden /> Descartar
                    </button>
                  )}
                  {(f.estado === 'aprobada' || f.estado === 'emparejada' || f.estado === 'descartada') && (
                    <button type="button" disabled={ocupado === f.id} onClick={() => void decidir(f, 'reabrir')} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] px-3 hover:bg-[#f1f5fd] disabled:opacity-50">
                      <RotateCcw size={15} aria-hidden /> Volver a abrir
                    </button>
                  )}
                  {!cerrada && (
                    <a href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(textoBusqueda(f))}`} target="_blank" rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] px-3 hover:bg-[#f1f5fd]">
                      <Search size={15} aria-hidden /> Google Imágenes
                    </a>
                  )}
                  {!cerrada && url && (
                    <a href={`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(url)}`} target="_blank" rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] px-3 hover:bg-[#f1f5fd]">
                      <ExternalLink size={15} aria-hidden /> Lens
                    </a>
                  )}
                  {!cerrada && !f.articulo_codigo && f.aviso && (
                    <button type="button" onClick={() => { const c = window.prompt('Código del artículo bueno en GeminisWin:'); if (c?.trim()) void decidir(f, 'articulo', c.trim()) }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#f1d58a] bg-[#fff8e1] px-3 text-[#6b4a00] hover:bg-[#fff1c4]">
                      Elegir artículo
                    </button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
