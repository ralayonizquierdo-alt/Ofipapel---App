// Gestor de Devoluciones 2.0: la app «Devoluciones y Roturas» dentro del ERP, con sus mismas pantallas.
// Aquí están el marco (menú lateral y fondo) y las rutas; los datos van por ./datos.ts contra el ERP.

import { BookOpen } from 'lucide-react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'

import AlmacenPage from './almacen/pagina'
import DestruirPage from './almacen/destruir'
import SeparadosPage from './almacen/separados'
import AlmacenSinConexionPage from './almacen/sin-conexion'
import AdminPage from './admin/pagina'
import { Topbar } from './marco/topbar'
import EtiquetasPage from './almacen/etiquetas'
import ComprasPage from './compras/pagina'
import DireccionPage from './direccion/pagina'
import ExpedienteDetallePage from './expediente/pagina'
import ResguardoExpedientePage from './expediente/resguardo'
import ImportarHistoricoPage from './importar/pagina'
import { OperativaDevoluciones } from './operativa'
import { Cargando } from './cargando'
import { usePerfil } from './datos'
import { modulosVisibles, ROL_LABEL } from './dominio/roles'
import { cn } from './lib/utils'
import Link, { RUTAS } from './nav'
import { Toaster } from './ui/sonner'

const base = import.meta.env.BASE_URL

export function RoturasApp() {
  const { cargando, perfil } = usePerfil()
  const { pathname } = useLocation()
  if (cargando) return <div className="rax min-h-full"><Cargando /></div>
  if (!perfil) return <div className="rax min-h-full"><Cargando error="Tu grupo de acceso no tiene marcado el Gestor de Devoluciones." /></div>

  const modulos = modulosVisibles(perfil.rol)
  // El más largo que coincide: «Petición de Abono» es también el principio de las demás direcciones.
  const activo = [...modulos, { href: RUTAS.operativa }]
    .filter((m) => pathname === m.href || pathname.startsWith(m.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href
  const enlace = (on: boolean) =>
    cn(
      'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
      on ? 'bg-sidebar-accent text-sidebar-accent-foreground' : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
    )
  const soloCompras = perfil.rol === 'compras'
  const gestiona = perfil.compras
  const gerencia = perfil.rol === 'direccion' || perfil.rol === 'admin'

  return (
    <div className="rax relative flex min-h-full flex-col md:flex-row">
      <aside className="bg-sidebar text-sidebar-foreground hidden shrink-0 flex-col md:flex md:w-56 md:border-r print:hidden">
        <div className="border-sidebar-border flex h-14 items-center gap-2 border-b px-4">
          <img src={`${base}marca/logo-devoluciones.png`} alt="Ofipapel" width={110} height={57} className="h-9 w-auto" />
        </div>
        <p className="text-sidebar-foreground/60 px-4 pt-3 text-xs font-semibold tracking-wide uppercase">Gestor de Devoluciones 2.0</p>
        <nav className="flex flex-1 flex-col gap-1 p-2">
          {modulos.map((m) => {
            const Icono = m.icon
            return (
              <Link key={m.href} href={m.href} className={enlace(activo === m.href)}>
                <Icono className="size-4" />
                {m.label}
              </Link>
            )
          })}
          <Link href={RUTAS.operativa} className={enlace(activo === RUTAS.operativa)}>
            <BookOpen className="size-4" />
            Operativa
          </Link>
        </nav>
        <p className="text-sidebar-foreground/60 border-t px-4 py-3 text-xs">
          {perfil.nombre}
          <br />
          {ROL_LABEL[perfil.rol]}
        </p>
      </aside>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-[0.16] print:hidden"
          style={{ backgroundImage: `url(${base}marca/fondo-ofipapel.jpg)` }}
        />
        <Topbar perfil={perfil} modulos={[...modulos, { href: RUTAS.operativa, label: 'Operativa', icon: BookOpen, roles: [] }]} />
        <main className="relative flex-1 p-4 md:p-6 print:p-0">
          <Routes>
            <Route index element={soloCompras ? <Navigate to={RUTAS.compras} replace /> : <AlmacenPage />} />
            <Route path="etiquetas" element={<EtiquetasPage />} />
            <Route path="destruir" element={<DestruirPage />} />
            <Route path="separados" element={<SeparadosPage />} />
            <Route path="gestion" element={gestiona ? <ComprasPage /> : <Cargando error="Esta parte es de Compras y Gerencia." />} />
            <Route path="analisis" element={gerencia ? <DireccionPage /> : <Cargando error="Esta parte es de Gerencia." />} />
            <Route path="sin-conexion" element={<AlmacenSinConexionPage />} />
            <Route path="administracion" element={gerencia ? <AdminPage /> : <Cargando error="Esta parte es de Gerencia." />} />
            <Route path="importar" element={<ImportarHistoricoPage />} />
            <Route path="operativa" element={<OperativaDevoluciones />} />
            <Route path="expediente/:id" element={<ExpedienteDetallePage />} />
            <Route path="expediente/:id/resguardo" element={<ResguardoExpedientePage />} />
            <Route path="*" element={<Navigate to={RUTAS.almacen} replace />} />
          </Routes>
        </main>
      </div>
      <Toaster />
    </div>
  )
}
