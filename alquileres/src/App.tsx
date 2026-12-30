import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Calendar, BedDouble, Tag, PiggyBank, Receipt, BarChart3, FileSpreadsheet, History, Sparkles, ClipboardPaste, Settings, Menu, X, KeyRound, LogOut,
  PanelLeftClose, PanelLeftOpen, Building2, Grid3x3, RefreshCw, Sun, Handshake, Store, Wallet,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import bgTrebol from './assets/bg-trebol.png'
import LoginScreen from './components/LoginScreen'
import MigrateLocalData from './components/MigrateLocalData'
import ChangePasswordModal from './components/ChangePasswordModal'
import PreguntarApp from './components/PreguntarApp'
import AvisoSolapes from './components/AvisoSolapes'
import AvisoConformidades from './components/AvisoConformidades'
import AvisoReclamaciones from './components/AvisoReclamaciones'
import AvisoBooking from './components/AvisoBooking'
import CopiaAutomatica from './components/CopiaAutomatica'
import AvisoVersion from './components/AvisoVersion'
import BotonVolver from './components/BotonVolver'
import { diaLocal, today as hoyIso } from './lib/dateUtils'
import { solapes } from './lib/solapes'
import { conformidadesPorEnviar, publicaParaElHub } from './lib/conformidades'
import { porReclamar, reclamaciones } from './lib/reclamaciones'
import { useData } from './contexts/DataContext'
import { observarSesion, rolDe, salir, usuarioActual, usuarioDe, type Rol, type UsuarioApp } from './lib/auth'
import Dashboard from './pages/Dashboard'
import Planning from './pages/Planning'
import Edificios from './pages/Edificios'
import Reservations from './pages/Reservations'
import Prices from './pages/Prices'
import TarifaRealEstate from './pages/TarifaRealEstate'
import Collections from './pages/Collections'
import Costos from './pages/Costos'
import Analytics from './pages/Analytics'
import Asesoria from './pages/Asesoria'
import Acuerdos from './pages/Acuerdos'
import ControlArenal from './pages/ControlArenal'
import Registro from './pages/Registro'
import SubirLimpieza from './pages/SubirLimpieza'
import EntradaRapida from './pages/EntradaRapida'
import RegistroReclamaciones from './pages/RegistroReclamaciones'
import ApartmentsConfig from './pages/ApartmentsConfig'
import Locales from './pages/Locales'
import LuCar from './pages/LuCar'

/**
 * El menú, con el rol que puede ver cada entrada. Quien entra como «gastos»
 * —Mónica y Cande— solo tiene las dos pantallas de subir cosas: el parte de
 * limpieza y la entrada de reservas, cobros y gastos. Aportan datos, pero no
 * los consultan: ni el dinero, ni el listado de reservas, ni las cuentas.
 */
