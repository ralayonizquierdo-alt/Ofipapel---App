// Gestor de Pedidos 2.0 como MÓDULO INDEPENDIENTE (Rober, 9/12/2026: «a través del ERP no puedo hacerlo en el móvil,
// se me cortan los menús»). Se entra por /gestor-movil (con el login, la doble verificación y los permisos de siempre)
// y, mientras dure la sesión de esa pestaña, el ERP se enseña SIN el marco de ventanas: una barra arriba con «Volver»
// y «Gestor», y la pantalla a todo lo ancho. Los pedidos que se abren desde el Gestor se ven aquí mismo, y al cerrarlos
// se vuelve al Gestor (nunca se cierra todo). «Ir al ERP» quita el modo y vuelve al ERP normal.
//
// No hay pantallas duplicadas: son las MISMAS del ERP (mismas funciones, mismos permisos en el servidor), solo cambia
// el marco. Las rutas siguen siendo las del ERP, así que cualquier enlace interno funciona igual.

import { useEffect } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, LayoutGrid, LogOut } from 'lucide-react'
import { SinPermiso, usePermisos } from '../../lib/PermisosContext'

const CLAVE = 'erp_modo_gestor_movil'
export const RUTA_GESTOR = '/gestor-pedidos-proveedor/semanal'

export function modoGestorMovil(): boolean {
  try { return sessionStorage.getItem(CLAVE) === '1' } catch { return false }
}

/** /gestor-movil: activa el modo en esta pestaña y abre el Gestor. */
export function EntrarGestorMovil() {
  try { sessionStorage.setItem(CLAVE, '1') } catch { /* sin almacenamiento: se ve el ERP normal */ }
  return <Navigate to={RUTA_GESTOR} replace />
}

export function GestorMovilShell() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const permisos = usePermisos()
  const enGestor = pathname.startsWith('/gestor-pedidos-proveedor')

  // La X y «Salir» de las fichas (GwRecordBar) cierran solo esa pantalla: aquí se vuelve atrás, o al Gestor.
  useEffect(() => {
    const h = () => (window.history.length > 1 ? navigate(-1) : navigate(RUTA_GESTOR))
    window.addEventListener('erp:cerrar-ventana', h)
    return () => window.removeEventListener('erp:cerrar-ventana', h)
  }, [navigate])

  // «/» (escritorio vacío del ERP) no existe en el módulo: se va al Gestor.
  if (pathname === '/') return <Navigate to={RUTA_GESTOR} replace />

  const salirAlErp = () => {
    try { sessionStorage.removeItem(CLAVE) } catch { /* nada */ }
    window.location.assign(`${import.meta.env.BASE_URL.replace(/\/$/, '')}${enGestor ? pathname + search : RUTA_GESTOR}`)
  }

  const btn = 'inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold'
  return (
    <div className="flex min-h-dvh flex-col bg-[#f3f6fb] text-[#1b2540]">
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b border-[#e1e7f3] bg-white px-2 py-1 shadow-[0_1px_3px_rgba(20,40,90,0.08)]">
        {enGestor ? (
          <span className="px-2 text-[16px] font-bold">Gestor de Pedidos 2.0</span>
        ) : (
          <>
            <button type="button" onClick={() => navigate(-1)} className={`${btn} text-[#1d3a8a] hover:bg-[#eef2fb]`} aria-label="Volver">
              <ChevronLeft size={20} aria-hidden /> Volver
            </button>
            <button type="button" onClick={() => navigate(RUTA_GESTOR)} className={`${btn} text-[#1d3a8a] hover:bg-[#eef2fb]`}>
              <LayoutGrid size={18} aria-hidden /> Gestor
            </button>
          </>
        )}
        <button type="button" onClick={salirAlErp} className={`${btn} ml-auto text-[#5b6680] hover:bg-[#eef2fb]`} title="Ver esta pantalla dentro del ERP normal">
          <LogOut size={18} aria-hidden /> Ir al ERP
        </button>
      </header>
      <main className="min-w-0 flex-1 overflow-x-auto p-2 sm:p-4">
        {permisos.cargando ? <div className="p-4 text-[14px]">Cargando permisos…</div> : permisos.puedeRuta(pathname) ? <Outlet /> : <SinPermiso />}
      </main>
    </div>
  )
}
