// Fotógrafo en el MÓVIL: aprobar fotos con el dedo (Rober, 6/12/2026, nota 389 del Sr. Puente).
//
// Ruta /fotografo-movil, fuera del marco de ventanas del ERP (que en el móvil se corta). Pide el inicio de sesión
// normal del ERP, la doble verificación y la clave propia (PuertaSeguridad), igual que el escritorio.
// Seguridad en el SERVIDOR, no en los botones: leer exige fn_puede('/gestor-pedidos-proveedor') (RLS de
// foto_articulo_nuevo y del almacén «fotografo»), y Aceptar/Rechazar van por fn_fotografo_decidir, la MISMA función
// que la pantalla de escritorio (Compras → Gestor de Pedidos 2.0 → Fotos). La «mano» del Fotógrafo escribe las
// aceptadas en la siguiente pasada, como siempre. En la URL no va nada: ni claves ni códigos.
//
// Gestos: deslizar a la izquierda/derecha solo PASA de foto (siguiente/anterior). Aceptar y Rechazar son siempre un
// botón, para que un roce no apruebe una foto mala; y la última decisión se puede deshacer.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../../lib/AuthContext'
import { Check, ChevronLeft, LogOut, ChevronRight, CircleHelp, RotateCcw, SkipForward, X } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { usePermisos } from '../../../lib/PermisosContext'

interface Foto {
  id: number
  tipo: 'nuevo' | 'sustituir'
  fichero: string | null
  foto_actual_url: string | null
  proveedor_codigo: string | null
  referencia: string | null
  ean: string | null
  descripcion: string | null
  marca: string | null
  foto_ruta: string
  foto_ancho: number | null
  foto_alto: number | null
  articulo_codigo: string | null
  aviso: string | null
  rechazos: number
}
type Accion = 'aprobar' | 'descartar'
type Decision = { id: number; antes: Accion | undefined; ahora: Accion }

const PERMISO = '/gestor-pedidos-proveedor'

/** La foto «actual» se lee del artículo, no de la copia guardada al crear la ficha: esa copia apuntaba al .jpg,
 *  que se borra cuando el espejo pone la .webp (y entonces se veía rota). */
export async function conFotoDeHoy<T extends { articulo_codigo: string | null; foto_actual_url: string | null }>(fs: T[]): Promise<T[]> {
  const codigos = [...new Set(fs.map((f) => f.articulo_codigo).filter((c): c is string => !!c))]
  if (!codigos.length) return fs
  const hoy: Record<string, string | null> = {}
  for (let k = 0; k < codigos.length; k += 200) {
    const { data } = await supabase.from('articulo').select('codigo_interno, imagen_url').in('codigo_interno', codigos.slice(k, k + 200))
    for (const a of (data ?? []) as { codigo_interno: string; imagen_url: string | null }[]) hoy[a.codigo_interno] = a.imagen_url
  }
  return fs.map((f) => (f.articulo_codigo && f.articulo_codigo in hoy ? { ...f, foto_actual_url: hoy[f.articulo_codigo] ?? f.foto_actual_url } : f))
}