const NAV: { to: string; icon: typeof LayoutDashboard; label: string; roles: Rol[]; solo?: UsuarioApp }[] = [
  { to: '/subir',        icon: ClipboardPaste,  label: 'Subir reservas y gastos', roles: ['gastos'] },
  { to: '/limpieza',     icon: Sparkles,        label: 'Subir limpieza', roles: ['gastos'] },
  { to: '/dashboard',    icon: LayoutDashboard, label: 'Dashboard',      roles: ['gestion'] },
  { to: '/planning',     icon: Calendar,        label: 'Planning',       roles: ['gestion'] },
  { to: '/edificios',    icon: Building2,       label: 'Edificios',      roles: ['gestion'] },
  { to: '/reservas',     icon: BedDouble,       label: 'Reservas',       roles: ['gestion'] },
  { to: '/precios',      icon: Tag,             label: 'Precios',        roles: ['gestion'] },
  { to: '/cobros',       icon: PiggyBank,       label: 'Cobros',         roles: ['gestion'] },
  { to: '/gastos',       icon: Receipt,         label: 'Gastos',         roles: ['gestion'] },
  { to: '/analitica',    icon: BarChart3,       label: 'Analítica',      roles: ['gestion'] },
  { to: '/asesoria',     icon: FileSpreadsheet, label: 'Asesoría',       roles: ['gestion'] },
  { to: '/locales',      icon: Store,           label: 'Locales',        roles: ['gestion'] },
  { to: '/acuerdos',     icon: Handshake,       label: 'Acuerdos',       roles: ['gestion'] },
  { to: '/gestoras',     icon: Sun,             label: 'Control de gestoras', roles: ['gestion'] },
  // El registro también para «gastos»: no lleva ni un importe —quién, cuándo,
  // por dónde y cuántas cosas entraron— y les deja comprobar que su subida
  // llegó sin tener que preguntar.
  // Solo Luis, de momento (28/12/2026). Las reglas de Firestore tampoco dejan
  // leer sus datos a nadie más.
  { to: '/lucar',        icon: Wallet,          label: 'Estado Lu&Car',  roles: ['gestion'], solo: 'Luis' },
  { to: '/registro',     icon: History,         label: 'Registro',       roles: ['gestion', 'gastos'] },
  { to: '/config',       icon: Settings,        label: 'Apartamentos',   roles: ['gestion'] },
]

const navDe = (rol: Rol) => NAV.filter(n => n.roles.includes(rol) && (!n.solo || usuarioActual() === n.solo))

/**
 * Vuelve al hub del ecosistema sin cerrar la sesión.
 *
 * Alquileres se abre desde `inicio.html` y hasta ahora la única forma de
 * volver era el botón de atrás del navegador —que en la app instalada no
 * existe— o cerrar sesión, que obliga a teclear la contraseña otra vez para
 * nada. Se sale de la aplicación, no de la cuenta.
 *
 * Va por la ruta completa y no por «/» porque la copia de GitHub Pages no
 * tiene la reescritura de Netlify: allí «/» no lleva a ninguna parte.
 */
const AL_HUB = '/inicio.html'

/**
 * Dónde cae cada uno al entrar, y adónde se le manda si escribe otra ruta.
 * Siempre la primera entrada de su menú: las reservas llegan a diario y el
 * parte de limpieza es semanal, así que abre por lo que más se usa.
 */
const INICIO: Record<Rol, string> = { gestion: '/dashboard', gastos: '/subir' }

/**
 * Recuerda en qué pantalla se estaba y vuelve a ella al abrir la aplicación.
 *
 * «Prefiero que las aplicaciones se abran en la última que estuviste»
 * (propietario, 26/10/2026). Se guarda en el navegador de cada uno, no en la
 * nube: es dónde está mirando uno, no un dato del negocio.
 *
 * Solo se recuerda la pantalla, sin lo que lleve detrás de la «?»: volver a
 * «/reservas?edit=xxx» abriría sola la ficha de una reserva al entrar, que no
 * es lo que nadie espera.
 */
function RecuerdaPantalla({ rol }: { rol: Rol }) {
  const location = useLocation()
  const navigate = useNavigate()
  const clave = `alquileres:ultimaPantalla:${rol}`
  // Una marca, no un estado: volver a la última pantalla se hace una sola vez
  // y no tiene que repintar nada.
  const yaVolvio = useRef(false)

  useEffect(() => {
    if (yaVolvio.current) return
    yaVolvio.current = true
    // Solo se vuelve desde la pantalla de arranque: si se ha entrado con un
    // enlace a otra cosa, manda el enlace.
    if (location.pathname !== '/' && location.pathname !== INICIO[rol]) return
    try {
      const ultima = localStorage.getItem(clave)
      if (ultima && ultima !== location.pathname) navigate(ultima, { replace: true })
    } catch { /* sin localStorage: se queda donde está */ }
  }, [location.pathname, navigate, clave, rol])

  useEffect(() => {
    try { localStorage.setItem(clave, location.pathname) } catch { /* da igual */ }
  }, [clave, location.pathname])

  return null
}

