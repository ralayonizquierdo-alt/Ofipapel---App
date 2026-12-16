// Navegación de las pantallas de Roturas. La app original era de Next.js; aquí se ofrecen las mismas
// piezas (useRouter, usePathname, useSearchParams, Link) sobre el enrutador del ERP, para que las
// pantallas no cambien.

import * as React from 'react'
import { Link as EnlaceRouter, useLocation, useNavigate, useSearchParams as useParametros } from 'react-router-dom'

/** Rutas del ERP donde vive cada parte. */
export const RUTAS = {
  almacen: '/roturas-peticion',
  etiquetas: '/roturas-peticion/etiquetas',
  destruir: '/roturas-peticion/destruir',
  separados: '/roturas-peticion/separados',
  compras: '/roturas-peticion/gestion',
  analisis: '/roturas-peticion/analisis',
  operativa: '/roturas-peticion/operativa',
  sinConexion: '/roturas-peticion/sin-conexion',
  administracion: '/roturas-peticion/administracion',
  expediente: (id: string) => `/roturas-peticion/expediente/${id}`,
  resguardo: (id: string) => `/roturas-peticion/expediente/${id}/resguardo`,
}

/** Dirección completa de una ruta, para abrirla en otra pestaña con window.open. */
export function direccion(ruta: string): string {
  return import.meta.env.BASE_URL.replace(/\/$/, '') + ruta
}

const oyentes = new Set<() => void>()
/** Avisa a las pantallas abiertas de que hay que volver a leer los datos. */
export function emitirRefresco() {
  for (const f of [...oyentes]) f()
}
export function alRefrescar(f: () => void): () => void {
  oyentes.add(f)
  return () => {
    oyentes.delete(f)
  }
}

export function useRouter() {
  const navigate = useNavigate()
  return React.useMemo(
    () => ({
      refresh: emitirRefresco,
      push: (a: string) => navigate(a),
      replace: (a: string, _opciones?: { scroll?: boolean }) => navigate(a, { replace: true }),
      back: () => navigate(-1),
    }),
    [navigate],
  )
}

export function usePathname(): string {
  return useLocation().pathname
}

export function useSearchParams(): URLSearchParams {
  return useParametros()[0]
}

type PropsEnlace = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { href: string }
const Link = React.forwardRef<HTMLAnchorElement, PropsEnlace>(function Link({ href, ...resto }, ref) {
  return <EnlaceRouter ref={ref} to={href} {...resto} />
})
export default Link
