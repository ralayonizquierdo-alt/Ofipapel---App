import { useEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import { GwAppIcon, GwWindow } from './gw'
import { MenuBar } from './shell/MenuBar'
import { gestorMovilUsado, volverAGestorMovil } from './shell/GestorMovilShell'
import { QuickBar, useLadoBarra } from './shell/QuickBar'
import { COLORES_DEFECTO } from '../lib/catalogoParametros'
import { colorDePantalla, type MapaColores } from '../lib/coloresPantallas'
import { cargarParametros, useParametro, valorParametro } from '../lib/parametros'
import { AvisoVersion } from './shell/AvisoVersion'
import { AvisoConformidad } from './shell/AvisoConformidad'
import { AvisoAuditoria } from './shell/AvisoAuditoria'
import { BotonHistorial } from '../pages/archivo/HistorialAuditoria'
import { MENUS, esAccionUtilidad, isEnabled, windowTitle, type MenuEntry, type MenuItem } from './shell/menus'
import { ahoraTrabajo, ejercicioTrabajo, useSesionTrabajo, volverPeriodoEnCurso } from '../lib/sesionTrabajo'
import { NexaAsistente } from '../nexa/NexaAsistente'
import { AcercaDeDialog } from './shell/AcercaDeDialog'
import { EdicionHerramientas, IndicadorVerComo, lanzarEdicion } from './shell/EdicionHerramientas'
import { SinPermiso, usePermisos } from '../lib/PermisosContext'
import { areaActual, areaElegida, cambiarAreaYRecargar, opcionesPropias, rutaEnArea, ultimaArea, type Area } from '../lib/areaTrabajo'
import { BotonesAreaCabecera, SelectorArea, tituloArea } from './shell/SelectorArea'
import { CierreInactividad } from './shell/CierreInactividad'
import { ProtectorNexa } from './shell/ProtectorNexa'
import { AvisoDevoluciones } from './shell/AvisoDevoluciones'
import { GloboTareas } from './shell/MisTareas'
import { ControlAcceso } from './shell/ControlAcceso'
import { apuntarPantalla, instalarRegistroUso } from '../lib/registroUso'
import { NuevaIncidencia } from '../pages/archivo/IncidenciasPage'
import { comboDeEvento, instalarCtrlIntroLista, instalarIntroAvanza, modalAlPulsar, normalizarAtajo } from './gw/teclado'
import { ListaGenerica } from './gw/ListaGenerica'

/** Atajos de menú que no gestiona Layout: los de edición los hace el navegador en el campo;
 *  Ctrl+F/H/O, EdicionHerramientas; Ctrl+P, GenerarPeticionHost. */
const ATAJOS_PROPIOS = new Set<string>(['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'selectAll', 'find', 'replace', 'cambiar-grupo', 'generar-peticion'])

// Ventana principal con el aspecto de GeminisWin: franja de título, barra de menús,
// barra lateral de accesos rápidos, área MDI gris con la ventana activa y barra de estado.
export function Layout() {
  const { session, signOut } = useAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [empresa, setEmpresa] = useState('')
  const [hint, setHint] = useState<string | null>(null)
  const [ayuda, setAyuda] = useState<string | null>(null)
  const title = windowTitle(pathname)
  const [ladoBarra, setLadoBarra] = useLadoBarra()
  const { search } = useLocation()
  const [acercaDe, setAcercaDe] = useState(false)
  const [avisarFallo, setAvisarFallo] = useState(false)
  const sesion = useSesionTrabajo()
  const coloresSeccion = useParametro<boolean>('local.colores_seccion') !== false
  const mapaColores = useParametro<MapaColores | null>('apariencia.colores') ?? COLORES_DEFECTO
  const tamano = Number(useParametro<string>('local.tamano_letra') ?? '100') || 100
  // Apariencia: tamaño de las pantallas (Parámetros Locales → Apariencia).
  useEffect(() => {
    document.body.style.zoom = tamano === 100 ? '' : String(tamano / 100)
  }, [tamano])
  // Registro de uso (Archivo → Uso por Operario): minutos con actividad, descargas e impresiones…
  useEffect(() => instalarRegistroUso(), [])
  // …y cada pantalla que se abre.
  useEffect(() => {
    apuntarPantalla(pathname, title)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])
  const salir = () => {
    if (valorParametro('local.confirmar_salir') !== false && !confirm('¿Salir del programa?')) return
    signOut()
  }
  // Consultando un periodo cerrado: los botones de alta, modificación y borrado se apagan (index.css).
  useEffect(() => {
    document.body.classList.toggle('gw-solo-consulta', sesion.consulta != null)
  }, [sesion.consulta])

  // Menú Ventana. El ERP enseña una sola ventana a la vez (la ruta), así que se lleva la lista
  // de ventanas abiertas en la sesión, en el orden en que se abrieron, cada una con la última
  // dirección visitada (vuelve al mismo registro). Recorrer (Ctrl+F1) pasa a la siguiente, como
  // Ctrl+F6 en las ventanas MDI; Ocultar la quita de la vista sin sacarla de la lista; Borrar
  // (y la X de la ventana) la cierra; Mostrar todo vuelve a enseñar la última ocultada.
  const [ventanas, setVentanas] = useState<{ title: string; to: string }[]>([])
  const [oculta, setOculta] = useState<string | null>(null)
  useEffect(() => {
    if (!title || pathname === '/caja/entrada' || pathname === '/caja/salida') return
    const to = pathname + search
    setVentanas((vs) => {
      const i = vs.findIndex((v) => v.title === title)
      if (i < 0) return [...vs, { title, to }].slice(-9)
      if (vs[i].to === to) return vs
      return vs.map((v, j) => (j === i ? { ...v, to } : v))
    })
    setOculta(null)
  }, [title, pathname, search])
  const ventanasRef = useRef(ventanas)
  ventanasRef.current = ventanas
  const actualRef = useRef({ title, oculta })
  actualRef.current = { title, oculta }

  function cerrarVentana(ocultar: boolean) {
    const { title: t } = actualRef.current
    if (!t) return
    const v = ventanasRef.current.find((x) => x.title === t)
    if (ocultar) setOculta(v?.to ?? null)
    else setVentanas((vs) => vs.filter((x) => x.title !== t))
    // Ventanas independientes (Rober, 9/12/2026): cerrar un pedido abierto desde el Gestor 2.0 vuelve al Gestor (la
    // última ventana que sigue abierta), no deja el escritorio vacío como si se hubieran cerrado las dos.
    const quedan = ventanasRef.current.filter((x) => x.title !== t)
    navigate(quedan.length ? quedan[quedan.length - 1].to : '/')
  }
  // Dos pantallas a la vez (Rober, 9/12/2026: Control de Repartos y Repartidores): el ERP enseña una ventana cada
  // vez, así que la segunda se abre en otra ventana del navegador, con la misma sesión (se puede llevar a otro monitor).
  function abrirAparte(to: string) {
    const url = `${location.origin}${import.meta.env.BASE_URL.replace(/\/$/, '')}${to}`
    const w = Math.round(window.screen.availWidth * 0.7)
    const h = Math.round(window.screen.availHeight * 0.8)
    const v = window.open(url, '_blank', `popup,width=${w},height=${h},left=${window.screenX + 40},top=${window.screenY + 40}`)
    if (!v) window.open(url, '_blank')
  }
  // «Salir» de la barra de registros (GwRecordBar) cierra la ventana igual que la X.
  useEffect(() => {
    const h = () => cerrarVentana(false)
    window.addEventListener('erp:cerrar-ventana', h)
    return () => window.removeEventListener('erp:cerrar-ventana', h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  function recorrer() {
    const vs = ventanasRef.current
    if (!vs.length) return
    const i = vs.findIndex((x) => x.title === actualRef.current.title)
    const sig = vs[(i + 1) % vs.length]
    if (sig && sig.title !== actualRef.current.title) navigate(sig.to)
  }
  function mostrarTodo() {
    const { oculta: o } = actualRef.current
    const vs = ventanasRef.current
    if (o) navigate(o)
    else if (!actualRef.current.title && vs.length) navigate(vs[vs.length - 1].to)
  }
  // Permisos por grupo de acceso: la ventana no se abre si se entra escribiendo la URL.
  const permisos = usePermisos()
  const permisosRef = useRef(permisos)
  permisosRef.current = permisos
  const dialogoSuelto = (pathname === '/caja/entrada' || pathname === '/caja/salida') && !permisos.cargando && permisos.puedeRuta(pathname)
  // Área de trabajo (Gestión, Contabilidad, Web o AVATAR): se elige al entrar, antes de la clave.
  const area = areaActual()
  const [elegirArea, setElegirArea] = useState(() => areaElegida() == null)
  const areasDisponibles = useMemo<Record<Area, boolean>>(() => {
    const tiene = (a: Area) => opcionesPropias(a).some((i) => permisos.puedeOpcion(i))
    return { gestion: tiene('gestion'), contabilidad: tiene('contabilidad'), web: tiene('web'), avatar: true }
  }, [permisos])
  const sinAccesoArea = !permisos.cargando && !areasDisponibles[area]
  const cambiarArea = (a: Area) => (a === area && areaElegida() != null ? setElegirArea(false) : cambiarAreaYRecargar(a))
  const contenido = permisos.cargando ? (
    <div className="p-4 text-[13px]">Cargando permisos…</div>
  ) : permisos.puedeRuta(pathname) && rutaEnArea(area, pathname) ? (
    <Outlet />
  ) : !rutaEnArea(area, pathname) ? (
    <div className="flex flex-col items-start gap-2 p-4 text-[13px]">
      <b>Esta pantalla no es del área {tituloArea(area)}.</b>
      <button type="button" className="gw-btn" onClick={() => setElegirArea(true)}>
        Cambiar de área
      </button>
    </div>
  ) : (
    <SinPermiso />
  )

  // Al entrar (iniciar sesión o abrir la aplicación en «/») se abre el Panel de Control. Solo al
  // montar: cerrar la ventana deja el escritorio vacío y «/» ya no lo vuelve a abrir.
  useEffect(() => {
    if (pathname !== '/') return
    // Contabilidad y Web empiezan en su primera pantalla; Gestión y AVATAR en el Panel de Control.
    const primera = area === 'contabilidad' || area === 'web' ? opcionesPropias(area).find((i) => i.to)?.to : null
    if (primera) return void navigate(primera, { replace: true })
    // Gestión: cada empleado puede tener su pantalla de inicio (parámetro «Ejecutar la Pantalla», Rober 31/12/2026). Lo
    // guardado en el navegador puede ser de otro empleado que usó antes este ordenador: solo vale lo que diga la base.
    const elegida = () => valorParametro<string>('local.pantalla_inicio') || '/'
    const abrir = () => navigate(elegida() === '/' ? '/resumen' : elegida(), { replace: true })
    const esperar = elegida() !== '/'
    if (!esperar) navigate('/resumen', { replace: true })
    let vivo = true
    const tope = esperar ? setTimeout(() => vivo && window.location.pathname === rutaEntrada && (vivo = false, navigate('/resumen', { replace: true })), 4000) : undefined
    const rutaEntrada = window.location.pathname
    void cargarParametros().then(() => {
      clearTimeout(tope)
      // Si mientras tanto ya se ha abierto otra pantalla, no se le quita.
      if (vivo && window.location.pathname === rutaEntrada) abrir()
    })
    return () => {
      vivo = false
      clearTimeout(tope)
    }
  }, [])

  useEffect(() => {
    supabase
      .from('empresa')
      .select('nombre')
      .order('codigo')
      .limit(1)
      .then(({ data }) => setEmpresa(data?.[0]?.nombre ?? ''))
  }, [])

  function runMenu(i: MenuItem, aparte = false) {
    if (!permisosRef.current.puedeOpcion(i)) return
    if (i.to && aparte) abrirAparte(i.to)
    else if (i.to) navigate(i.to)
    else if (i.action === 'new-window') abrirAparte(pathname + search)
    else if (i.action === 'signout') salir()
    else if (i.action === 'close-window') cerrarVentana(false)
    else if (i.action === 'hide-window') cerrarVentana(true)
    else if (i.action === 'show-all') mostrarTodo()
    else if (i.action === 'cycle-window') recorrer()
    else if (i.action === 'about') setAcercaDe(true)
    else if (i.action === 'cambiar-area') setElegirArea(true)
    // Compras → Generar Petición: lo abre GenerarPeticionHost (App.tsx), que también recoge CTRL+P.
    else if (i.action === 'generar-peticion') window.dispatchEvent(new Event('gw:generar-peticion'))
    // Utilidades (Cambio de Tienda/Fecha, Seleccionar Periodo, Copia…): los abre UtilidadesHost (App.tsx).
    else if (esAccionUtilidad(i.action)) window.dispatchEvent(new CustomEvent('gw:utilidad', { detail: i.action }))
    // Edición → Pegar/Encontrar/Reemplazar y Archivo → Cambiar Grupo de Acceso: EdicionHerramientas.
    else if (i.action === 'paste' || i.action === 'find' || i.action === 'replace' || i.action === 'cambiar-grupo') lanzarEdicion(i.action)
    else if (i.action) document.execCommand(i.action)
  }

  // Atajos de los menús (columna derecha de cada opción): TODOS los de menus.ts con `to` o
  // `action`, normalizados («CTRL+F12» = «Ctrl+F12», «Supr» = Delete). Si dos opciones comparten
  // atajo gana la primera del árbol (Alt+F6 = Gestor de Pedidos, como en GeminisWin). Respetan los
  // permisos (runMenu → puedeOpcion), no actúan con un diálogo modal abierto ni si la pantalla ya
  // ha usado la tecla (el TPV se queda F11, Ctrl+F11 y Ctrl+F12). Los de edición los hace el
  // navegador y Ctrl+F/H/O y Ctrl+P sus propios hosts (ver ATAJOS_PROPIOS).
  useEffect(() => {
    instalarIntroAvanza()
    instalarCtrlIntroLista()
    const shortcuts = new Map<string, MenuItem>()
    const collect = (entries: MenuEntry[]) => {
      for (const e of entries) {
        if (e === 'sep') continue
        if (e.shortcut && isEnabled(e) && !(e.action && ATAJOS_PROPIOS.has(e.action))) {
          const k = normalizarAtajo(e.shortcut)
          if (!shortcuts.has(k)) shortcuts.set(k, e)
        }
        if (e.children) collect(e.children)
      }
    }
    MENUS.forEach((m) => collect(m.items))
    const onKey = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || ev.isComposing || modalAlPulsar(ev)) return
      const hit = shortcuts.get(comboDeEvento(ev))
      if (hit) {
        ev.preventDefault()
        runMenu(hit)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Barra de estado: al pasar el ratón por un botón con data-gw-estado («Modificar (F2)»), su ayuda.
  useEffect(() => {
    const encima = (ev: MouseEvent) => {
      const el = ev.target instanceof Element ? ev.target.closest<HTMLElement>('[data-gw-estado]') : null
      if (el) setHint(el.dataset.gwEstado ?? null)
    }
    const fuera = (ev: MouseEvent) => {
      const el = ev.target instanceof Element ? ev.target.closest('[data-gw-estado]') : null
      if (el && !(ev.relatedTarget instanceof Node && el.contains(ev.relatedTarget))) setHint(null)
    }
    document.addEventListener('mouseover', encima)
    document.addEventListener('mouseout', fuera)
    return () => {
      document.removeEventListener('mouseover', encima)
      document.removeEventListener('mouseout', fuera)
    }
  }, [])

  // Ayuda del campo con el foco en la barra de estado (como GeminisWin): los campos que la
  // tienen la declaran en data-gw-ayuda («Intro: buscar · Ctrl+Intro: lista ordenada»).
  // Y Ctrl+A fuera de un campo no selecciona toda la página: en un programa de escritorio no pasa.
  useEffect(() => {
    const enCampo = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.closest('input, textarea, [contenteditable=""], [contenteditable="true"]') != null)
    const alEntrar = (ev: FocusEvent) => {
      const el = ev.target instanceof HTMLElement ? ev.target.closest<HTMLElement>('[data-gw-ayuda]') : null
      setAyuda(el ? `${el.title ? `${el.title.split(' · ')[0]}: ` : ''}${el.dataset.gwAyuda}` : null)
    }
    const alSalir = () => setAyuda(null)
    const teclas = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a' && !enCampo(ev.target)) {
        const sel = window.getSelection()
        if (!sel || !sel.anchorNode || !(sel.anchorNode.parentElement?.closest('.gw-seleccionable'))) ev.preventDefault()
      }
    }
    // Avisos de dos segundos en la barra de estado (p. ej. Ctrl+Intro en un campo sin lista).
    let reloj: number | undefined
    const temporal = (ev: Event) => {
      setAyuda(String((ev as CustomEvent).detail ?? ''))
      window.clearTimeout(reloj)
      reloj = window.setTimeout(() => setAyuda(null), 2500)
    }
    window.addEventListener('gw-ayuda-temporal', temporal)
    document.addEventListener('focusin', alEntrar)
    document.addEventListener('focusout', alSalir)
    document.addEventListener('keydown', teclas)
    return () => {
      window.removeEventListener('gw-ayuda-temporal', temporal)
      window.clearTimeout(reloj)
      document.removeEventListener('focusin', alEntrar)
      document.removeEventListener('focusout', alSalir)
      document.removeEventListener('keydown', teclas)
    }
  }, [])

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[var(--gw-face)]">
      <ListaGenerica />
      {/* pr-[60px]: la esquina derecha de la cabecera (título + menús) es la de NEXA. */}
      <div className="flex h-[24px] flex-none items-center gap-1.5 bg-white pl-2 pr-[60px] text-[12px]">
        <GwAppIcon size={16} />
        <span className="truncate">
          Ofipapel ERP, Periodo: {ejercicioTrabajo().descripcion ?? `Periodo ${ejercicioTrabajo().anio}`} Empresa: {empresa}
        </span>
        {/* Las 3 áreas siempre a mano: un clic y se cambia (Luis, 01/11/2026). */}
        <BotonesAreaCabecera actual={area} disponibles={areasDisponibles} onElegir={cambiarArea} />
        {/* Volver al Gestor 2.0 como pantalla propia, si este dispositivo ya lo usó (Rober, 10/12/2026). Se quitó el
            20/12/2026 y hubo que devolverlo: es la ÚNICA forma de volver a esa pantalla desde el ERP. No quitar. */}
        {gestorMovilUsado() && (
          <button
            type="button"
            className="flex-none rounded border border-[#1d3a8a] bg-[#eef2fb] px-1.5 text-[12px] font-bold leading-[17px] text-[#1d3a8a] hover:bg-[#dbe5f8]"
            onClick={volverAGestorMovil}
            title="Volver al Gestor de Pedidos 2.0 en su pantalla propia (la del móvil)"
          >
            Gestor 2.0
          </button>
        )}
        {/* Mis tareas pendientes del Registro de incidencias. */}
        <GloboTareas />
        <AvisoDevoluciones />
        {/* Globo 🛡️ de la auditoría (solo super administradores). */}
        <AvisoAuditoria />
        {/* Avisar de un fallo, una mejora o una duda desde cualquier pantalla (Registro de incidencias). */}
        <button
          type="button"
          className="flex-none rounded border border-[#d0d7e2] bg-white px-1 text-[12px] leading-[17px] hover:bg-[#fdecea]"
          onClick={() => setAvisarFallo(true)}
          title="Avisar de un fallo, una mejora o una duda (Registro de incidencias)"
        >
          🐞
        </button>
        {/* Actualizar el ERP (Rober, 25/11/2026): F5 es «Buscar» en las fichas, como en GeminisWin, así que no recarga la página. */}
        <button
          type="button"
          className="flex-none rounded border border-[#d0d7e2] bg-white px-1.5 text-[12px] font-bold leading-[17px] text-[#1d3a8a] hover:bg-[#e5f1fb]"
          onClick={() => {
            if (window.confirm('¿Actualizar el ERP? Si estás escribiendo algo sin guardar, se perderá.')) window.location.reload()
          }}
          title="Actualizar el ERP (vuelve a cargar la página; guarda antes lo que estés escribiendo)"
        >
          ⟳ Actualizar
        </button>
      </div>
      <AvisoVersion />
      <AvisoConformidad uid={session?.user.id ?? null} />
      {sesion.consulta && (
        <div className="flex flex-none items-center justify-center gap-3 bg-[#c42b1c] px-2 py-1 text-[13px] font-bold text-white">
          <span>
            CONSULTANDO PERIODO CERRADO: {sesion.consulta.descripcion ?? sesion.consulta.anio} ({fechaCorta(sesion.consulta.desde)} – {fechaCorta(sesion.consulta.hasta)}) · SOLO
            CONSULTA
          </span>
          <button type="button" className="gw-btn !h-[22px] font-bold !text-black" onClick={volverPeriodoEnCurso}>
            Volver al periodo en curso
          </button>
        </div>
      )}
      <MenuBar onRun={runMenu} onHover={setHint} activeWindow={title} windows={ventanas.map((v) => ({ label: v.title, to: v.to }))} />
      <div className={`flex min-h-0 flex-1 ${{ izquierda: 'flex-row', derecha: 'flex-row-reverse', arriba: 'flex-col', abajo: 'flex-col-reverse' }[ladoBarra]}`}>
        {(area === 'gestion' || area === 'avatar') && (
        <QuickBar
          lado={ladoBarra}
          onLado={setLadoBarra}
          onHover={setHint}
          onRun={(q) => {
            if (q.to) navigate(q.to)
            else if (q.action === 'signout') salir()
            else if (q.action === 'mi-fichaje') window.dispatchEvent(new Event('gw:mi-fichaje'))
            else if (q.action) runMenu({ label: q.label, action: q.action })
          }}
        />
        )}
        <div className="relative min-h-0 min-w-0 flex-1 bg-[var(--gw-mdi)]">
          <Watermark />
          {/* Entrada / Salida en caja: diálogo suelto sobre el escritorio, sin ventana detrás (como GeminisWin). */}
          {dialogoSuelto && contenido}
          {pathname !== '/' && !dialogoSuelto && (
            <GwWindow
              title={title}
              movible={false}
              principal
              extraTitulo={<BotonHistorial pathname={pathname} />}
              color={coloresSeccion ? colorDePantalla(pathname, mapaColores) : null}
              onClose={() => cerrarVentana(false)}
              className="absolute inset-1 z-10 [&>div:last-child]:min-h-0 [&>div:last-child]:overflow-auto"
            >
              <div data-gw-ventana className="contents">
                {contenido}
              </div>
            </GwWindow>
          )}
          {/* NEXA: avatar flotante + panel de conversación, disponible en todas las pantallas */}
          <NexaAsistente />
        </div>
      </div>
      {(elegirArea || sinAccesoArea) && !permisos.cargando && (
        <div className="fixed inset-0 z-[300] flex flex-col items-center justify-center gap-4 bg-[var(--gw-mdi)]/95 p-4">
          <div className="text-[15px] font-bold text-[#1d3a8a]">¿Dónde quieres entrar?</div>
          <SelectorArea
            onElegir={cambiarArea}
            disponibles={areasDisponibles}
            marcada={areaElegida() ?? ultimaArea()}
            mensaje={sinAccesoArea ? `Tu grupo de acceso no tiene ${tituloArea(area)}. Elige otra área.` : null}
          />
          <div className="flex gap-2">
            {!sinAccesoArea && areaElegida() != null && (
              <button type="button" className="gw-btn" onClick={() => setElegirArea(false)}>
                Seguir en {tituloArea(area)}
              </button>
            )}
            <button type="button" className="gw-btn" onClick={() => salir()}>
              Salir
            </button>
          </div>
        </div>
      )}
      {/* Cierre de sesión por inactividad (Parámetros → Locales → Inicio y Finalización) */}
      <CierreInactividad />
      <ProtectorNexa />
      {avisarFallo && <NuevaIncidencia pantalla={pathname} onCerrar={() => setAvisarFallo(false)} />}
      {acercaDe && <AcercaDeDialog onClose={() => setAcercaDe(false)} />}
      <EdicionHerramientas />
      {/* Horario y teletrabajo: para todos, también administradores (components/shell/ControlAcceso.tsx). */}
      {!elegirArea && (
        <ControlAcceso onSalir={() => signOut()} onCambiarArea={() => (area === 'avatar' ? navigate('/resumen') : setElegirArea(true))} />
      )}
      <StatusBar text={hint ?? ayuda ?? title} email={session?.user.email ?? ''} tienda={sesion.tienda} />
    </div>
  )
}

function Watermark() {
  return (
    <img
      src={`${import.meta.env.BASE_URL}marca/logo-ofipapel.png`}
      alt="Ofipapel — Suministros de Oficina"
      className="pointer-events-none absolute bottom-4 right-4 z-0 w-[260px] select-none opacity-90"
      draggable={false}
    />
  )
}

// Barra de estado: tienda y fecha de trabajo de la sesión (Utilidades → Cambio de Tienda / Fecha);
// la fecha y la hora salen resaltadas cuando no son las reales.
function StatusBar({ text, email, tienda }: { text: string; email: string; tienda: string | null }) {
  const { desfaseMs, soloFecha } = useSesionTrabajo()
  const cambiada = desfaseMs !== 0
  const [now, setNow] = useState(() => ahoraTrabajo())
  useEffect(() => {
    const t = setInterval(() => setNow(ahoraTrabajo()), 1000)
    return () => clearInterval(t)
  }, [desfaseMs])
  const panel = 'flex h-[16px] items-center border border-t-[#a0a0a0] border-l-[#a0a0a0] border-b-white border-r-white px-1.5'
  return (
    <div className="flex h-[22px] flex-none items-center gap-[3px] border-t border-[var(--gw-border-light)] bg-[var(--gw-face)] px-[3px] text-[11px]">
      <span className="min-w-0 flex-1 truncate px-1">{text}</span>
      <IndicadorVerComo />
      <span className={`${panel} max-w-[220px] truncate`}>{email}</span>
      <span className={`${panel} justify-center whitespace-nowrap`} title="Tienda / terminal de trabajo (Utilidades → Cambio de Tienda)">
        Tienda {tienda ?? '—'}
      </span>
      <span
        className={`${panel} w-[78px] justify-center tabular-nums ${cambiada ? 'bg-[#ffef8a] font-bold text-[#a00000]' : ''}`}
        title={cambiada ? 'Fecha de trabajo distinta de hoy (Utilidades → Cambio de Fecha)' : 'Fecha de trabajo'}
      >
        {now.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })}
      </span>
      <span className={`${panel} w-[48px] justify-center`}>NUM</span>
      <span className={`${panel} w-[64px] justify-center tabular-nums ${cambiada && !soloFecha ? 'bg-[#ffef8a] font-bold text-[#a00000]' : ''}`}>
        {now.toLocaleTimeString('es-ES')}
      </span>
    </div>
  )
}

/** 'AAAA-MM-DD' → 'DD/MM/AAAA'. */
function fechaCorta(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}