function NavItems({ rol, alerts, onClose, plegado }: { rol: Rol; alerts: number; onClose?: () => void; plegado?: boolean }) {
  return (
    <>
      {navDe(rol).map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          onClick={onClose}
          title={plegado ? label : undefined}
          className={({ isActive }) =>
            `flex items-center gap-2.5 py-2.5 rounded-lg text-sm transition-colors ${
              plegado ? 'px-0 justify-center' : 'px-3'
            } ${isActive
                ? 'bg-blue-600 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`
          }
        >
          <Icon size={16} className="shrink-0" />
          {!plegado && label}
          {label === 'Dashboard' && alerts > 0 && (
            <span className={`bg-amber-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold ${
              plegado ? 'absolute top-1 right-1 w-4 h-4 text-[10px]' : 'ml-auto'}`}>
              {alerts}
            </span>
          )}
        </NavLink>
      ))}
    </>
  )
}

/**
 * El menú lateral, que se pliega a una tira de iconos.
 *
 * La pantalla de Cobros con los doce meses no cabe en un portátil con el menú
 * abierto, y había que irse a la barra de desplazamiento para ver el último
 * trimestre. Plegado quedan los iconos: se sigue viendo dónde estás y se sigue
 * navegando con un clic, que es más de lo que daría esconderlo del todo.
 */
