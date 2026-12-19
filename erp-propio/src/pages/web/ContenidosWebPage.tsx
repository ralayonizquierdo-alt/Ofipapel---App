import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { DoorOpen, ExternalLink, ImageUp, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { GwOperativa } from '../../components/gw/GwOperativa'
import { TIPOS_BLOQUE, WEB_NUEVA_URL, errorTexto, subirFotoWeb, subirPdfWeb, type TipoBloque, type WebBloque, type WebPagina } from '../../lib/webNueva'
import { Nota, Tabla, type Col } from './comun'

// Web → Contenidos (web nueva, en pruebas): lo que la web nueva enseña además de los
// artículos. Bloques de portada (hero, banners, FAQ, opiniones), páginas y ajustes.
// Se guarda en web_bloque / web_pagina / web_ajuste (RLS: permiso /web/contenidos; auditadas).

type Pestana = 'bloques' | 'paginas' | 'ajustes' | 'operativa'

function Campo({ etiqueta, children, ancho = 'w-full' }: { etiqueta: string; children: ReactNode; ancho?: string }) {
  return (
    <label className={`flex flex-col gap-0.5 ${ancho}`}>
      <span className="gw-label">{etiqueta}</span>
      {children}
    </label>
  )
}

function Mensaje({ m }: { m: { texto: string; error?: boolean } | null }) {
  if (!m) return null
  return <div className={`flex-none border p-1 text-[13px] ${m.error ? 'border-[#d9a0a0] bg-[#fde8e8] text-[#8a1c1c]' : 'border-[#9cc79c] bg-[#eaf7ea] text-[#1d5a1d]'}`}>{m.texto}</div>
}

export function ContenidosWebPage() {
  const navigate = useNavigate()
  const [pestana, setPestana] = useState<Pestana>('bloques')
  const PESTANAS: [Pestana, string][] = [
    ['bloques', 'Portada (bloques)'],
    ['paginas', 'Páginas'],
    ['ajustes', 'Ajustes'],
    ['operativa', 'Operativa'],
  ]
  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5 text-[13px]">
      <div className="flex flex-none flex-wrap items-center gap-1">
        {PESTANAS.map(([p, t]) => (
          <button key={p} type="button" className={`gw-btn h-[26px] ${pestana === p ? 'bg-[#91c9f7] font-bold' : ''}`} onClick={() => setPestana(p)}>
            {t}
          </button>
        ))}
        <a className="gw-btn ml-auto h-[26px]" href={WEB_NUEVA_URL} target="_blank" rel="noreferrer">
          <ExternalLink size={14} /> Ver la web de pruebas
        </a>
        <button type="button" className="gw-btn h-[26px]" onClick={() => navigate('/web/vista-previa')}>
          Vista previa
        </button>
        <button type="button" className="gw-btn h-[26px]" onClick={() => navigate('/')}>
          <DoorOpen size={14} /> Salir
        </button>
      </div>
      {pestana === 'bloques' && <Bloques />}
      {pestana === 'paginas' && <Paginas />}
      {pestana === 'ajustes' && <Ajustes />}
      {pestana === 'operativa' && (
        <div className="min-h-0 flex-1 overflow-auto">
          <GwOperativa
            bloques={[
              {
                titulo: 'Para qué sirve',
                notas: [
                  'Es lo que enseña la web NUEVA (la de pruebas), no ofipapel.net. Nada de aquí llega a WooCommerce.',
                  'Los artículos, precios, familias y marcas salen solos de GeminisWin (lo marcado «publicar en web»). Aquí se edita el resto: cabecera, banners, preguntas frecuentes, opiniones, páginas y ajustes.',
                ],
              },
              {
                titulo: 'Cambiar la portada',
                pasos: [
                  'Pestaña «Portada (bloques)»: elige un bloque de la lista o pulsa «Nuevo» y el tipo.',
                  'Escribe los textos. En el hero, lo que pongas *entre asteriscos* sale resaltado.',
                  'Para una imagen pulsa «Subir foto» (máx. 5 MB). Queda guardada en el ERP, no en tu ordenador.',
                  'Marca «Publicado» y pulsa «Guardar». Mira el resultado en «Vista previa» (recarga si hace falta).',
                ],
              },
              {
                titulo: 'Páginas legales y de la empresa',
                pasos: ['Pestaña «Páginas»: elige la página, cambia el texto y pulsa «Guardar».', 'Si la desmarcas como publicada, la web enseña el texto que trae la plantilla.'],
              },
              {
                titulo: 'Bueno es saber',
                notas: [
                  'Lo que no está publicado (o está fuera de sus fechas) no se ve en la web: sirve de borrador.',
                  'Si no hay ningún banner, pregunta u opinión publicada, la web enseña los de la plantilla (las opiniones de la plantilla son inventadas y por eso no salen).',
                  'Cada cambio queda en la auditoría con tu nombre.',
                  'Precio con o sin IGIC y tarifa de la web: pestaña «Ajustes». Cambia todos los precios de la web a la vez.',
                ],
              },
            ]}
          />
        </div>
      )}
    </div>
  )
}

