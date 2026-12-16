// Gestor de Devoluciones 2.0 como MÓDULO INDEPENDIENTE (Rober, 16/12/2026: «no quiero darle acceso a todo el ERP al
// chico del almacén, sino solamente a la parte de devoluciones»). Mismo patrón que el Gestor 2.0 en el móvil
// (GestorMovilShell): son las MISMAS pantallas y los mismos permisos en el servidor; solo cambia el marco.
//
// Hay dos maneras de estar en este modo:
//   · OBLIGADO: el grupo de acceso del empleado solo tiene marcadas pantallas de Devoluciones. No ve el ERP, no hay
//     botón para salir a él y cualquier otra dirección le devuelve aquí. (La seguridad de verdad está en el servidor:
//     sin el permiso, las demás pantallas no le darían datos aunque llegase a ellas.)
//   · ELEGIDO: cualquiera que entre por /devoluciones (p. ej. desde el Hub o el icono instalado en el móvil). Puede
//     volver al ERP con «Salir al ERP».
// En este modo la pestaña lleva el icono marrón de la caja rota del Hub y se puede instalar como app propia.

import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { SinPermiso, usePermisos } from '../../lib/PermisosContext'

const CLAVE = 'erp_modo_devoluciones'
export const RUTA_DEVOLUCIONES = '/roturas-peticion'
const PERMISOS_DEVOLUCIONES = ['/roturas-peticion', '/gestor-roturas', '/roturas-destruccion']
const base = import.meta.env.BASE_URL

/** Este dispositivo está usando Devoluciones como pantalla propia. */
export function modoDevoluciones(): boolean {
  try { return localStorage.getItem(CLAVE) === '1' } catch { return false }
}

/** El empleado solo tiene Devoluciones: no puede ver el resto del ERP. Nunca vale para administradores. */
export function soloTieneDevoluciones(p: { cargando: boolean; admin: boolean; realAdmin: boolean; codigos: ReadonlySet<string> }): boolean {
  if (p.cargando || p.admin || p.realAdmin || p.codigos.size === 0) return false
  for (const c of p.codigos) if (!PERMISOS_DEVOLUCIONES.includes(c)) return false
  return true
}

/** Quita el modo en este dispositivo y abre el ERP normal. */
export function salirDeDevoluciones() {
  try { localStorage.removeItem(CLAVE) } catch { /* nada */ }
  window.location.assign(base)
}

/** /devoluciones: activa el modo en este dispositivo y abre el Gestor de Devoluciones. */
export function EntrarDevoluciones() {
  try { localStorage.removeItem('erp_modo_gestor_movil'); sessionStorage.removeItem('erp_modo_gestor_movil'); localStorage.setItem(CLAVE, '1') } catch { /* sin almacenamiento: se ve dentro del ERP normal */ }
  return <Navigate to={RUTA_DEVOLUCIONES} replace />
}

/** Icono, título y «instalar como app» propios mientras se está en el módulo; al salir vuelven los del ERP. */
function useIdentidadDevoluciones() {
  useEffect(() => {
    const man = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    const manAntes = man?.getAttribute('href') ?? null
    if (man) man.setAttribute('href', `${base}devoluciones.webmanifest`)
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    const colorAntes = meta?.content ?? null
    if (meta) meta.content = '#B5651D'
    const iconos = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]'))
    const iconosAntes = iconos.map((l) => l.getAttribute('href'))
    iconos.forEach((l) => {
      const t = l.getAttribute('sizes')
      const fichero = l.rel === 'apple-touch-icon' ? 'apple-touch-icon.png' : t === '16x16' ? 'favicon-16x16.png' : t === '32x32' ? 'favicon-32x32.png' : 'icon-192.png'
      l.setAttribute('href', `${base}devoluciones-icono/${fichero}`)
    })
    const titulo = document.title
    document.title = 'Devoluciones · Ofipapel'
    return () => {
      iconos.forEach((l, i) => iconosAntes[i] && l.setAttribute('href', iconosAntes[i]))
      if (man && manAntes) man.setAttribute('href', manAntes)
      if (meta && colorAntes) meta.content = colorAntes
      document.title = titulo
    }
  }, [])
}

export function DevolucionesShell() {
  const { pathname } = useLocation()
  const permisos = usePermisos()
  useIdentidadDevoluciones()

  // Fuera del módulo no hay nada que ver en este modo: se vuelve a Devoluciones. Las dos direcciones antiguas
  // (/gestor-roturas y /roturas-destruccion) se dejan pasar porque ellas mismas redirigen dentro del módulo.
  const dentro = pathname.startsWith(RUTA_DEVOLUCIONES) || pathname === '/gestor-roturas' || pathname === '/roturas-destruccion'
  if (!dentro) return <Navigate to={RUTA_DEVOLUCIONES} replace />

  return (
    <div className="flex min-h-dvh flex-col [&>*]:flex-1">
      {permisos.cargando ? (
        <div className="flex min-h-dvh items-center justify-center text-sm text-slate-500">Cargando…</div>
      ) : permisos.puedeRuta(pathname) ? (
        <Outlet />
      ) : (
        <SinPermiso />
      )}
    </div>
  )
}
