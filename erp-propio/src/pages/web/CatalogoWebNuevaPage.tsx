import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DoorOpen, ExternalLink, ImageUp, RefreshCw, Save, Search, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { GwOperativa } from '../../components/gw/GwOperativa'
import { errorTexto, subirFotoWeb, type WebArticulo } from '../../lib/webNueva'
import { Nota, Tabla, type Col } from './comun'

// Web → Catálogo web (web nueva, en pruebas). Lista lo que la web nueva enseña (vista
// v_web_articulo_publico: lo marcado «publicar en web» en GeminisWin, activo y con precio)
// y deja poner, por artículo, fotos, nombre y textos propios de la web (tabla web_articulo).
// GeminisWin y el espejo no escriben en web_articulo: lo de aquí no se pisa.

interface FilaVista {
  codigo: string
  nombre: string
  familia_nombre: string | null
  marca: string | null
  precio: number
  precio_oferta: number | null
  con_igic: boolean
  disponible: boolean
  imagen: string | null
  destacado: boolean
}

type Filtro = 'todos' | 'sin_foto' | 'destacados' | 'ocultos'
const POR_PAGINA = 200

const vacioArt = (codigo: string): WebArticulo => ({
  articulo_codigo: codigo,
  nombre: null,
  descripcion_corta: null,
  descripcion_larga: null,
  imagen_principal: null,
  imagenes: [],
  imagen_origen: null,
  seo_titulo: null,
  seo_descripcion: null,
  oculto: false,
})

