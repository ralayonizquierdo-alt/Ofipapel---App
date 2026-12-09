import { useEffect, useState } from 'react'
import { FolderOpen } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { GwCheck, GwDate, GwField, GwInput, GwRadio, GwSelect, GwTextArea } from '../../../components/gw'
import type { Articulo } from '../types'

interface TabProps {
  articulo: Articulo
  editing: boolean
  onChange: (patch: Partial<Articulo>) => void
}

const text = (v: string) => (v === '' ? null : v)

const MODOS_IMAGEN = [
  { value: 0, label: 'Tamaño real' },
  { value: 1, label: 'Tamaño ajustado' },
  { value: 2, label: 'Rellenar marco' },
]

// Ancho y alto de una foto, leídos en el navegador.
function medidas(file: File): Promise<{ ancho: number; alto: number } | null> {
  return new Promise((res) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { res({ ancho: img.naturalWidth, alto: img.naturalHeight }); URL.revokeObjectURL(url) }
    img.onerror = () => { res(null); URL.revokeObjectURL(url) }
    img.src = url
  })
}

// Sube la foto por el camino del Fotógrafo (Rober, 8/12/2026; migración 20261219w): almacén «fotografo» →
// fn_fotografo_foto → aprobada. La «mano» la encuadra (cuadrado blanco de 800 px) y la deja en la carpeta de imágenes
// del servidor como <código>.jpg; de ahí pasa sola a la web y a la ficha. Esta pantalla no escribe en GeminisWin.
async function subirFotoArticulo(codigo: string, file: File): Promise<string> {
  const ext = (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace('jpeg', 'jpg')
  if (!['jpg', 'png', 'webp'].includes(ext)) throw new Error('La foto tiene que ser JPG, PNG o WebP.')
  const m = await medidas(file)
  if (!m) throw new Error('No se puede leer esa imagen.')
  const { data: id, error: ep } = await supabase.rpc('fn_fotografo_preparar_articulo', { p_articulo: codigo })
  if (ep) throw new Error(ep.message)
  const ruta = `${id}/${Date.now()}.${ext}`
  const { error: eu } = await supabase.storage.from('fotografo').upload(ruta, file, { contentType: file.type || 'image/jpeg' })
  if (eu) throw new Error(eu.message)
  const { error: ef } = await supabase.rpc('fn_fotografo_foto', { p_id: id, p_ruta: ruta, p_fuente: 'manual', p_origen_url: null, p_ancho: m.ancho, p_alto: m.alto, p_revision: null })
  if (ef) throw new Error(ef.message)
  const { error: ed } = await supabase.rpc('fn_fotografo_decidir', { p_id: id, p_accion: 'aprobar', p_articulo: null, p_ruta: ruta })
  if (ed) throw new Error(ed.message)
  return m.ancho < 600 || m.alto < 600
    ? `Foto enviada, pero es pequeña (${m.ancho} × ${m.alto} px) y puede verse borrosa. En unos minutos estará en la carpeta del servidor, ya encuadrada.`
    : 'Foto enviada. En unos minutos estará en la carpeta del servidor, ya encuadrada (cuadrado blanco con margen), y después en la web.'
}

const ENERGY = ['', 'A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G']

export function TabImagen({ articulo, editing, onChange }: TabProps) {
  const [subiendo, setSubiendo] = useState(false)
  const [msg, setMsg] = useState<{ texto: string; error?: boolean } | null>(null)
  // La foto nueva tarda en llegar a la ficha: la «mano» la deja en la carpeta del servidor y luego el espejo la sube
  // a la web (en su siguiente pasada). Mientras tanto se enseña aquí la que se ha enviado, con un aviso.
  const [nueva, setNueva] = useState<{ url: string; estado: string } | null>(null)
  const [recarga, setRecarga] = useState(0)
  useEffect(() => {
    let vivo = true
    const codigo = articulo.codigo_interno
    if (!codigo) { setNueva(null); return }
    void (async () => {
      const { data } = await supabase.from('foto_articulo_nuevo').select('foto_ruta, estado, aprobada_en, escrita_en')
        .eq('articulo_codigo', codigo).in('estado', ['emparejada', 'escrita']).not('foto_ruta', 'is', null)
        .gte('aprobada_en', new Date(Date.now() - 6 * 3600_000).toISOString())
        .order('aprobada_en', { ascending: false }).limit(1)
      const fila = data?.[0] as { foto_ruta: string; estado: string; escrita_en: string | null } | undefined
      // Ya escrita y la ficha cambiada después: el espejo ya trajo la foto nueva, se enseña la de la ficha.
      const yaLlego = fila?.escrita_en && articulo.actualizado_en && articulo.actualizado_en > fila.escrita_en
      if (!fila || yaLlego) { if (vivo) setNueva(null); return }
      const { data: firmada } = await supabase.storage.from('fotografo').createSignedUrl(fila.foto_ruta, 3600)
      if (vivo) setNueva(firmada?.signedUrl ? { url: firmada.signedUrl, estado: fila.estado } : null)
    })()
    return () => { vivo = false }
  }, [articulo.codigo_interno, articulo.actualizado_en, recarga])
  const fit = articulo.imagen_modo === 0 ? 'object-none' : articulo.imagen_modo === 2 ? 'object-fill' : 'object-contain'
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[minmax(0,1fr)_140px] gap-1">
        <div className="relative h-[230px] overflow-hidden border border-[var(--gw-border)] bg-[var(--gw-face)]" title="IMAGEN">
          {nueva ? (
            <>
              <img src={nueva.url} alt={articulo.descripcion} className={`h-full w-full ${fit}`} />
              <span className="absolute inset-x-0 bottom-0 bg-[#fff8e1] px-1 text-[11px] font-bold text-[#6b4a00]">
                {nueva.estado === 'escrita' ? 'Foto nueva: ya en la carpeta del servidor; llega a la web en la próxima pasada del espejo.' : 'Foto nueva: esperando a que la «mano» la deje en la carpeta del servidor.'}
              </span>
            </>
          ) : articulo.imagen_url ? (
            <img src={articulo.imagen_url} alt={articulo.descripcion} className={`h-full w-full ${fit}`} />
          ) : (
            <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
              <line x1="0" y1="0" x2="100" y2="100" stroke="#8a8a8a" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
              <line x1="100" y1="0" x2="0" y2="100" stroke="#8a8a8a" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />
            </svg>
          )}
        </div>
        <div className="flex flex-col">
          <span className="gw-label">Ver Imagen a ...</span>
          <div className="flex flex-col gap-0.5 border border-[var(--gw-border-light)] p-1">
            {MODOS_IMAGEN.map((m) => (
              <GwRadio
                key={m.value}
                name="articulo-imagen-modo"
                label={m.label}
                checked={articulo.imagen_modo === m.value}
                disabled={!editing}
                onChange={() => onChange({ imagen_modo: m.value })}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="flex">
        <GwInput title="IMAGEN" value={articulo.imagen_url ?? ''} onChange={(e) => onChange({ imagen_url: text(e.target.value) })} disabled={!editing} />
        <label
          className={`gw-btn flex-none cursor-pointer px-1.5 ${subiendo || !articulo.codigo_interno ? 'pointer-events-none opacity-50' : ''}`}
          title="Cambiar la foto: elige una del móvil o del ordenador. Se encuadra sola y va a la carpeta de imágenes del servidor."
        >
          <FolderOpen size={14} className="text-[#b8860b]" />
          <span className="sr-only">Cambiar la foto</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file || !articulo.codigo_interno) return
              setSubiendo(true)
              setMsg(null)
              try {
                setMsg({ texto: await subirFotoArticulo(articulo.codigo_interno, file) })
                setRecarga((n) => n + 1)
              } catch (er) {
                setMsg({ texto: er instanceof Error ? er.message : 'No se pudo subir la foto.', error: true })
              } finally {
                setSubiendo(false)
              }
            }}
          />
        </label>
      </div>
      {subiendo && <p role="status" className="text-[12px]">Subiendo la foto…</p>}
      {msg && <p role={msg.error ? 'alert' : 'status'} className={`text-[12px] font-bold ${msg.error ? 'text-[#c42b1c]' : 'text-[#127a12]'}`}>{msg.texto}</p>}
      <p className="text-[11px] text-[var(--gw-text-dim,#555)]">Para cambiar la foto pulsa la carpeta amarilla y elige una (mismo producto, 600 px o más, fondo blanco). No hace falta ajustarla.</p>
    </div>
  )
}

