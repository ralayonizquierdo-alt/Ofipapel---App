// Gestor de Pedidos 2.0 → «Fotos de artículos nuevos», el sitio del FOTÓGRAFO (Rober, 5/12/2026; migración
// 20261205_agente_fotografo.sql; diseño en erp-propio/docs/AGENTE_FOTOGRAFO.md).
//
// Fase 1: los artículos nuevos de una compra se añaden aquí (proveedor + referencia del proveedor, y EAN si lo hay), se
// sube su foto y se aprueba con un clic. Cuando GeminisWin crea el artículo, el ERP lo empareja solo con su código
// (cron cada 10 minutos). En la fase 2 el Fotógrafo buscará las fotos solo (Icecat); en la fase 3 su «mano» las dejará
// en la carpeta del servidor como <código>.jpg. Nada de esta pantalla escribe en GeminisWin.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Camera, Check, CircleHelp, Download, ExternalLink, Plus, RefreshCw, RotateCcw, Search, Upload, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwOperativa, type BloqueOperativa } from '../../../components/gw/GwOperativa'

type Estado = 'sin_foto' | 'revisar' | 'aprobada' | 'emparejada' | 'escrita' | 'descartada' | 'ya_tenia'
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
}
interface Prov { codigo: string; nombre: string }

const FILTROS: { id: string; titulo: string; estados: Estado[]; tipo?: Fila['tipo'] }[] = [
  { id: 'pendientes', titulo: 'Artículos nuevos por hacer', estados: ['sin_foto', 'revisar'], tipo: 'nuevo' },
  { id: 'sustituir', titulo: 'Sustituir fotos de la web', estados: ['sin_foto', 'revisar'], tipo: 'sustituir' },
  { id: 'aprobadas', titulo: 'Aprobadas', estados: ['aprobada', 'emparejada'] },
  { id: 'hechas', titulo: 'En la carpeta', estados: ['escrita', 'ya_tenia'] },
  { id: 'descartadas', titulo: 'Descartadas', estados: ['descartada'] },
]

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
      '«Añadir artículo nuevo»: elige el proveedor y escribe su referencia (la del proveedor, la que lleva la importación). El EAN, el nombre y la marca ayudan a buscar la foto, pero no son obligatorios. Si el artículo ya existe en GeminisWin con foto, no se añade.',
      '«Subir foto»: elige la foto del producto (JPG, PNG o WebP). Que sea el mismo producto (marca, modelo y color), de al menos 600 px y con fondo blanco. Si no la tienes, «Google Imágenes» busca por la referencia y el nombre; con una foto ya subida, «Lens» busca otras parecidas de mejor calidad.',
      '«Aprobar»: la foto queda guardada esperando el código. Cuando se crea el pedido en GeminisWin, nace el artículo, el espejo lo trae y el ERP lo empareja solo por el proveedor y su referencia (o por el EAN), en 10 a 20 minutos. Nadie tiene que escribir el código.',
      'Si hay varios artículos con la misma referencia, sale un aviso: escribe el código bueno en «Elegir artículo».',
      '«Descartar»: el artículo no necesita foto. «Volver a abrir» lo devuelve a la lista.',
    ],
  },
  {
    titulo: 'Sustituir fotos de la web',
    pasos: [
      'En «Sustituir fotos de la web» están las fotos malas de artículos que ya salen en la web (las del Excel de Lens). Cada ficha enseña la foto de ahora y la nueva, una al lado de la otra.',
      '«Buscar en Icecat»: el Fotógrafo busca cada artículo por su código de barras de fabricante en el catálogo gratuito de Icecat y deja la foto para aprobar. Tarda un par de minutos; se puede seguir trabajando. Los artículos que no están en Icecat se quedan con un aviso: para esos, «Lens» o «Google Imágenes» y «Subir foto».',
      'Si sale el aviso «Icecat dice que este código de barras es de otra marca», la foto es de otro producto: no la apruebes y revisa el código de barras en GeminisWin.',
      '«Aprobar» solo cuando la nueva sea el mismo producto y se vea mejor. Una sustitución nunca se aprueba sola.',
    ],
    notas: [
      'Al aprobar, la foto queda lista para la carpeta de imágenes del servidor con el mismo nombre que la de ahora. La de ahora no se borra: se guarda como «.anterior». Hasta que el programa del Fotógrafo esté instalado en el PC de Mónica, las aprobadas esperan en «Aprobadas».',
    ],
  },
  {
    titulo: 'Bueno es saber',
    notas: [
      'Solo artículos nuevos y sin foto. El Fotógrafo nunca cambia ni borra una foto que ya existe: las malas de hoy se cambian a mano.',
      'Hoy las fotos se suben a mano. Más adelante el Fotógrafo las buscará solo en Icecat y las de Icecat que pasen la revisión se aprobarán solas; y su programa en el PC de Mónica las dejará en la carpeta de imágenes del servidor como <código>.jpg. Hasta entonces, las aprobadas con código esperan en «Aprobadas».',
      'Queda constancia de cada foto: de dónde salió, quién la aprobó y con qué código se emparejó.',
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

export function FotosNuevas() {
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [provs, setProvs] = useState<Prov[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [filtro, setFiltro] = useState('pendientes')
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<number | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [alta, setAlta] = useState(false)
  const [form, setForm] = useState({ proveedor: '', referencia: '', ean: '', descripcion: '', marca: '' })

  const cargar = useCallback(async () => {
    const { data, error: e } = await supabase
      .from('foto_articulo_nuevo')
      .select('id, tipo, fichero, foto_actual_url, calidad_actual, icecat_buscado_en, proveedor_codigo, referencia, ean, descripcion, marca, estado, foto_ruta, foto_fuente, foto_ancho, foto_alto, aprobada_por, articulo_codigo, emparejada_como, aviso, creado_en')
      .order('creado_en', { ascending: false })
      .limit(1000)
    if (e) return setError(e.message)
    const fs = (data ?? []) as Fila[]
    setFilas(fs)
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
  const entra = (x: (typeof FILTROS)[number], f: Fila) => x.estados.includes(f.estado) && (!x.tipo || x.tipo === f.tipo)
  const cuenta = useMemo(() => Object.fromEntries(FILTROS.map((x) => [x.id, (filas ?? []).filter((f) => entra(x, f)).length])), [filas])
  const lista = useMemo(() => (filas ?? []).filter((f) => entra(FILTROS.find((x) => x.id === filtro)!, f)), [filas, filtro])
  const [buscando, setBuscando] = useState<string | null>(null)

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
    const { error: e } = await supabase.rpc('fn_fotografo_decidir', { p_id: f.id, p_accion: accion, p_articulo: articulo ?? null })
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

  // Busca en Icecat (Edge Function «fotografo») de 10 en 10 hasta que no quede nada por buscar.
  async function buscarIcecat() {
    setError(null)
    setAviso(null)
    let total = 0, halladas = 0
    try {
      for (let vuelta = 0; vuelta < 40; vuelta++) {
        setBuscando(`Buscando en Icecat… ${total} miradas, ${halladas} encontradas`)
        const { data, error: e } = await supabase.functions.invoke<{ ok: boolean; buscadas: number; encontradas: number; quedan: number; error?: string }>('fotografo', { body: { accion: 'icecat', limite: 10 } })
        if (e || !data?.ok) throw new Error(data?.error ?? e?.message ?? 'Icecat no ha contestado.')
        total += data.buscadas
        halladas += data.encontradas
        if (!data.buscadas || !data.quedan) break
      }
      setAviso(total ? `Icecat: ${halladas} fotos encontradas de ${total} artículos mirados. Revísalas y aprueba las buenas.` : 'No hay nada nuevo que buscar en Icecat.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo buscar en Icecat.')
    } finally {
      setBuscando(null)
      await cargar()
    }
  }

  const textoBusqueda = (f: Fila) => [f.marca, f.referencia, f.descripcion].filter(Boolean).join(' ')

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        <div>
          <h2 className="flex items-center gap-2 text-[17px] font-bold"><Camera size={18} aria-hidden /> Fotos de artículos nuevos</h2>
          <p className="max-w-[720px] text-[14px] text-[#5b6680]">
            La foto de cada artículo nuevo se prepara aquí antes de que exista en GeminisWin. Cuando GeminisWin le da el código, el Fotógrafo la empareja solo y la deja
            en la carpeta de imágenes del servidor.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAlta((v) => !v)} className="flex h-9 items-center gap-1.5 rounded-full bg-[#1d3a8a] px-4 text-[14px] font-semibold text-white hover:bg-[#16306f]">
            <Plus size={15} aria-hidden /> Añadir artículo nuevo
          </button>
          <button type="button" onClick={() => void buscarIcecat()} disabled={!!buscando} className="flex h-9 items-center gap-1.5 rounded-full border border-[#d5dcec] bg-white px-3 text-[14px] hover:bg-[#f1f5fd] disabled:opacity-50">
            <Download size={15} aria-hidden /> {buscando ?? 'Buscar en Icecat'}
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
            className={`h-9 rounded-full px-4 text-[14px] font-semibold ${filtro === x.id ? 'bg-[#1d3a8a] text-white' : 'border border-[#d5dcec] bg-white text-[#1b2540] hover:bg-[#f1f5fd]'}`}>
            {x.titulo} · {cuenta[x.id] ?? 0}
          </button>
        ))}
        {error && <span role="alert" className="text-[14px] font-bold text-[#c42b1c]">{error}</span>}
        {aviso && !error && <span role="status" className="text-[14px] font-bold text-[#127a12]">{aviso}</span>}
      </div>

      {filas === null && !error && <p className="text-[15px] text-[#5b6680]">Cargando…</p>}
      {filas !== null && lista.length === 0 && (
        <p className="rounded-2xl border border-dashed border-[#d5dcec] bg-white px-4 py-6 text-center text-[14px] text-[#5b6680]">
          {filtro === 'pendientes' ? 'No hay artículos nuevos esperando foto. Añade uno con «Añadir artículo nuevo».' : 'Nada por aquí.'}
        </p>
      )}

      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {lista.map((f) => {
          const url = f.foto_ruta ? urls[f.foto_ruta] : undefined
          const et = ETIQUETA[f.estado]
          const pequena = f.foto_ancho != null && f.foto_alto != null && (f.foto_ancho < 600 || f.foto_alto < 600)
          const cerrada = f.estado === 'escrita' || f.estado === 'ya_tenia'
          return (
            <li key={f.id} className="flex flex-col overflow-hidden rounded-2xl border border-[#e1e7f3] bg-white shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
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