export function CatalogoWebNuevaPage() {
  const navigate = useNavigate()
  const [buscar, setBuscar] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [filas, setFilas] = useState<FilaVista[] | null>(null)
  const [total, setTotal] = useState(0)
  const [sel, setSel] = useState(0)
  const [art, setArt] = useState<WebArticulo | null>(null)
  const [base, setBase] = useState<{ nombre: string; descripcion: string; fotosGw: string[] } | null>(null)
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [ayuda, setAyuda] = useState(false)

  async function cargar() {
    setMsg(null)
    if (filtro === 'ocultos') {
      // Los ocultos no salen en la vista pública: se leen de web_articulo.
      const { data, error } = await supabase.from('web_articulo').select('articulo_codigo, nombre, imagen_principal, articulo:articulo_codigo(descripcion, web_descripcion)').eq('oculto', true).order('articulo_codigo').limit(POR_PAGINA)
      if (error) return setMsg({ texto: errorTexto(error), error: true })
      const rows = (data ?? []) as unknown as { articulo_codigo: string; nombre: string | null; imagen_principal: string | null; articulo: { descripcion: string | null; web_descripcion: string | null } | null }[]
      setFilas(rows.map((r) => ({ codigo: r.articulo_codigo, nombre: r.nombre || r.articulo?.web_descripcion || r.articulo?.descripcion || '', familia_nombre: null, marca: null, precio: 0, precio_oferta: null, con_igic: false, disponible: false, imagen: r.imagen_principal, destacado: false })))
      setTotal(rows.length)
      return
    }
    let q = supabase.from('v_web_articulo_publico').select('codigo, nombre, familia_nombre, marca, precio, precio_oferta, con_igic, disponible, imagen, destacado', { count: 'exact' })
    const t = buscar.trim()
    if (t) {
      const limpio = t.replace(/[%,()]/g, ' ')
      q = q.or(`codigo.eq.${limpio},ean.eq.${limpio},nombre.ilike.%${limpio}%,marca.ilike.%${limpio}%`)
    }
    if (filtro === 'sin_foto') q = q.is('imagen', null)
    if (filtro === 'destacados') q = q.eq('destacado', true)
    const { data, error, count } = await q.order('nombre').limit(POR_PAGINA)
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    setFilas((data ?? []) as FilaVista[])
    setTotal(count ?? 0)
    setSel(0)
  }
  useEffect(() => {
    cargar()
  }, [filtro])

  async function abrir(f: FilaVista | undefined) {
    setMsg(null)
    if (!f) return setArt(null)
    const [{ data: w }, { data: a }] = await Promise.all([
      supabase.from('web_articulo').select('*').eq('articulo_codigo', f.codigo).maybeSingle(),
      supabase.from('articulo').select('descripcion, web_descripcion, web_observaciones, imagen_url, imagenes_gw').eq('codigo_interno', f.codigo).maybeSingle(),
    ])
    setArt(w ? ({ ...(w as WebArticulo), imagenes: ((w as WebArticulo).imagenes ?? []) as string[] }) : vacioArt(f.codigo))
    const ar = a as { descripcion: string | null; web_descripcion: string | null; web_observaciones: string | null; imagen_url: string | null; imagenes_gw: string[] | null } | null
    // Fotos que llegan solas de GeminisWin (espejo): se usan mientras no se suba ninguna a mano.
    const fotosGw = [ar?.imagen_url, ...(ar?.imagenes_gw ?? [])].filter((u): u is string => !!u && u.startsWith('https://'))
    setBase({ nombre: ar?.web_descripcion || ar?.descripcion || f.nombre, descripcion: ar?.web_observaciones || '', fotosGw })
  }

  const poner = (k: keyof WebArticulo, v: unknown) => setArt((a) => (a ? { ...a, [k]: v } : a))

  async function subir(fs: FileList | null, principal: boolean) {
    if (!fs?.length || !art) return
    setOcupado(true)
    try {
      const urls: string[] = []
      for (const f of Array.from(fs)) urls.push(await subirFotoWeb('articulos', f, art.articulo_codigo))
      setArt((a) => {
        if (!a) return a
        if (principal) return { ...a, imagen_principal: urls[0], imagenes: [...a.imagenes, ...urls.slice(1)], imagen_origen: 'manual' }
        return { ...a, imagenes: [...a.imagenes, ...urls], imagen_principal: a.imagen_principal || urls[0], imagen_origen: a.imagen_origen || 'manual' }
      })
      setMsg({ texto: 'Foto subida. Pulsa «Guardar» para quedártela.' })
    } catch (e) {
      setMsg({ texto: errorTexto(e), error: true })
    }
    setOcupado(false)
  }

  async function guardar() {
    if (!art) return
    setOcupado(true)
    const limpio = (v: string | null) => (v && v.trim() ? v.trim() : null)
    const fila = {
      articulo_codigo: art.articulo_codigo,
      nombre: limpio(art.nombre),
      descripcion_corta: limpio(art.descripcion_corta),
      descripcion_larga: limpio(art.descripcion_larga),
      imagen_principal: limpio(art.imagen_principal),
      imagenes: art.imagenes,
      imagen_origen: art.imagen_origen,
      seo_titulo: limpio(art.seo_titulo),
      seo_descripcion: limpio(art.seo_descripcion),
      oculto: art.oculto,
    }
    const { error } = await supabase.from('web_articulo').upsert(fila, { onConflict: 'articulo_codigo' })
    setOcupado(false)
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    setMsg({ texto: art.oculto ? 'Guardado. El artículo queda OCULTO en la web.' : 'Guardado. Ya sale así en la web.' })
    cargar()
  }

  const cols: Col<FilaVista>[] = [
    { key: 'cod', label: 'Código', width: 70, value: (f) => f.codigo },
    { key: 'nom', label: 'Nombre en la web', width: 300, value: (f) => f.nombre },
    { key: 'fam', label: 'Familia', width: 160, value: (f) => f.familia_nombre ?? '' },
    { key: 'mar', label: 'Marca', width: 90, value: (f) => f.marca ?? '' },
    { key: 'pre', label: 'Precio web', width: 80, align: 'right', value: (f) => (filtro === 'ocultos' ? '' : `${Number(f.precio_oferta ?? f.precio).toFixed(2)}${f.con_igic ? '' : ' +IGIC'}`) },
    { key: 'foto', label: 'Foto', width: 45, value: (f) => (f.imagen ? 'Sí' : 'No') },
    { key: 'disp', label: 'Stock', width: 60, value: (f) => (filtro === 'ocultos' ? '' : f.disponible ? 'Sí' : 'Consultar') },
    { key: 'dest', label: 'Destac.', width: 55, value: (f) => (f.destacado ? 'Sí' : '') },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 text-[13px]">
      <form className="flex flex-none flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); cargar() }}>
        <span className="gw-label">Buscar:</span>
        <input className="gw-input w-[260px]! flex-none" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Código, EAN, nombre o marca" />
        <button type="submit" className="gw-btn">
          <Search size={14} /> Buscar
        </button>
        <select className="gw-input w-[190px]! flex-none" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)}>
          <option value="todos">Todos los publicados</option>
          <option value="sin_foto">Sin foto</option>
          <option value="destacados">Destacados</option>
          <option value="ocultos">Ocultos en la web</option>
        </select>
        <button type="button" className="gw-btn" onClick={cargar}>
          <RefreshCw size={14} /> Actualizar
        </button>
        <span className="text-[#555]">
          {total.toLocaleString('es-ES')} artículo{total === 1 ? '' : 's'}
          {total > POR_PAGINA ? ` (se ven los ${POR_PAGINA} primeros: afina la búsqueda)` : ''}
        </span>
        <button type="button" className="gw-btn ml-auto" onClick={() => setAyuda((v) => !v)}>
          {ayuda ? 'Ocultar operativa' : 'Operativa'}
        </button>
        <button type="button" className="gw-btn" onClick={() => navigate('/')}>
          <DoorOpen size={14} /> Salir
        </button>
      </form>
      {ayuda && (
        <div className="flex-none border border-[var(--gw-border-light)] p-1">
          <GwOperativa
            bloques={[
              {
                titulo: 'Catálogo web (web nueva)',
                pasos: [
                  'Busca el artículo (código, EAN, nombre o marca) o filtra «Sin foto».',
                  'Pulsa en él: a la derecha salen su foto y sus textos de la web.',
                  '«Subir foto» pone la principal; «Añadir más fotos», la galería. Máx. 5 MB cada una.',
                  'Si quieres otro nombre o descripción solo para la web, escríbelos. En blanco = lo que viene de GeminisWin.',
                  'Pulsa «Guardar». Se ve en la web al momento.',
                ],
              },
              {
                titulo: 'Bueno es saber',
                notas: [
                  'Qué artículos salen lo decide GeminisWin («publicar en web»), y deben estar activos y con precio. Aquí no se añaden artículos.',
                  '«Ocultar en la web» quita un artículo de la web nueva sin tocar GeminisWin; se recupera en el filtro «Ocultos».',
                  'El precio y el stock no se cambian aquí: salen de la tarifa elegida en Contenidos → Ajustes y del almacén 01 (la web solo dice «disponible» o «consultar»).',
                ],
              },
            ]}
          />
        </div>
      )}
      {msg && <div className={`flex-none border p-1 ${msg.error ? 'border-[#d9a0a0] bg-[#fde8e8] text-[#8a1c1c]' : 'border-[#9cc79c] bg-[#eaf7ea] text-[#1d5a1d]'}`}>{msg.texto}</div>}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] gap-2">
        <div className="flex min-h-0 flex-col gap-1">
          <Tabla rows={filas ?? []} cols={cols} rowKey={(f) => f.codigo} sel={sel} onSel={(i) => { setSel(i); abrir((filas ?? [])[i]) }} vacio={filas ? 'Ningún artículo.' : 'Cargando…'} />
          <Nota>Solo se ven los artículos que la web nueva enseña (publicados en GeminisWin, activos y con precio). Precio sin IGIC salvo que se cambie en Ajustes.</Nota>
        </div>
        <div className="flex min-h-0 flex-col gap-1.5 overflow-auto border border-[var(--gw-border-light)] p-1.5">
          {!art ? (
            <div className="text-[#555]">Elige un artículo de la lista.</div>
          ) : (
            <>
              <div className="font-bold">
                {art.articulo_codigo} · {base?.nombre}
              </div>
              <div className="flex flex-wrap gap-1">
                {[art.imagen_principal, ...art.imagenes.filter((u) => u !== art.imagen_principal)].filter(Boolean).map((u, i) => (
                  <div key={u!} className="relative">
                    <img src={u!} alt="" className={`h-[84px] w-[84px] border object-contain ${i === 0 ? 'border-2 border-[#1d3a8a]' : ''}`} title={i === 0 ? 'Foto principal' : 'Pulsa para hacerla principal'} onClick={() => i && poner('imagen_principal', u)} />
                    <button type="button" className="absolute top-0 right-0 bg-white/80" title="Quitar" onClick={() => setArt((a) => (a ? { ...a, imagen_principal: a.imagen_principal === u ? a.imagenes.find((x) => x !== u) ?? null : a.imagen_principal, imagenes: a.imagenes.filter((x) => x !== u) } : a))}>
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {!art.imagen_principal && !art.imagenes.length && !!base?.fotosGw.length && (
                  <>
                    {base.fotosGw.map((u, i) => (
                      <img key={u} src={u} alt="" className={`h-[84px] w-[84px] border object-contain ${i === 0 ? 'border-2 border-[#5a8a1d]' : ''}`} title={i === 0 ? 'Foto principal de GeminisWin' : 'Foto extra de GeminisWin'} />
                    ))}
                    <div className="w-full text-[11px] text-[#5a6a3a]">Fotos de GeminisWin (llegan solas). Si subes otra aquí, se usa la tuya.</div>
                  </>
                )}
                {!art.imagen_principal && !art.imagenes.length && !base?.fotosGw.length && <div className="flex h-[84px] w-[84px] items-center justify-center border text-center text-[11px] text-[#777]">Sin foto</div>}
              </div>
              <div className="flex gap-1">
                <label className={`gw-btn cursor-pointer ${ocupado ? 'opacity-50' : ''}`}>
                  <ImageUp size={14} /> Subir foto
                  <input type="file" accept="image/*" className="hidden" disabled={ocupado} onChange={(e) => subir(e.target.files, true)} />
                </label>
                <label className={`gw-btn cursor-pointer ${ocupado ? 'opacity-50' : ''}`}>
                  Añadir más fotos
                  <input type="file" accept="image/*" multiple className="hidden" disabled={ocupado} onChange={(e) => subir(e.target.files, false)} />
                </label>
              </div>
              <label className="flex flex-col gap-0.5">
                <span className="gw-label">Nombre en la web (en blanco = el de GeminisWin)</span>
                <input className="gw-input" value={art.nombre ?? ''} placeholder={base?.nombre} onChange={(e) => poner('nombre', e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="gw-label">Resumen (1-2 frases)</span>
                <textarea className="gw-input h-[50px]!" value={art.descripcion_corta ?? ''} onChange={(e) => poner('descripcion_corta', e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="gw-label">Descripción (en blanco = la de GeminisWin)</span>
                <textarea className="gw-input h-[120px]!" value={art.descripcion_larga ?? ''} placeholder={base?.descripcion} onChange={(e) => poner('descripcion_larga', e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="gw-label">Título para Google (opcional)</span>
                <input className="gw-input" value={art.seo_titulo ?? ''} onChange={(e) => poner('seo_titulo', e.target.value)} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="gw-label">Descripción para Google (opcional)</span>
                <input className="gw-input" value={art.seo_descripcion ?? ''} onChange={(e) => poner('seo_descripcion', e.target.value)} />
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={art.oculto} onChange={(e) => poner('oculto', e.target.checked)} /> Ocultar en la web nueva
              </label>
              <div className="flex gap-2">
                <button type="button" className="gw-btn font-bold" disabled={ocupado} onClick={guardar}>
                  <Save size={14} /> Guardar
                </button>
                <button type="button" className="gw-btn" onClick={() => navigate(`/articulos/${encodeURIComponent(art.articulo_codigo)}`)}>
                  <ExternalLink size={14} /> Ficha del artículo
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