export function FotografoMovil() {
  const { cargando: cargandoPermisos, tiene } = usePermisos()
  const [fotos, setFotos] = useState<Foto[] | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [i, setI] = useState(0)
  // Lo decidido en esta visita: la foto SIGUE en la lista para poder volver atrás y cambiarla (Rober, 6/12).
  const [decididas, setDecididas] = useState<Record<number, Accion>>({})
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [ultima, setUltima] = useState<Decision | null>(null)
  const [ayuda, setAyuda] = useState(false)
  const [desliz, setDesliz] = useState(0)
  const inicio = useRef<{ x: number; y: number } | null>(null)

  const cargar = useCallback(async () => {
    setError(null)
    const { data, error: e } = await supabase
      .from('foto_articulo_nuevo')
      .select('id, tipo, fichero, foto_actual_url, proveedor_codigo, referencia, ean, descripcion, marca, foto_ruta, foto_ancho, foto_alto, articulo_codigo, aviso, rechazos')
      .eq('estado', 'revisar')
      .not('foto_ruta', 'is', null)
      .order('creado_en', { ascending: true })
      .limit(500)
    if (e) return setError(e.message)
    const fs = await conFotoDeHoy((data ?? []) as Foto[])
    setFotos(fs)
    setI(0)
    setDecididas({})
    setUltima(null)
    if (fs.length) {
      const { data: firmadas } = await supabase.storage.from('fotografo').createSignedUrls(fs.map((f) => f.foto_ruta), 3600)
      const m: Record<string, string> = {}
      for (const s of firmadas ?? []) if (s.path && s.signedUrl) m[s.path] = s.signedUrl
      setUrls(m)
    }
  }, [])

  useEffect(() => {
    if (!cargandoPermisos && tiene(PERMISO)) void cargar()
  }, [cargandoPermisos, tiene, cargar])

  const lista = fotos ?? []
  const actual = lista[i] as Foto | undefined
  const url = actual ? urls[actual.foto_ruta] : undefined

  // Precargar la siguiente para que pase sin esperar.
  const siguienteUrl = lista[i + 1] ? urls[lista[i + 1].foto_ruta] : undefined
  useEffect(() => {
    if (siguienteUrl) new Image().src = siguienteUrl
  }, [siguienteUrl])

  const pendientes = lista.filter((f) => !decididas[f.id]).length
  const hechas = lista.length - pendientes

  // Pasar de foto: sin dar la vuelta (desde la primera no salta a la última).
  const mover = useCallback((paso: number) => {
    setError(null)
    setI((x) => Math.min(Math.max(x + paso, 0), Math.max(lista.length - 1, 0)))
  }, [lista.length])

  // Siguiente sin decidir, hacia delante y, si no hay, desde el principio. null = ya no queda ninguna.
  const siguientePendiente = useCallback((desde: number, hechasYa: Record<number, Accion>) => {
    for (let k = desde + 1; k < lista.length; k++) if (!hechasYa[lista[k].id]) return k
    for (let k = 0; k <= desde && k < lista.length; k++) if (!hechasYa[lista[k].id]) return k
    return null
  }, [lista])

  const saltar = useCallback(() => {
    setError(null)
    const k = siguientePendiente(i, decididas)
    if (k !== null && k !== i) setI(k)
    else mover(1)
  }, [siguientePendiente, i, decididas, mover])

  const decidir = useCallback(async (accion: Accion) => {
    if (!actual || ocupado) return
    const antes = decididas[actual.id]
    if (antes === accion) return saltar()
    setOcupado(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_fotografo_decidir', { p_id: actual.id, p_accion: accion, p_articulo: null, p_ruta: actual.foto_ruta })
    setOcupado(false)
    if (e) return setError(e.message)
    const nuevas = { ...decididas, [actual.id]: accion }
    setDecididas(nuevas)
    setUltima({ id: actual.id, antes, ahora: accion })
    const k = siguientePendiente(i, nuevas)
    if (k !== null) setI(k)
  }, [actual, ocupado, decididas, saltar, siguientePendiente, i])

  const deshacer = useCallback(async () => {
    if (!ultima || ocupado) return
    setOcupado(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_fotografo_decidir', { p_id: ultima.id, p_accion: ultima.antes ?? 'reabrir', p_articulo: null, p_ruta: lista.find((f) => f.id === ultima.id)?.foto_ruta ?? null })
    setOcupado(false)
    if (e) return setError(e.message)
    setDecididas((d) => {
      const copia = { ...d }
      if (ultima.antes) copia[ultima.id] = ultima.antes
      else delete copia[ultima.id]
      return copia
    })
    const k = lista.findIndex((f) => f.id === ultima.id)
    if (k >= 0) setI(k)
    setUltima(null)
  }, [ultima, ocupado, lista])

  // Teclado (por si se usa en una tableta con teclado): ← → pasan, A acepta, R rechaza.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') mover(1)
      else if (e.key === 'ArrowLeft') mover(-1)
      else if (e.key.toLowerCase() === 'a') void decidir('aprobar')
      else if (e.key.toLowerCase() === 'r') void decidir('descartar')
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [mover, decidir])

  const titulo = useMemo(() => {
    if (!actual) return ''
    return actual.descripcion?.trim() || actual.fichero || actual.referencia || `Foto ${actual.id}`
  }, [actual])

  if (cargandoPermisos) return <Pantalla><p className="p-6 text-center text-[16px] text-[#5b6680]">Cargando…</p></Pantalla>
  if (!tiene(PERMISO)) {
    return (
      <Pantalla>
        <div className="m-4 rounded-2xl border border-[#f3c4bd] bg-white p-5 text-[16px]">
          <p className="font-bold text-[#b02a2a]">No tienes permiso para aprobar fotos</p>
          <p className="mt-1 text-[#5b6680]">Hace falta el permiso «Gestor de Pedidos a Proveedor». Pídeselo a un administrador (Archivo → Grupos de Acceso).</p>
        </div>
      </Pantalla>
    )
  }

  const pequena = actual?.foto_ancho != null && actual.foto_alto != null && (actual.foto_ancho < 600 || actual.foto_alto < 600)

  return (
    <Pantalla
      contador={fotos ? `Quedan ${pendientes}` : ''}
      onAyuda={() => setAyuda((v) => !v)}
      ayudaAbierta={ayuda}
    >
      {ayuda && (
        <div className="mx-3 mt-3 rounded-2xl border border-[#e1e7f3] bg-white p-4 text-[15px] leading-relaxed">
          <p className="font-bold">Operativa</p>
          <ul className="mt-1 list-disc pl-5 text-[#3b4660]">
            <li>Salen las fotos que el Fotógrafo ha dejado «para revisar», de una en una.</li>
            <li><b>Aceptar</b> si es el mismo artículo y la foto es buena. <b>Rechazar</b> si no sirve. <b>Saltar</b> la deja para luego.</li>
            <li>Desliza el dedo (o usa las flechas) para ir a la foto siguiente o volver a la anterior sin decidir.</li>
            <li>Las que ya has decidido siguen en la lista con su etiqueta: vuelve atrás y pulsa el otro botón para cambiarla. <b>Deshacer</b> anula la última.</li>
            <li><b>Rechazar</b>: la foto propuesta no se usa y la que había no se toca. El Fotógrafo busca otra él solo (una vez, sin repetir la rechazada) y la deja aquí para revisar; esa ya nunca se aprueba sola. Si también la rechazas, sigue en «Pendientes» en el ordenador para buscarla a mano.</li>
            <li><b>Salir</b> cierra la sesión. Desde aquí no se entra al resto del ERP, y la sesión se cierra sola si el móvil se queda sin usar (el mismo tiempo que en el ordenador).</li>
            <li>Es la misma aprobación que en el ordenador (Compras → Gestor de Pedidos 2.0 → Fotos): las aceptadas pasan a la carpeta del servidor en la siguiente pasada del Fotógrafo.</li>
          </ul>
        </div>
      )}

      {error && <p role="alert" className="mx-3 mt-3 rounded-xl bg-[#fdecea] px-3 py-2 text-[15px] font-semibold text-[#b02a2a]">{error}</p>}

      {fotos === null && !error && <p className="p-6 text-center text-[16px] text-[#5b6680]">Cargando fotos…</p>}

      {fotos !== null && lista.length > 0 && pendientes === 0 && (
        <div className="mx-3 mt-3 flex items-center gap-3 rounded-2xl border border-[#bfe3c9] bg-[#e3f4e8] p-3 text-[15px]">
          <Check size={26} className="shrink-0 text-[#1e7a3c]" aria-hidden />
          <p className="flex-1"><b>¡Ya no queda ninguna!</b> Has revisado {hechas} {hechas === 1 ? 'foto' : 'fotos'}. Puedes volver atrás para cambiar alguna.</p>
          <button type="button" onClick={() => void cargar()} className="h-11 shrink-0 rounded-full border border-[#1e7a3c] px-3 font-semibold text-[#1e7a3c]">Recargar</button>
        </div>
      )}

      {fotos !== null && !actual && (
        <div className="m-4 flex flex-col items-center gap-3 rounded-2xl border border-[#e1e7f3] bg-white p-6 text-center">
          <Check size={40} className="text-[#1e7a3c]" aria-hidden />
          <p className="text-[18px] font-bold">No queda ninguna foto por revisar</p>
          {hechas > 0 && <p className="text-[15px] text-[#5b6680]">Has revisado {hechas} {hechas === 1 ? 'foto' : 'fotos'}.</p>}
          <button type="button" onClick={() => void cargar()} className="mt-2 h-12 rounded-full border border-[#d5dcec] px-5 text-[16px] font-semibold">Volver a mirar</button>
        </div>
      )}

      {actual && (
        <div className="flex flex-1 flex-col">
          <div
            className="relative bg-white touch-pan-y select-none"
            onTouchStart={(e) => { inicio.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
            onTouchMove={(e) => {
              if (!inicio.current) return
              const dx = e.touches[0].clientX - inicio.current.x
              const dy = e.touches[0].clientY - inicio.current.y
              if (Math.abs(dx) > Math.abs(dy)) setDesliz(dx)
            }}
            onTouchEnd={() => {
              if (Math.abs(desliz) > 70) mover(desliz < 0 ? 1 : -1)
              setDesliz(0)
              inicio.current = null
            }}
          >
            <div className="flex aspect-square max-h-[48dvh] w-full items-center justify-center overflow-hidden transition-transform duration-150"
              style={{ transform: desliz ? `translateX(${desliz}px)` : undefined, transitionDuration: desliz ? '0ms' : undefined }}>
              {url ? <img src={url} alt={`Foto propuesta: ${titulo}`} className="h-full w-full object-contain" draggable={false} />
                : <span className="text-[15px] text-[#7a849c]">Cargando foto…</span>}
            </div>
            {decididas[actual.id] ? (
              <span className={`absolute left-3 top-3 flex items-center gap-1 rounded-full px-3 py-1 text-[14px] font-bold text-white ${decididas[actual.id] === 'aprobar' ? 'bg-[#1e7a3c]' : 'bg-[#c42b1c]'}`}>
                {decididas[actual.id] === 'aprobar' ? <><Check size={16} aria-hidden /> Aceptada</> : <><X size={16} aria-hidden /> {actual.rechazos === 0 ? 'Rechazada · busca otra' : 'Rechazada'}</>}
              </span>
            ) : (
              <span className="absolute left-3 top-3 rounded-full bg-[#1d3a8a] px-3 py-1 text-[13px] font-bold text-white">Propuesta</span>
            )}
            <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[13px] font-semibold text-[#3b4660] shadow-sm">{i + 1} / {lista.length}</span>
            {lista.length > 1 && (
              <>
                <button type="button" aria-label="Foto anterior" disabled={i === 0} onClick={() => mover(-1)} className="absolute left-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 shadow disabled:opacity-30"><ChevronLeft size={24} aria-hidden /></button>
                <button type="button" aria-label="Foto siguiente" disabled={i >= lista.length - 1} onClick={() => mover(1)} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 shadow disabled:opacity-30"><ChevronRight size={24} aria-hidden /></button>
              </>
            )}
          </div>

          <div className="flex gap-3 px-3 pb-3 pt-3">
            <figure className="flex w-[96px] shrink-0 flex-col items-center">
              <div className="flex h-[96px] w-[96px] items-center justify-center overflow-hidden rounded-xl border border-[#e1e7f3] bg-white">
                {actual.foto_actual_url
                  ? <img src={actual.foto_actual_url} alt={`Foto actual: ${titulo}`} className="h-full w-full object-contain" />
                  : <span className="px-1 text-center text-[12px] text-[#7a849c]">Sin foto actual</span>}
              </div>
              <figcaption className="mt-1 text-[12px] font-semibold text-[#5b6680]">Actual</figcaption>
            </figure>
            <div className="min-w-0 flex-1">
              <p className="text-[17px] font-bold leading-snug">{titulo}</p>
              <p className="mt-0.5 text-[14px] text-[#5b6680]">
                {actual.articulo_codigo ? <>Código <b className="text-[#1b2540]">{actual.articulo_codigo}</b></> : <>Ref. <span className="font-mono">{actual.referencia}</span></>}
                {actual.marca && <> · {actual.marca}</>}
              </p>
              {actual.foto_ancho != null && <p className={`text-[13px] ${pequena ? 'font-semibold text-[#7a3e00]' : 'text-[#5b6680]'}`}>{actual.foto_ancho} × {actual.foto_alto} px{pequena ? ' · pequeña' : ''}</p>}
            </div>
          </div>
          {actual.rechazos > 0 && <p className="mx-3 mt-2 rounded-xl bg-[#eef3ff] px-3 py-2 text-[14px] text-[#1d3a8a]">Segunda foto: la primera que trajo el Fotógrafo ya se rechazó. Si esta tampoco vale, queda para buscarla a mano.</p>}
          {actual.aviso && <p className="mx-3 mt-2 rounded-xl bg-[#fff8e1] px-3 py-2 text-[14px] text-[#6b4a00]">{actual.aviso}</p>}
        </div>
      )}

      {actual && (
        <div className="sticky bottom-0 mt-auto border-t border-[#e1e7f3] bg-[#f4f6fb]/95 px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          {ultima && (
            <button type="button" onClick={() => void deshacer()} disabled={ocupado}
              className="mb-2 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#d5dcec] bg-white text-[15px] font-semibold disabled:opacity-50">
              <RotateCcw size={18} aria-hidden /> Deshacer «{ultima.ahora === 'aprobar' ? 'Aceptar' : 'Rechazar'}»
            </button>
          )}
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
            <button type="button" onClick={() => void decidir('descartar')} disabled={ocupado}
              className="flex h-16 items-center justify-center gap-2 rounded-2xl bg-[#c42b1c] text-[18px] font-bold text-white active:scale-[0.97] disabled:opacity-50">
              <X size={24} aria-hidden /> Rechazar
            </button>
            <button type="button" onClick={saltar} disabled={ocupado || lista.length < 2} aria-label="Saltar"
              className="flex h-16 w-16 flex-col items-center justify-center rounded-2xl border border-[#d5dcec] bg-white text-[12px] font-semibold text-[#3b4660] active:scale-[0.97] disabled:opacity-40">
              <SkipForward size={22} aria-hidden /> Saltar
            </button>
            <button type="button" onClick={() => void decidir('aprobar')} disabled={ocupado}
              className="flex h-16 items-center justify-center gap-2 rounded-2xl bg-[#1e7a3c] text-[18px] font-bold text-white active:scale-[0.97] disabled:opacity-50">
              <Check size={24} aria-hidden /> Aceptar
            </button>
          </div>
        </div>
      )}
    </Pantalla>
  )
}

function Pantalla({ children, contador, onAyuda, ayudaAbierta }: { children: React.ReactNode; contador?: string; onAyuda?: () => void; ayudaAbierta?: boolean }) {
  const { signOut } = useAuth()
  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#f4f6fb] font-sans text-[#1b2540]">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-[#e1e7f3] bg-white px-3 py-2 pt-[max(8px,env(safe-area-inset-top))]">
        <button type="button" onClick={() => void signOut()} className="flex h-11 items-center gap-1 rounded-full pr-2 text-[15px] font-semibold text-[#1d3a8a]" aria-label="Salir: cerrar la sesión">
          <LogOut size={20} aria-hidden /> Salir
        </button>
        <h1 className="flex-1 truncate text-[17px] font-bold">Aprobar fotos</h1>
        {contador && <span className="rounded-full bg-[#e6eefc] px-3 py-1 text-[14px] font-bold text-[#1d3a8a]" aria-live="polite">{contador}</span>}
        {onAyuda && (
          <button type="button" onClick={onAyuda} aria-expanded={ayudaAbierta} aria-label="Operativa" className="flex h-11 w-11 items-center justify-center rounded-full text-[#1d3a8a]">
            <CircleHelp size={22} aria-hidden />
          </button>
        )}
      </header>
      {children}
    </div>
  )
}