/* ─────────────────────────── Bloques de portada ─────────────────────────── */

const VACIO: Omit<WebBloque, 'id'> = {
  zona: 'portada',
  tipo: 'faq',
  orden: 100,
  titulo: '',
  subtitulo: '',
  texto: '',
  imagen_url: '',
  enlace_url: '',
  enlace_texto: '',
  datos: {},
  publicado: false,
  fecha_desde: null,
  fecha_hasta: null,
}

function Bloques() {
  const [filas, setFilas] = useState<WebBloque[] | null>(null)
  const [tipo, setTipo] = useState<'' | TipoBloque>('')
  const [sel, setSel] = useState(0)
  const [edit, setEdit] = useState<(Omit<WebBloque, 'id'> & { id?: number }) | null>(null)
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function cargar(elegir?: number) {
    const { data, error } = await supabase.from('web_bloque').select('*').order('tipo').order('orden').order('id')
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    const lista = (data ?? []) as WebBloque[]
    setFilas(lista)
    if (elegir != null) {
      const b = lista.find((x) => x.id === elegir)
      if (b) setEdit({ ...b })
    }
  }
  useEffect(() => {
    cargar()
  }, [])

  const visibles = useMemo(() => (filas ?? []).filter((f) => !tipo || f.tipo === tipo), [filas, tipo])
  const def = TIPOS_BLOQUE.find((t) => t.tipo === edit?.tipo)
  const cols: Col<WebBloque>[] = [
    { key: 'tipo', label: 'Tipo', width: 90, value: (b) => b.tipo },
    { key: 'orden', label: 'Orden', width: 50, align: 'right', value: (b) => b.orden },
    { key: 'tit', label: 'Título', width: 260, value: (b) => b.titulo ?? '' },
    { key: 'pub', label: 'Publicado', width: 70, value: (b) => (b.publicado ? 'Sí' : 'No') },
    { key: 'fechas', label: 'Fechas', width: 150, value: (b) => [b.fecha_desde, b.fecha_hasta].filter(Boolean).join(' → ') },
    { key: 'por', label: 'Cambiado por', width: 110, value: (b) => b.actualizado_por ?? '' },
  ]

  const poner = (k: keyof WebBloque, v: unknown) => setEdit((e) => (e ? { ...e, [k]: v } : e))
  const ponerDato = (k: string, v: string) => setEdit((e) => (e ? { ...e, datos: { ...(e.datos || {}), [k]: v } } : e))

  async function guardar() {
    if (!edit) return
    if (!edit.titulo?.trim()) return setMsg({ texto: 'Falta el título (o la pregunta / el nombre).', error: true })
    if (edit.tipo === 'banner' && !edit.imagen_url) return setMsg({ texto: 'Un banner necesita imagen.', error: true })
    setOcupado(true)
    const fila = {
      zona: edit.zona || 'portada',
      tipo: edit.tipo,
      orden: Number(edit.orden) || 0,
      titulo: edit.titulo?.trim() || null,
      subtitulo: edit.subtitulo?.trim() || null,
      texto: edit.texto?.trim() || null,
      imagen_url: edit.imagen_url?.trim() || null,
      enlace_url: edit.enlace_url?.trim() || null,
      enlace_texto: edit.enlace_texto?.trim() || null,
      datos: edit.datos || {},
      publicado: edit.publicado,
      fecha_desde: edit.fecha_desde || null,
      fecha_hasta: edit.fecha_hasta || null,
    }
    const r = edit.id
      ? await supabase.from('web_bloque').update(fila).eq('id', edit.id).select('id').single()
      : await supabase.from('web_bloque').insert(fila).select('id').single()
    setOcupado(false)
    if (r.error) return setMsg({ texto: errorTexto(r.error), error: true })
    setMsg({ texto: 'Guardado. Recarga la vista previa para verlo.' })
    cargar(r.data.id as number)
  }

  async function borrar() {
    if (!edit?.id || !confirm(`¿Borrar el bloque «${edit.titulo}»? Si solo quieres quitarlo de la web, desmarca «Publicado».`)) return
    const { error } = await supabase.from('web_bloque').delete().eq('id', edit.id)
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    setEdit(null)
    setMsg({ texto: 'Bloque borrado.' })
    cargar()
  }

  async function subirPdf(f: File | undefined) {
    if (!f || !edit) return
    setOcupado(true)
    try {
      poner('enlace_url', await subirPdfWeb(f, edit.titulo || undefined))
      setMsg({ texto: 'PDF subido. Pulsa «Guardar» para quedártelo.' })
    } catch (e) {
      setMsg({ texto: errorTexto(e), error: true })
    }
    setOcupado(false)
  }

  async function subir(f: File | undefined) {
    if (!f || !edit) return
    setOcupado(true)
    try {
      poner('imagen_url', await subirFotoWeb('bloques', f, edit.tipo))
      setMsg({ texto: 'Foto subida. Pulsa «Guardar» para quedártela.' })
    } catch (e) {
      setMsg({ texto: errorTexto(e), error: true })
    }
    setOcupado(false)
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_420px] gap-2">
      <div className="flex min-h-0 flex-col gap-1.5">
        <div className="flex flex-none flex-wrap items-center gap-2">
          <span className="gw-label">Tipo:</span>
          <select className="gw-input w-[220px]! flex-none" value={tipo} onChange={(e) => setTipo(e.target.value as TipoBloque | '')}>
            <option value="">Todos ({filas?.length ?? 0})</option>
            {TIPOS_BLOQUE.map((t) => (
              <option key={t.tipo} value={t.tipo}>
                {t.nombre} ({(filas ?? []).filter((f) => f.tipo === t.tipo).length})
              </option>
            ))}
          </select>
          <button type="button" className="gw-btn" onClick={() => cargar()}>
            <RefreshCw size={14} /> Actualizar
          </button>
          <button type="button" className="gw-btn" onClick={() => setEdit({ ...VACIO, tipo: tipo || 'faq', datos: {} })}>
            <Plus size={14} /> Nuevo
          </button>
        </div>
        <Tabla rows={visibles} cols={cols} rowKey={(b) => String(b.id)} sel={sel} onSel={(i) => { setSel(i); setEdit(visibles[i] ? { ...visibles[i] } : null) }} vacio={filas ? 'Sin bloques.' : 'Cargando…'} />
        <Nota>Lo que no está publicado es borrador: no sale en la web.</Nota>
      </div>

      <div className="flex min-h-0 flex-col gap-1.5 overflow-auto border border-[var(--gw-border-light)] p-1.5">
        <Mensaje m={msg} />
        {!edit ? (
          <div className="text-[#555]">Elige un bloque de la lista o pulsa «Nuevo».</div>
        ) : (
          <>
            <div className="flex gap-2">
              <Campo etiqueta="Tipo" ancho="flex-1">
                <select className="gw-input" value={edit.tipo} disabled={!!edit.id} onChange={(e) => poner('tipo', e.target.value)}>
                  {TIPOS_BLOQUE.map((t) => (
                    <option key={t.tipo} value={t.tipo}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Orden" ancho="w-[70px]">
                <input className="gw-input" type="number" value={edit.orden} onChange={(e) => poner('orden', e.target.value)} />
              </Campo>
            </div>
            {def && <div className="text-[12px] text-[#555]">{def.ayuda}</div>}
            <Campo etiqueta={def?.titulo ?? 'Título'}>
              <input className="gw-input" value={edit.titulo ?? ''} onChange={(e) => poner('titulo', e.target.value)} />
            </Campo>
            {def?.subtitulo && (
              <Campo etiqueta={def.subtitulo}>
                <textarea className="gw-input h-[60px]!" value={edit.subtitulo ?? ''} onChange={(e) => poner('subtitulo', e.target.value)} />
              </Campo>
            )}
            {def?.texto && (
              <Campo etiqueta={def.texto}>
                <textarea className="gw-input h-[110px]!" value={edit.texto ?? ''} onChange={(e) => poner('texto', e.target.value)} />
              </Campo>
            )}
            {def?.imagen && (
              <Campo etiqueta={def.imagen}>
                <div className="flex items-center gap-1">
                  <input className="gw-input flex-1" value={edit.imagen_url ?? ''} onChange={(e) => poner('imagen_url', e.target.value)} placeholder="https://…" />
                  <label className={`gw-btn cursor-pointer ${ocupado ? 'opacity-50' : ''}`}>
                    <ImageUp size={14} /> Subir foto
                    <input type="file" accept="image/*" className="hidden" disabled={ocupado} onChange={(e) => subir(e.target.files?.[0])} />
                  </label>
                </div>
                {edit.imagen_url && <img src={edit.imagen_url} alt="" className="mt-1 max-h-[110px] self-start border object-contain" />}
              </Campo>
            )}
            {def?.enlace && (
              <div className="flex gap-2">
                <Campo etiqueta="Botón / enlace: texto" ancho="flex-1">
                  <input className="gw-input" value={edit.enlace_texto ?? ''} onChange={(e) => poner('enlace_texto', e.target.value)} />
                </Campo>
                <Campo etiqueta={def.pdf ? 'PDF del catálogo (o dirección https://…)' : 'Enlace (#catalogos, https://…)'} ancho="flex-1">
                  <div className="flex items-center gap-1">
                    <input className="gw-input flex-1" value={edit.enlace_url ?? ''} onChange={(e) => poner('enlace_url', e.target.value)} />
                    {def.pdf && (
                      <label className={`gw-btn cursor-pointer ${ocupado ? 'opacity-50' : ''}`}>
                        <ImageUp size={14} /> Subir PDF
                        <input type="file" accept="application/pdf" className="hidden" disabled={ocupado} onChange={(e) => subirPdf(e.target.files?.[0])} />
                      </label>
                    )}
                  </div>
                </Campo>
              </div>
            )}
            {def?.extras?.map((x) => (
              <Campo key={x.clave} etiqueta={x.etiqueta}>
                <input className="gw-input" value={String((edit.datos || {})[x.clave] ?? '')} onChange={(e) => ponerDato(x.clave, e.target.value)} />
              </Campo>
            ))}
            <div className="flex items-end gap-2">
              <Campo etiqueta="Desde (opcional)" ancho="w-[140px]">
                <input className="gw-input" type="date" value={edit.fecha_desde ?? ''} onChange={(e) => poner('fecha_desde', e.target.value || null)} />
              </Campo>
              <Campo etiqueta="Hasta (opcional)" ancho="w-[140px]">
                <input className="gw-input" type="date" value={edit.fecha_hasta ?? ''} onChange={(e) => poner('fecha_hasta', e.target.value || null)} />
              </Campo>
              <label className="flex items-center gap-1 pb-1 font-bold">
                <input type="checkbox" checked={edit.publicado} onChange={(e) => poner('publicado', e.target.checked)} /> Publicado
              </label>
            </div>
            <div className="mt-1 flex gap-2">
              <button type="button" className="gw-btn font-bold" disabled={ocupado} onClick={guardar}>
                <Save size={14} /> Guardar
              </button>
              {edit.id && (
                <button type="button" className="gw-btn" onClick={borrar}>
                  <Trash2 size={14} /> Borrar
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ─────────────────────────── Páginas ─────────────────────────── */

function Paginas() {
  const [filas, setFilas] = useState<WebPagina[] | null>(null)
  const [sel, setSel] = useState(0)
  const [edit, setEdit] = useState<(WebPagina & { nueva?: boolean }) | null>(null)
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null)

  async function cargar(elegir?: string) {
    const { data, error } = await supabase.from('web_pagina').select('*').order('orden').order('titulo')
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    const lista = (data ?? []) as WebPagina[]
    setFilas(lista)
    if (elegir) {
      const p = lista.find((x) => x.slug === elegir)
      if (p) setEdit({ ...p })
    }
  }
  useEffect(() => {
    cargar()
  }, [])

  const cols: Col<WebPagina>[] = [
    { key: 'tit', label: 'Página', width: 220, value: (p) => p.titulo },
    { key: 'slug', label: 'Dirección', width: 160, value: (p) => `${p.slug}.html` },
    { key: 'pub', label: 'Publicada', width: 70, value: (p) => (p.publicado ? 'Sí' : 'No') },
    { key: 'pie', label: 'En el pie', width: 70, value: (p) => (p.en_pie ? 'Sí' : 'No') },
    { key: 'por', label: 'Cambiado por', width: 110, value: (p) => p.actualizado_por ?? '' },
  ]
  const poner = (k: keyof WebPagina, v: unknown) => setEdit((e) => (e ? { ...e, [k]: v } : e))

  async function guardar() {
    if (!edit) return
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(edit.slug)) return setMsg({ texto: 'La dirección solo puede llevar minúsculas, números y guiones (p. ej. «aviso-legal»).', error: true })
    if (!edit.titulo.trim()) return setMsg({ texto: 'Falta el título.', error: true })
    const fila = { titulo: edit.titulo.trim(), contenido_html: edit.contenido_html, descripcion_seo: edit.descripcion_seo || null, en_pie: edit.en_pie, orden: Number(edit.orden) || 0, publicado: edit.publicado }
    const r = edit.nueva ? await supabase.from('web_pagina').insert({ slug: edit.slug, ...fila }) : await supabase.from('web_pagina').update(fila).eq('slug', edit.slug)
    if (r.error) return setMsg({ texto: errorTexto(r.error), error: true })
    setMsg({ texto: edit.nueva ? 'Página creada. Ojo: para que tenga dirección propia en la web hace falta su fichero en la plantilla (avísanos).' : 'Guardado.' })
    cargar(edit.slug)
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,560px)_minmax(0,1fr)] gap-2">
      <div className="flex min-h-0 flex-col gap-1.5">
        <div className="flex flex-none gap-2">
          <button type="button" className="gw-btn" onClick={() => cargar()}>
            <RefreshCw size={14} /> Actualizar
          </button>
          <button type="button" className="gw-btn" onClick={() => setEdit({ slug: '', titulo: '', contenido_html: '', descripcion_seo: '', en_pie: false, orden: 100, publicado: false, nueva: true })}>
            <Plus size={14} /> Nueva
          </button>
        </div>
        <Tabla rows={filas ?? []} cols={cols} rowKey={(p) => p.slug} sel={sel} onSel={(i) => { setSel(i); const p = (filas ?? [])[i]; setEdit(p ? { ...p } : null) }} vacio={filas ? 'Sin páginas.' : 'Cargando…'} />
        <Nota>Si una página no está publicada, la web enseña el texto que trae la plantilla.</Nota>
      </div>
      <div className="flex min-h-0 flex-col gap-1.5 border border-[var(--gw-border-light)] p-1.5">
        <Mensaje m={msg} />
        {!edit ? (
          <div className="text-[#555]">Elige una página.</div>
        ) : (
          <>
            <div className="flex flex-none gap-2">
              <Campo etiqueta="Título" ancho="flex-1">
                <input className="gw-input" value={edit.titulo} onChange={(e) => poner('titulo', e.target.value)} />
              </Campo>
              <Campo etiqueta="Dirección" ancho="w-[170px]">
                <input className="gw-input" value={edit.slug} disabled={!edit.nueva} onChange={(e) => poner('slug', e.target.value.toLowerCase())} />
              </Campo>
            </div>
            <Campo etiqueta="Descripción para Google (opcional, 1 frase)">
              <input className="gw-input" value={edit.descripcion_seo ?? ''} onChange={(e) => poner('descripcion_seo', e.target.value)} />
            </Campo>
            <label className="flex min-h-0 flex-1 flex-col gap-0.5">
              <span className="gw-label">Texto (HTML sencillo: &lt;h2&gt;, &lt;p&gt;, &lt;ul&gt;&lt;li&gt;, &lt;strong&gt;, &lt;a&gt;)</span>
              <textarea className="gw-input min-h-[200px] flex-1 font-mono text-[12px]" value={edit.contenido_html} onChange={(e) => poner('contenido_html', e.target.value)} spellCheck />
            </label>
            <div className="flex flex-none items-center gap-3">
              <label className="flex items-center gap-1 font-bold">
                <input type="checkbox" checked={edit.publicado} onChange={(e) => poner('publicado', e.target.checked)} /> Publicada
              </label>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={edit.en_pie} onChange={(e) => poner('en_pie', e.target.checked)} /> En el pie
              </label>
              <button type="button" className="gw-btn font-bold" onClick={guardar}>
                <Save size={14} /> Guardar
              </button>
              {!edit.nueva && (
                <a className="gw-btn" href={`${WEB_NUEVA_URL}/${edit.slug}.html`} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} /> Ver
                </a>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/* ─────────────────────────── Ajustes ─────────────────────────── */

interface Ajuste {
  clave: string
  valor: unknown
}

function Ajustes() {
  const [aj, setAj] = useState<Record<string, unknown> | null>(null)
  const [niveles, setNiveles] = useState<{ nivel: number; descripcion: string }[]>([])
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null)

  async function cargar() {
    const [{ data, error }, n] = await Promise.all([supabase.from('web_ajuste').select('clave, valor'), supabase.from('nivel_tarifa').select('*').order('nivel')])
    if (error) return setMsg({ texto: errorTexto(error), error: true })
    setAj(Object.fromEntries(((data ?? []) as Ajuste[]).map((a) => [a.clave, a.valor])))
    setNiveles(((n.data ?? []) as Record<string, unknown>[]).map((r) => ({ nivel: Number(r.nivel), descripcion: String(r.descripcion ?? r.nombre ?? '') })))
  }
  useEffect(() => {
    cargar()
  }, [])

  if (!aj) return <div className="text-[#555]">{msg ? <Mensaje m={msg} /> : 'Cargando…'}</div>
  const obj = (k: string) => (aj[k] && typeof aj[k] === 'object' ? (aj[k] as Record<string, unknown>) : {})
  const ponerObj = (k: string, campo: string, v: unknown) => setAj((a) => ({ ...a, [k]: { ...obj(k), [campo]: v } }))

  async function guardar() {
    const filas = Object.entries(aj ?? {}).map(([clave, valor]) => ({ clave, valor }))
    for (const f of filas) {
      const { error } = await supabase.from('web_ajuste').update({ valor: f.valor }).eq('clave', f.clave)
      if (error) return setMsg({ texto: `${f.clave}: ${errorTexto(error)}`, error: true })
    }
    setMsg({ texto: 'Ajustes guardados. Los precios de la web cambian al momento.' })
    cargar()
  }

  const tienda = obj('tienda')
  const aviso = obj('aviso_superior')
  return (
    <div className="flex min-h-0 max-w-[760px] flex-1 flex-col gap-2 overflow-auto">
      <Mensaje m={msg} />
      <fieldset className="gw-group flex flex-col gap-1.5 p-2">
        <legend className="font-bold">Precios de la web</legend>
        <div className="border border-[#c9a400] bg-[#fff8c4] p-1 text-[12px]">
          <b>Pendiente de decidir con Rober.</b> A particulares, la ley obliga a enseñar el precio final con impuestos: si la web vende a consumidores, lo correcto es «con IGIC».
        </div>
        <div className="flex items-end gap-3">
          <Campo etiqueta="Tarifa de la que sale el precio" ancho="w-[260px]">
            <select className="gw-input" value={String(aj.nivel_tarifa ?? 0)} onChange={(e) => setAj((a) => ({ ...a, nivel_tarifa: Number(e.target.value) }))}>
              {(niveles.length ? niveles : [{ nivel: 0, descripcion: 'General (PVP)' }]).map((n) => (
                <option key={n.nivel} value={n.nivel}>
                  {n.nivel} · {n.descripcion}
                </option>
              ))}
            </select>
          </Campo>
          <label className="flex items-center gap-1 pb-1">
            <input type="checkbox" checked={aj.precio_con_igic === true} onChange={(e) => setAj((a) => ({ ...a, precio_con_igic: e.target.checked }))} /> Enseñar el precio con IGIC
          </label>
        </div>
      </fieldset>
      <fieldset className="gw-group grid grid-cols-2 gap-1.5 p-2">
        <legend className="font-bold">Datos de la tienda (pie y contacto)</legend>
        {(['nombre', 'telefono', 'whatsapp', 'correo', 'direccion', 'horario'] as const).map((c) => (
          <Campo key={c} etiqueta={c.charAt(0).toUpperCase() + c.slice(1)}>
            <input className="gw-input" value={String(tienda[c] ?? '')} onChange={(e) => ponerObj('tienda', c, e.target.value)} />
          </Campo>
        ))}
      </fieldset>
      <fieldset className="gw-group flex flex-col gap-1.5 p-2">
        <legend className="font-bold">Aviso de arriba (franja verde)</legend>
        <Campo etiqueta="Texto (p. ej. «Envío gratis desde 20 €»)">
          <input className="gw-input" value={String(aviso.texto ?? '')} onChange={(e) => ponerObj('aviso_superior', 'texto', e.target.value)} />
        </Campo>
        <div className="flex items-end gap-3">
          <Campo etiqueta="Enlace (opcional)" ancho="flex-1">
            <input className="gw-input" value={String(aviso.enlace ?? '')} onChange={(e) => ponerObj('aviso_superior', 'enlace', e.target.value)} />
          </Campo>
          <label className="flex items-center gap-1 pb-1 font-bold">
            <input type="checkbox" checked={aviso.publicado === true} onChange={(e) => ponerObj('aviso_superior', 'publicado', e.target.checked)} /> Publicado
          </label>
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button type="button" className="gw-btn font-bold" onClick={guardar}>
          <Save size={14} /> Guardar ajustes
        </button>
      </div>
    </div>
  )
}