export function TabWeb({ articulo, editing, onChange }: TabProps) {
  const dis = !editing
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[236px_minmax(0,1fr)] items-start gap-3">
        <fieldset className="gw-group">
          <legend>
            <GwCheck
              label="Artículo publicado en la Web"
              checked={articulo.web_publicado}
              onChange={(v) => onChange({ web_publicado: v })}
              disabled={dis}
            />
          </legend>
          <fieldset className="gw-group">
            <legend>Opciones de envío</legend>
            <div className="flex flex-col gap-0.5">
              <GwCheck label="No Enviar Imagen" checked={articulo.web_sin_imagen} onChange={(v) => onChange({ web_sin_imagen: v })} disabled={dis} />
              <GwCheck
                label="No Enviar Observaciones"
                checked={articulo.web_sin_observaciones}
                onChange={(v) => onChange({ web_sin_observaciones: v })}
                disabled={dis}
              />
              <GwCheck
                label="Enviar la Descripción Corta"
                checked={articulo.web_descripcion_corta_envio}
                onChange={(v) => onChange({ web_descripcion_corta_envio: v })}
                disabled={dis}
              />
              <GwCheck
                label="No Enviar Inform. de Ofertas"
                checked={articulo.web_sin_oferta}
                onChange={(v) => onChange({ web_sin_oferta: v })}
                disabled={dis}
              />
            </div>
          </fieldset>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="gw-label">Fecha de baja:</span>
            <GwDate title="WEB_F_BAJA" className="min-w-0 flex-1" value={articulo.web_fecha_baja} onChange={(v) => onChange({ web_fecha_baja: v })} disabled={dis} />
          </div>
        </fieldset>
        <div className="flex min-w-0 flex-col gap-1 pt-1">
          <GwField label="Descripción para la Web">
            <GwTextArea
              title="WEBDESCRIP"
              rows={3}
              value={articulo.web_descripcion ?? ''}
              onChange={(e) => onChange({ web_descripcion: text(e.target.value) })}
              disabled={dis}
            />
          </GwField>
          <div className="grid grid-cols-[64px_minmax(0,1fr)_70px_110px] items-end gap-1.5">
            <GwField label="WebId:">
              <GwInput
                title="WEBIDLINK"
                className="gw-num"
                value={articulo.web_id_link ?? 0}
                onChange={(e) => onChange({ web_id_link: e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')) })}
                disabled={dis}
              />
            </GwField>
            <GwField label="Fabricante:">
              <GwInput title="WEBFABRICA" value={articulo.web_fabricante ?? ''} onChange={(e) => onChange({ web_fabricante: text(e.target.value) })} disabled={dis} />
            </GwField>
            <GwField label="Energy">
              <GwSelect
                title="ENERGY"
                value={articulo.etiqueta_energetica ?? ''}
                onChange={(e) => onChange({ etiqueta_energetica: text(e.target.value) })}
                disabled={dis}
              >
                {[...ENERGY, ...(articulo.etiqueta_energetica && !ENERGY.includes(articulo.etiqueta_energetica) ? [articulo.etiqueta_energetica] : [])].map(
                  (e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ),
                )}
              </GwSelect>
            </GwField>
            <button
              type="button"
              title="WEBDESTACA"
              disabled={dis}
              onClick={() => onChange({ web_destacado: !articulo.web_destacado })}
              className="gw-btn h-[34px] justify-start gap-1 px-1.5 text-left leading-tight disabled:!opacity-100 disabled:!text-[var(--gw-text)]"
            >
              <span className={`font-bold ${articulo.web_destacado ? 'text-[#127a12]' : 'text-[#c42b1c]'}`}>{articulo.web_destacado ? '✓' : '×'}</span>
              <span>
                Artículo
                <br />
                Destacado
              </span>
            </button>
          </div>
        </div>
      </div>
      <GwField label="Categoria">
        <GwTextArea title="WEBCATEGOR" rows={1} value={articulo.web_categoria ?? ''} onChange={(e) => onChange({ web_categoria: text(e.target.value) })} disabled={dis} />
      </GwField>
      <GwField label="Dirección Web (URL)">
        <GwTextArea title="WEBURL" rows={2} value={articulo.web_url ?? ''} onChange={(e) => onChange({ web_url: text(e.target.value) })} disabled={dis} />
      </GwField>
      <GwField label="Observaciones para la Web">
        <GwTextArea
          title="WEBOBSERV"
          rows={3}
          value={articulo.web_observaciones ?? ''}
          onChange={(e) => onChange({ web_observaciones: text(e.target.value) })}
          disabled={dis}
        />
      </GwField>
    </div>
  )
}