function Sidebar({ rol, alerts, plegado, onPlegar, onChangePassword, onLogout }: {
  rol: Rol; alerts: number; plegado: boolean; onPlegar: () => void
  onChangePassword: () => void; onLogout: () => void
}) {
  return (
    <aside className={`${plegado ? 'w-14' : 'w-56'} min-h-screen flex flex-col shrink-0 relative overflow-hidden transition-[width] duration-150`}
      style={{ backgroundImage: `url(${bgTrebol})`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
      <div className="absolute inset-0 bg-slate-900/90 pointer-events-none" />
      <div className={`${plegado ? 'px-2' : 'px-4'} py-5 border-b border-slate-700 relative z-10 flex items-start gap-2`}>
        {!plegado && (
          <div className="flex-1 min-w-0">
            <h1 className="text-white font-bold text-lg leading-tight">🏠 Alquileres</h1>
            <p className="text-slate-400 text-xs mt-0.5">Gestión vacacional</p>
          </div>
        )}
        <button onClick={onPlegar}
          title={plegado ? 'Ver el menú' : 'Ocultar el menú (se gana sitio a lo ancho)'}
          className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors mx-auto">
          {plegado ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>
      <nav className={`flex-1 py-4 space-y-0.5 ${plegado ? 'px-1.5' : 'px-2'} relative z-10`}>
        <NavItems rol={rol} alerts={alerts} plegado={plegado} />
      </nav>
      <div className={`${plegado ? 'px-1.5' : 'px-4'} py-3 border-t border-slate-700 space-y-1 relative z-10`}>
        {!plegado && <p className="text-slate-500 text-xs mb-2">Ofipapel © 2026</p>}
        <BotonRefrescar plegado={plegado} />
        <a href={AL_HUB} title="Volver al hub sin cerrar la sesión"
          className={`flex items-center gap-2 text-slate-400 hover:text-white text-xs w-full py-1.5 rounded-lg hover:bg-slate-800 transition-colors ${plegado ? 'justify-center px-0' : 'px-2'}`}>
          <Grid3x3 size={13} /> {!plegado && 'Salir al hub'}
        </a>
        <button onClick={onChangePassword} title="Cambiar contraseña"
          className={`flex items-center gap-2 text-slate-400 hover:text-white text-xs w-full py-1.5 rounded-lg hover:bg-slate-800 transition-colors ${plegado ? 'justify-center px-0' : 'px-2'}`}>
          <KeyRound size={13} /> {!plegado && 'Cambiar contraseña'}
        </button>
        <button onClick={onLogout} title="Cerrar sesión"
          className={`flex items-center gap-2 text-slate-400 hover:text-red-400 text-xs w-full py-1.5 rounded-lg hover:bg-slate-800 transition-colors ${plegado ? 'justify-center px-0' : 'px-2'}`}>
          <LogOut size={13} /> {!plegado && 'Cerrar sesión'}
        </button>
      </div>
    </aside>
  )
}

/**
 * «Refrescar»: vuelve a cargar la app y sus datos (lo pidió el propietario,
 * 23/10/2026).
 *
 * Los datos ya llegan solos —Firestore avisa de cada cambio en tiempo real—,
 * pero eso no se ve, y cuando alguien acaba de apuntar algo desde otro
 * dispositivo lo que apetece es un botón que lo traiga. Recargar la página
 * entera es lo único que garantiza que no se está mirando nada viejo: también
 * se trae la versión nueva de la app si la hay.
 */
function BotonRefrescar({ plegado, className, onClose }: { plegado?: boolean; className?: string; onClose?: () => void }) {
  const [yendo, setYendo] = useState(false)
  const refrescar = () => {
    setYendo(true)
    onClose?.()
    window.location.reload()
  }
  if (className) return (
    <button onClick={refrescar} title="Refrescar: vuelve a cargar los datos" className={className}>
      <RefreshCw size={18} className={yendo ? 'animate-spin' : ''} />
    </button>
  )
  return (
    <button onClick={refrescar} title="Refrescar: vuelve a cargar los datos"
      className={`flex items-center gap-2 text-slate-400 hover:text-white text-xs w-full py-1.5 rounded-lg hover:bg-slate-800 transition-colors ${plegado ? 'justify-center px-0' : 'px-2'}`}>
      <RefreshCw size={13} className={yendo ? 'animate-spin' : ''} /> {!plegado && 'Refrescar'}
    </button>
  )
}

function MobileHeader({ alerts, onMenuOpen }: { alerts: number; onMenuOpen: () => void }) {
  const location = useLocation()
  const current = NAV.find(n => location.pathname.startsWith(n.to))
  return (
    <header className="text-white flex items-center justify-between px-4 py-3 sticky top-0 z-30 relative overflow-hidden"
      style={{ backgroundImage: `url(${bgTrebol})`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
      <div className="absolute inset-0 bg-slate-900/88 pointer-events-none" />
      <div className="flex items-center gap-3 relative z-10">
        <button onClick={onMenuOpen} className="p-1 rounded-lg hover:bg-slate-700">
          <Menu size={22} />
        </button>
        <span className="font-semibold text-sm">{current?.label ?? 'Alquileres'}</span>
      </div>
      <div className="flex items-center gap-3 relative z-10">
        {alerts > 0 && (
          <span className="bg-amber-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold">
            {alerts}
          </span>
        )}
        <BotonRefrescar className="p-1 rounded-lg hover:bg-slate-700" />
      </div>
    </header>
  )
}

function Drawer({ rol, alerts, open, onClose, onChangePassword, onLogout }: { rol: Rol; alerts: number; open: boolean; onClose: () => void; onChangePassword: () => void; onLogout: () => void }) {
  if (!open) return null
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 print:hidden!" onClick={onClose} />
      <div className="fixed inset-y-0 left-0 z-50 w-64 flex flex-col relative overflow-hidden print:hidden!"
        style={{ backgroundImage: `url(${bgTrebol})`, backgroundSize: 'cover', backgroundPosition: 'center' }}>
        <div className="absolute inset-0 bg-slate-900/90 pointer-events-none" />
        <div className="px-4 py-5 border-b border-slate-700 flex items-center justify-between relative z-10">
          <div>
            <h1 className="text-white font-bold text-lg leading-tight">🏠 Alquileres</h1>
            <p className="text-slate-400 text-xs mt-0.5">Gestión vacacional</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1">
            <X size={20} />
          </button>
        </div>
        <nav className="flex-1 py-4 space-y-0.5 px-2 overflow-y-auto relative z-10">
          <NavItems rol={rol} alerts={alerts} onClose={onClose} />
        </nav>
        <div className="px-4 py-3 border-t border-slate-700 space-y-1 relative z-10">
          <p className="text-slate-500 text-xs mb-2">Ofipapel © 2026</p>
          <BotonRefrescar onClose={onClose} />
          <a href={AL_HUB}
            className="flex items-center gap-2 text-slate-400 hover:text-white text-xs w-full py-1.5 px-2 rounded-lg hover:bg-slate-800 transition-colors">
            <Grid3x3 size={13} /> Salir al hub
          </a>
          <button onClick={() => { onClose(); onChangePassword() }}
            className="flex items-center gap-2 text-slate-400 hover:text-white text-xs w-full py-1.5 px-2 rounded-lg hover:bg-slate-800 transition-colors">
            <KeyRound size={13} /> Cambiar contraseña
          </button>
          <button onClick={() => { onClose(); onLogout() }}
            className="flex items-center gap-2 text-slate-400 hover:text-red-400 text-xs w-full py-1.5 px-2 rounded-lg hover:bg-slate-800 transition-colors">
            <LogOut size={13} /> Cerrar sesión
          </button>
        </div>
      </div>
    </>
  )
}

export default function App() {
  const { loading, erroresCarga, errorGuardado, cierraErrorGuardado, reservations, payments, prices, offerPrices } = useData()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Plegar el menú es una preferencia de quien usa el equipo, no del momento:
  // quien trabaja en un portátil lo quiere plegado siempre, así que se recuerda.
  const [menuPlegado, setMenuPlegado] = useState(() => {
    try { return localStorage.getItem('alquileres:menu-plegado') === '1' } catch { return false }
  })
  useEffect(() => {
    try { localStorage.setItem('alquileres:menu-plegado', menuPlegado ? '1' : '0') } catch { /* modo privado */ }
  }, [menuPlegado])
  // La sesión la mantiene Firebase Auth: sobrevive a la recarga por sí sola y,
  // a diferencia del login anterior, es la que da acceso real a los datos.
  const [currentUser, setCurrentUser] = useState<UsuarioApp | null>(null)
  const [comprobandoSesion, setComprobandoSesion] = useState(true)
  useEffect(() => observarSesion(u => {
    setCurrentUser(usuarioDe(u))
    setComprobandoSesion(false)
  }), [])
  const [showChangePassword, setShowChangePassword] = useState(false)
  // La ventana de conformidades espera a que se cierre la de reservas pisadas.
  const [solapesVistos, setSolapesVistos] = useState(false)
  // Y la de Booking, a que se cierren las dos.
  const [conformidadesVistas, setConformidadesVistas] = useState(false)
  const [reclamacionesVistas, setReclamacionesVistas] = useState(false)
  const hayReclamaciones = useMemo(
    () => porReclamar(reclamaciones(reservations, payments, prices, offerPrices, hoyIso())).some(x => !x.esperando),
    [reservations, payments, prices, offerPrices])

  const alertCount = useMemo(() => {
    const today = new Date()
    // Los solapes van en la cuenta del globo: son lo más urgente que puede
    // haber, y así se ven desde cualquier pantalla sin entrar en el panel.
    // `solapes()` ya solo devuelve los de hoy en adelante.
    const pisadas = solapes(reservations).length
    // Y las conformidades que ya toca preparar (lib/conformidades.ts).
    return pisadas + conformidadesPorEnviar(reservations, payments).length + reservations.filter(r => {
      if (r.status === 'cancelada') return false
      if (diaLocal(r.checkOut) < today) return false
      const paid = payments
        .filter(p => p.reservationId === r.id && p.received)
        .reduce((s, p) => s + p.amount, 0)
      return paid < r.total
    }).length
  }, [reservations, payments])

  // El globo del icono de Alquileres en el hub (inicio.html) sale de aquí:
  // cada vez que cambian las reservas se le deja la lista de conformidades
  // pendientes. Sin datos cargados no se toca, para no borrarle el globo.
  useEffect(() => {
    if (!loading && currentUser) publicaParaElHub(reservations, payments)
  }, [reservations, payments, loading, currentUser])

  // Primero la sesión y luego los datos: sin sesión no se pide nada, así que
  // esperar a «loading» antes del login dejaría la pantalla colgada.
  if (comprobandoSesion) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100">
      <p className="text-slate-500 text-sm">Cargando...</p>
    </div>
  )

  if (!currentUser) return <LoginScreen onLogin={setCurrentUser} />

  // Con sesión abierta siempre hay rol; el «?? 'gastos'» es solo para que el
  // tipo case, y además falla del lado seguro: sin rol, el mínimo acceso.
  const rol = rolDe(currentUser) ?? 'gastos'

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100">
      <p className="text-slate-500 text-sm">Cargando...</p>
    </div>
  )

  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || '/'}>
      {showChangePassword && (
        <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
      )}
      {/* La pantalla mide lo que la ventana y lo que desplaza es solo el
          contenido (<main>): así hay UNA barra vertical y una horizontal, las
          dos siempre a la vista, y lo que va pegado arriba —la cabecera de las
          tablas de Cobros— se pega de verdad (Luis, 08/11/2026: «las barras de
          desplazamiento me tienen loco»). En papel, todo seguido. */}
      <div className="flex h-dvh bg-slate-100 print:block print:h-auto">
        {/* Desktop sidebar. En papel no se imprime: la hoja de la asesoría
            salía con el menú lateral pegado al margen. Si no cabe de alto,
            desplaza ella sola. */}
        <div className="hidden md:flex md:overflow-y-auto print:hidden!">
          <Sidebar
            rol={rol}
            alerts={alertCount}
            plegado={menuPlegado}
            onPlegar={() => setMenuPlegado(v => !v)}
            onChangePassword={() => setShowChangePassword(true)}
            onLogout={() => { salir() }}
          />
        </div>

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Arriba del todo: avisa cuando se ha publicado una versión nueva. */}
          <AvisoVersion />
          {/* Mobile header */}
          <div className="md:hidden print:hidden!">
            <MobileHeader alerts={alertCount} onMenuOpen={() => setDrawerOpen(true)} />
          </div>

          {/* Mobile drawer */}
          <Drawer
            rol={rol}
            alerts={alertCount}
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onChangePassword={() => setShowChangePassword(true)}
            onLogout={() => { salir() }}
          />

          {/* Migrar los datos viejos del navegador escribe en reservas, cobros y
              reparaciones: solo quien gestiona. */}
          {rol === 'gestion' && <MigrateLocalData />}
          {erroresCarga.length > 0 && (
            <div role="alert" className="fixed top-2 left-1/2 -translate-x-1/2 z-50 max-w-xl bg-red-600 text-white text-sm rounded-lg shadow-lg px-4 py-2.5 print:hidden">
              <b>No se han podido cargar todos los datos</b> ({erroresCarga.join(', ')}).
              Lo que ves puede estar incompleto: no vuelvas a meter nada y recarga la página.
              Si sigue, avisa a Rober.
            </div>
          )}
          {errorGuardado && (
            <div role="alert" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-xl bg-red-600 text-white text-sm rounded-lg shadow-lg px-4 py-2.5 flex items-start gap-3 print:hidden">
              <span>{errorGuardado} Comprueba la conexión y vuelve a hacerlo.</span>
              <button onClick={cierraErrorGuardado} className="font-bold shrink-0" aria-label="Cerrar aviso">✕</button>
            </div>
          )}
          {/* «Preguntar a la aplicación»: flota en todas las pantallas de quien
              ve el dinero. Mónica y Cande entran solo a subir el parte, así que
              no tienen nada que preguntarle. */}
          {rol === 'gestion' && <PreguntarApp />}
          {/* Salta al entrar y vuelve cada vez hasta que no quede ninguno. */}
          <RecuerdaPantalla rol={rol} />
          {rol === 'gestion' && <AvisoSolapes onCerrar={() => setSolapesVistos(true)} />}
          {/* Las conformidades por enviar, igual: salta al entrar y «Ahora no»
              la calla hasta la próxima vez. Después de la de pisadas. */}
          {rol === 'gestion' && <AvisoConformidades esperar={!solapesVistos && solapes(reservations).length > 0}
            onCerrar={() => setConformidadesVistas(true)} />}
          {/* En rojo, las reservas que no cuadran (lib/reclamaciones.ts), igual. */}
          {rol === 'gestion' && <AvisoReclamaciones
            esperar={(!solapesVistos && solapes(reservations).length > 0)
              || (!conformidadesVistas && conformidadesPorEnviar(reservations, payments).length > 0)}
            onCerrar={() => setReclamacionesVistas(true)} />}
          {/* Cada 15 días, la copia de seguridad sola: Descargas y correo. */}
          {rol === 'gestion' && <CopiaAutomatica />}
          {/* Una vez al mes, apuntar lo que publica Booking. La última. */}
          {rol === 'gestion' && <AvisoBooking esperar={
            (!solapesVistos && solapes(reservations).length > 0)
            || (!conformidadesVistas && conformidadesPorEnviar(reservations, payments).length > 0)
            || (!reclamacionesVistas && hayReclamaciones)} />}
          {/* «← Volver a …» en todas las pantallas, en cuanto hay a dónde volver. */}
          <BotonVolver />
          <main className="flex-1 min-h-0 overflow-auto print:overflow-visible">
            {/* Las rutas se montan según el rol: lo que alguien no puede ver
                no existe para su sesión, así que escribir «/cobros» a mano
                tampoco lleva a ninguna parte. */}
            <Routes>
              {rol === 'gastos' ? (
                <>
                  <Route path="/subir" element={<EntradaRapida />} />
                  <Route path="/limpieza" element={<SubirLimpieza />} />
                  <Route path="/registro" element={<Registro />} />
                </>
              ) : (
                <>
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/planning" element={<Planning />} />
                  <Route path="/edificios" element={<Edificios />} />
                  <Route path="/reservas" element={<Reservations />} />
                  <Route path="/precios" element={<Prices />} />
                  <Route path="/precios/real-estate" element={<TarifaRealEstate />} />
                  <Route path="/reparaciones" element={<Navigate to="/gastos?tab=reparaciones" replace />} />
                  <Route path="/gastos" element={<Costos />} />
                  <Route path="/cobros" element={<Collections />} />
                  <Route path="/analitica" element={<Analytics />} />
                  <Route path="/asesoria" element={<Asesoria />} />
                  <Route path="/locales" element={<Locales />} />
                  <Route path="/lucar" element={<LuCar />} />
                  <Route path="/acuerdos" element={<Acuerdos />} />
                  <Route path="/gestoras" element={<ControlArenal />} />
                  <Route path="/arenal" element={<Navigate to="/gestoras" replace />} />
                  <Route path="/registro" element={<Registro />} />
                  <Route path="/reclamaciones" element={<RegistroReclamaciones />} />
                  <Route path="/limpieza" element={<SubirLimpieza />} />
                  <Route path="/config" element={<ApartmentsConfig />} />
                </>
              )}
              <Route path="*" element={<Navigate to={INICIO[rol]} replace />} />
            </Routes>
            {/* Hueco al final de cada pantalla: al bajar del todo, «← Volver» y
                «Preguntar», que flotan abajo, quedan sobre él y no tapan la
                última fila (Luis, 08/11/2026: el TOTAL ANUAL de Cobros quedaba
                debajo de los dos botones). */}
            <div className="h-24 print:hidden" aria-hidden="true" />
          </main>
        </div>
      </div>
    </BrowserRouter>
  )
}
