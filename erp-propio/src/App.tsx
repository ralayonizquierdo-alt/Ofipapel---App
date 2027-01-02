import type { ReactNode } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/AuthContext'
import { Layout } from './components/Layout'
import { LoginPage } from './pages/LoginPage'
import { RoturasApp } from './roturas-app/RoturasApp'
// TEMPORAL (fase 6 de roturas): se borra al terminar la migración. Sin entrada de menú.
import { ImportarRoturasPage } from './pages/compras/roturas/ImportarRoturasPage'
import { PanelControlPage } from './pages/panel/PanelControlPage'
import { GeneradorListadosPage } from './pages/listados/GeneradorListadosPage'
import { ArticulosListPage } from './pages/articulos/ArticulosListPage'
import { ArticuloFichaPage } from './pages/articulos/ArticuloFichaPage'
import { ClienteFichaPage } from './pages/clientes/ClienteFichaPage'
import { ClientesListPage } from './pages/clientes/ClientesListPage'
import { ProveedorFichaPage } from './pages/proveedores/ProveedorFichaPage'
import { ProveedoresListPage } from './pages/proveedores/ProveedoresListPage'
import { AlmacenesPage } from './pages/AlmacenesPage'
import { TiendaFichaPage } from './pages/archivo/TiendaFichaPage'
import { EmpleadoFichaPage } from './pages/archivo/EmpleadoFichaPage'
import { GruposAccesoPage } from './pages/archivo/GruposAccesoPage'
import { PermisosProvider } from './lib/PermisosContext'
import { EmpresaPage } from './pages/archivo/EmpresaPage'
import { FormaPagoFichaPage } from './pages/archivo/FormaPagoFichaPage'
import { CodigoPostalFichaPage } from './pages/archivo/CodigoPostalFichaPage'
import { BancoFichaPage } from './pages/archivo/BancoFichaPage'
import { MonedaFichaPage } from './pages/archivo/MonedaFichaPage'
import { TipoClienteFichaPage } from './pages/clientes/TipoClienteFichaPage'
import { AlmacenUtilRoutes } from './pages/almacen/utilidades/AlmacenUtilRoutes'
import { PedidoProveedorFichaPage } from './pages/compras/pedidos/PedidoProveedorFichaPage'
import { PedidoGeminisWinPage } from './pages/compras/pedidos/PedidoGeminisWinPage'
import { CreacionRapidaPedidosPage } from './pages/compras/pedidos/CreacionRapidaPedidosPage'
import { PagoProveedorFichaPage } from './pages/compras/pagos/PagoProveedorFichaPage'
import { GestorPagosProveedorPage } from './pages/compras/pagos/GestorPagosProveedorPage'
import { GestorCobrosClientePage } from './pages/facturacion/cobros/GestorCobrosClientePage'
import { CobroClienteFichaPage } from './pages/facturacion/cobros/CobroClienteFichaPage'
import { FacturaProveedorFichaPage } from './pages/compras/facturas/FacturaProveedorFichaPage'
import { GestorSemanalPage } from './pages/compras/gestor2/GestorSemanalPage'
import { TransportistaFichaPage } from './pages/compras/transportistas/TransportistaFichaPage'
import { PeticionFichaPage } from './pages/compras/peticiones/PeticionFichaPage'
import { GenerarPeticionHost } from './pages/compras/peticiones/GenerarPeticionDialog'
import { UtilidadesHost } from './pages/utilidades/UtilidadesHost'
import { UtilidadesRoutes } from './pages/utilidades/UtilidadesRoutes'
import { PedidoFichaPage } from './pages/ventas/pedidos/PedidoFichaPage'
import { PresupuestosPage } from './pages/ventas/pedidos/PresupuestosPage'
import { TpvPage } from './pages/ventas/tpv/TpvPage'
import { VentaFichaPage } from './pages/ventas/ventas/VentaFichaPage'
import { RepartoFichaPage } from './pages/ventas/repartos/RepartoFichaPage'
import { GestorPedidosPage } from './pages/ventas/gestores/GestorPedidosPage'
import { GestorPresupuestosPage } from './pages/ventas/gestores/GestorPresupuestosPage'
import { CatalogosOfertasPage } from './pages/ventas/ofertas/CatalogosOfertasPage'
import { NumeroSerieFichaPage } from './pages/ventas/series/NumeroSerieFichaPage'
import { ReparacionFichaPage } from './pages/ventas/reparaciones/ReparacionFichaPage'
import { VendedorFichaPage } from './pages/ventas/vendedores/VendedorFichaPage'
import { RepartidorFichaPage } from './pages/ventas/maestros/RepartidorFichaPage'
import { ZonaFichaPage } from './pages/ventas/maestros/ZonaFichaPage'
import { RutaFichaPage } from './pages/ventas/maestros/RutaFichaPage'
import { VehiculoFichaPage } from './pages/ventas/maestros/VehiculoFichaPage'
import { LicitacionesPage } from './pages/ventas/licitaciones/LicitacionesPage'
import { CertificadosPage } from './pages/ventas/licitaciones/CertificadosPage'
import { AcuerdosPreciosPage } from './pages/ventas/acuerdos/AcuerdosPreciosPage'
import { FamiliaFichaPage } from './pages/almacen/FamiliaFichaPage'
import { MarcaFichaPage } from './pages/almacen/MarcaFichaPage'
import { PlantillaTarifaFichaPage } from './pages/almacen/PlantillaTarifaFichaPage'
import { MovimientoCajaFichaPage } from './pages/caja/MovimientoCajaFichaPage'
import { EntradaSalidaCajaPage } from './pages/caja/EntradaSalidaCajaPage'
import { AperturasCierresPage } from './pages/caja/AperturasCierresPage'
import { InformesCajaPage } from './pages/caja/InformesCajaPage'
import { TarifaOfertaFichaPage } from './pages/almacen/TarifaOfertaFichaPage'
import { ModificacionPreciosFichaPage } from './pages/almacen/ModificacionPreciosFichaPage'
import { TraspasoFichaPage } from './pages/almacen/traspasos/TraspasoFichaPage'
import { RegularizacionStockPage } from './pages/almacen/traspasos/RegularizacionStockPage'
import { InventarioFichaPage } from './pages/almacen/inventarios/InventarioFichaPage'
import { FacturaClienteFichaPage } from './pages/facturacion/FacturaClienteFichaPage'
import { GenerarFacturasPage } from './pages/facturacion/GenerarFacturasPage'
import { ListadoFacturasPage } from './pages/facturacion/ListadoFacturasPage'
import { ImprimirFacturasGwPage } from './pages/facturacion/ImprimirFacturasGwPage'
import { FacturasElectronicasPage } from './pages/facturacion/FacturasElectronicasPage'
import { CambiarClavePage } from './pages/CambiarClavePage'
import { PuertaSeguridad } from './components/claves/PuertaSeguridad'
import { RegistrosVerifactuPage } from './pages/RegistrosVerifactuPage'
import { ContabilidadRoutes } from './pages/contabilidad/ContabilidadRoutes'
import { ConfiguracionWebPage } from './pages/web/ConfiguracionWebPage'
import { ImportarPedidosWebPage } from './pages/web/ImportarPedidosWebPage'
import { SincronizarCatalogoPage } from './pages/web/SincronizarCatalogoPage'
import { ErroresWebPage } from './pages/web/ErroresWebPage'
import { PreciosWebPage } from './pages/web/PreciosWebPage'
import { CategoriasWebPage } from './pages/web/CategoriasWebPage'
import { PendientesServirPage } from './pages/web/PendientesServirPage'
import { StockReservadoPage } from './pages/web/StockReservadoPage'
import { EstadoPedidosWebPage } from './pages/web/EstadoPedidosWebPage'
import { DevolucionesWebPage } from './pages/web/DevolucionesWebPage'
import { ClientesWebPage } from './pages/web/ClientesWebPage'
import { CuponesWebPage } from './pages/web/CuponesWebPage'
import { RegistroSincronizacionPage } from './pages/web/RegistroSincronizacionPage'
import { EstadisticasWebPage } from './pages/web/EstadisticasWebPage'
import { PublicarArticulosWebPage } from './pages/web/PublicarArticulosWebPage'
import { WhatsAppWebPage } from './pages/web/WhatsAppWebPage'
import { ImagenesTextosWebPage } from './pages/web/ImagenesTextosWebPage'
import { VariacionesWebPage } from './pages/web/VariacionesWebPage'
import { RelacionadosWebPage } from './pages/web/RelacionadosWebPage'
import { FacturasPedidosWebPage } from './pages/web/FacturasPedidosWebPage'
import { EnviosWebPage } from './pages/web/EnviosWebPage'
import { PresupuestosWebPage } from './pages/web/PresupuestosWebPage'
import { ResenasWebPage } from './pages/web/ResenasWebPage'
import { CarritosAbandonadosWebPage } from './pages/web/CarritosAbandonadosWebPage'
import { ContenidosWebPage } from './pages/web/ContenidosWebPage'
import { CatalogoWebNuevaPage } from './pages/web/CatalogoWebNuevaPage'
import { VistaPreviaWebPage } from './pages/web/VistaPreviaWebPage'
import { ListadoVentasPage } from './pages/listados/ListadoVentasPage'
import { VentasArticuloPage } from './pages/listados/VentasArticuloPage'
import { ListadoReparacionesPage } from './pages/listados/ListadoReparacionesPage'
import { ListadoPresupuestosPage } from './pages/listados/ListadoPresupuestosPage'
import { CobrosTarjetasPage } from './pages/listados/CobrosTarjetasPage'
import { CobrosDivisasPage } from './pages/listados/CobrosDivisasPage'
import { AperturasCajonPage } from './pages/listados/AperturasCajonPage'
import { ListadoPedidosProveedorPage } from './pages/listados/ListadoPedidosProveedorPage'
import { ListadoProveedoresPage } from './pages/listados/ListadoProveedoresPage'
import { ListadoFacturasProveedorPage } from './pages/listados/ListadoFacturasProveedorPage'
import * as ListadosClientes from './pages/listados/clientes'
import { RecalcularDeudaPage } from './pages/clientes/RecalcularDeudaPage'
import { ArchivoRoutes } from './pages/archivo/ArchivoRoutes'
import { FichajeGestionPage } from './pages/archivo/FichajeGestionPage'
import { MiFichajeHost } from './pages/archivo/MiFichajeDialog'
import { FichajeApp } from './reparto-app/FichajeApp'
import { LiquidacionPage } from './pages/facturacion/LiquidacionPage'
import { RepartoApp } from './reparto-app/RepartoApp'
import { RepartoTv } from './reparto-app/RepartoTv'
import { CierreInactividad } from './components/shell/CierreInactividad'
import { FotografoMovil } from './pages/compras/gestor2/FotografoMovil'
import { EntrarGestorMovil, GestorMovilShell, modoGestorMovil } from './components/shell/GestorMovilShell'
import { DevolucionesShell, EntrarDevoluciones, modoDevoluciones, soloTieneDevoluciones } from './components/shell/DevolucionesShell'
import { usePermisos } from './lib/PermisosContext'
import { AvisoConformidad } from './components/shell/AvisoConformidad'

/**
 * Qué marco se enseña: el ERP de ventanas, el Gestor 2.0 a pantalla completa (móvil) o SOLO Devoluciones
 * (quien entra por /devoluciones, y a la fuerza quien solo tiene marcadas pantallas de Devoluciones).
 */
function MarcoSegunModo() {
  const permisos = usePermisos()
  const { session } = useAuth()
  const obligado = soloTieneDevoluciones(permisos)
  if (obligado || modoDevoluciones()) {
    return (
      <>
        <DevolucionesShell />
        {/* Quien solo usa Devoluciones no ve nunca el ERP: el aviso legal de la auditoría se le enseña aquí (Rober, 30/12/2026). */}
        <AvisoConformidad uid={session?.user.id ?? null} />
        <CierreInactividad />
      </>
    )
  }
  return (
    <>
      {modoGestorMovil() ? <><GestorMovilShell /><AvisoConformidad uid={session?.user.id ?? null} /></> : <Layout />}
      {/* Compras → Generar Petición: CTRL+P desde cualquier pantalla */}
      <GenerarPeticionHost />
      {/* Utilidades: Cambio de Tienda/Fecha, Seleccionar Periodo, Copia de Seguridad, Temporales */}
      <UtilidadesHost />
      <MiFichajeHost />
    </>
  )
}

function ProtectedArea() {
  const { session, loading } = useAuth()
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">Cargando…</div>
  if (!session) return <Navigate to="/login" replace />
  return (
    // Doble verificación y clave provisional antes de entrar (components/claves/PuertaSeguridad.tsx).
    <PuertaSeguridad key={session.user.id}>
    {/* Permisos por grupo de acceso: opciones en gris y rutas bloqueadas (src/lib/permisos.ts). */}
    <PermisosProvider>
      {/* Gestor 2.0 como módulo independiente para el móvil (/gestor-movil): las mismas pantallas sin el marco de ventanas. */}
      <MarcoSegunModo />
    </PermisosProvider>
    </PuertaSeguridad>
  )
}

// Pantallas a pantalla completa para el móvil (fuera del marco de ventanas), con la MISMA entrada que el ERP:
// sesión, doble verificación, clave propia y permisos. Sin sesión, va al login y vuelve aquí después.
const VOLVER_A = 'erp_volver_a'
const PANTALLAS_MOVIL = ['/fotografo-movil', '/gestor-movil', '/devoluciones']

function MovilProtegido({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  const { pathname } = useLocation()
  if (loading) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-400">Cargando…</div>
  if (!session) {
    try { sessionStorage.setItem(VOLVER_A, pathname) } catch { /* sin almacenamiento: vuelve al inicio */ }
    return <Navigate to="/login" replace />
  }
  return (
    <PuertaSeguridad key={session.user.id}>
      <PermisosProvider>
        {children}
        {/* En el móvil también se cierra la sesión por inactividad (Rober, 6/12/2026: «puede ser un agujero»). */}
        <CierreInactividad />
      </PermisosProvider>
    </PuertaSeguridad>
  )
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) return null
  if (session) {
    let destino = '/'
    try {
      const v = sessionStorage.getItem(VOLVER_A)
      sessionStorage.removeItem(VOLVER_A)
      if (v && PANTALLAS_MOVIL.includes(v)) destino = v
    } catch { /* sin almacenamiento */ }
    return <Navigate to={destino} replace />
  }
  return <>{children}</>
}

function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          {/* App de repartidores: pública (nombre + PIN), sin cuenta del ERP — src/reparto-app */}
          <Route path="/repartidor" element={<RepartoApp />} />
          {/* Pantalla de la TV de pedidos: sin ERP, con el código del enlace — src/reparto-app/RepartoTv.tsx */}
          <Route path="/reparto-tv" element={<RepartoTv />} />
          {/* Dirección corta para escribirla con el mando de la TV: enseña un código para vincularla desde el ERP */}
          <Route path="/tv" element={<RepartoTv />} />
          {/* La misma pantalla abierta desde el ERP (Control de Repartos → «Ver la pantalla»): con la sesión del empleado, sin enlace. */}
          <Route path="/reparto-pantalla" element={<RepartoTv interna />} />
          {/* Pantalla de fichar: pública (nombre + PIN), sin cuenta del ERP — la gestión está en Archivo → Fichaje */}
          <Route path="/fichaje" element={<FichajeApp />} />
          <Route path="/fotografo-movil" element={<MovilProtegido><FotografoMovil /></MovilProtegido>} />
          <Route path="/gestor-movil" element={<MovilProtegido><EntrarGestorMovil /></MovilProtegido>} />
          {/* Gestor de Devoluciones 2.0 como módulo propio (icono del Hub, app instalable): components/shell/DevolucionesShell.tsx */}
          <Route path="/devoluciones" element={<MovilProtegido><EntrarDevoluciones /></MovilProtegido>} />
          <Route element={<ProtectedArea />}>
            <Route path="/" element={null} />
            <Route path="/resumen" element={<PanelControlPage />} />
            <Route path="/listados" element={<GeneradorListadosPage />} />
            <Route path="/articulos" element={<ArticuloFichaPage />} />
            <Route path="/articulos/lista" element={<ArticulosListPage />} />
            <Route path="/articulos/:codigo" element={<ArticuloFichaPage />} />
            <Route path="/clientes" element={<ClienteFichaPage />} />
            <Route path="/clientes/lista" element={<ClientesListPage />} />
            <Route path="/clientes/:codigo" element={<ClienteFichaPage />} />
            <Route path="/proveedores" element={<ProveedorFichaPage />} />
            <Route path="/proveedores/lista" element={<ProveedoresListPage />} />
            <Route path="/proveedores/:codigo" element={<ProveedorFichaPage />} />
            <Route path="/almacenes" element={<AlmacenesPage />} />
            {/* Menú Archivo (maestros calcados de GeminisWin) */}
            <Route path="/tiendas/*" element={<TiendaFichaPage />} />
            <Route path="/empleados/*" element={<EmpleadoFichaPage />} />
            <Route path="/grupos-acceso/*" element={<GruposAccesoPage />} />
            <Route path="/empresa" element={<EmpresaPage />} />
            <Route path="/formas-pago/*" element={<FormaPagoFichaPage />} />
            <Route path="/codigos-postales/*" element={<CodigoPostalFichaPage />} />
            <Route path="/bancos/*" element={<BancoFichaPage />} />
            <Route path="/monedas/*" element={<MonedaFichaPage />} />
            <Route path="/tipos-cliente/*" element={<TipoClienteFichaPage />} />
            {/* Archivo → Parámetros, Zonas de servicio, Carga Cotización e Importar (sin captura) */}
            <Route path="/fichaje-gestion" element={<FichajeGestionPage />} />
            <Route path="/gestor-roturas" element={<Navigate to="/roturas-peticion/gestion" replace />} />
            <Route path="/importar-roturas-antiguas" element={<ImportarRoturasPage />} />
            {/* Gestor de Devoluciones 2.0: la app de Devoluciones y Roturas dentro del ERP (src/roturas-app). */}
            <Route path="/roturas-peticion/*" element={<RoturasApp />} />
            <Route path="/roturas-destruccion" element={<Navigate to="/roturas-peticion?tab=tareas" replace />} />
            <Route path="/archivo/*" element={<ArchivoRoutes />} />
            {/* Menú Almacén: «Listados Artículos» (06-20) sustituye a la pantalla antigua /stock */}
            <Route path="/stock" element={<Navigate to="/almacen/listados-articulos" replace />} />
            <Route path="/almacen/*" element={<AlmacenUtilRoutes />} />
            <Route path="/traspasos/*" element={<TraspasoFichaPage />} />
            <Route path="/regularizacion-stock/*" element={<RegularizacionStockPage />} />
            <Route path="/inventario/*" element={<InventarioFichaPage />} />
            <Route path="/tarifas-oferta/*" element={<TarifaOfertaFichaPage />} />
            <Route path="/modificacion-precios/*" element={<ModificacionPreciosFichaPage />} />
            <Route path="/compras" element={<PedidoProveedorFichaPage />} />
            <Route path="/pedidos-proveedor/*" element={<PedidoProveedorFichaPage />} />
            <Route path="/pedidos-geminiswin/*" element={<PedidoGeminisWinPage />} />
            <Route path="/creacion-rapida-pedidos" element={<CreacionRapidaPedidosPage />} />
            <Route path="/pagos-proveedor/*" element={<PagoProveedorFichaPage />} />
            <Route path="/gestor-pagos-proveedor" element={<GestorPagosProveedorPage />} />
            <Route path="/facturas-proveedor/*" element={<FacturaProveedorFichaPage />} />
            <Route path="/gestor-pedidos-proveedor/semanal" element={<GestorSemanalPage />} />
            {/* El Gestor antiguo (imitación de GeminisWin) se eliminó el 6/12/2026: su dirección lleva al Gestor 2.0. */}
            <Route path="/gestor-pedidos-proveedor" element={<Navigate to="/gestor-pedidos-proveedor/semanal" replace />} />
            <Route path="/transportistas/*" element={<TransportistaFichaPage />} />
            <Route path="/peticiones/*" element={<PeticionFichaPage />} />
            <Route path="/pedidos/*" element={<PedidoFichaPage />} />
            <Route path="/presupuestos/*" element={<PresupuestosPage />} />
            <Route path="/tpv/*" element={<TpvPage />} />
            <Route path="/ventas/*" element={<VentaFichaPage />} />
            {/* Menú Caja (la pantalla provisional antigua VentasPage queda sin enrutar) */}
            <Route path="/caja" element={<Navigate to="/caja/aperturas" replace />} />
            <Route path="/caja/movimientos/*" element={<MovimientoCajaFichaPage />} />
            <Route path="/caja/listado" element={<InformesCajaPage />} />
            <Route path="/caja/entrada" element={<EntradaSalidaCajaPage key="entrada" tipo="entrada" />} />
            <Route path="/caja/salida" element={<EntradaSalidaCajaPage key="salida" tipo="salida" />} />
            <Route path="/caja/apertura" element={<Navigate to="/caja/aperturas/nuevo" replace />} />
            <Route path="/caja/cierre" element={<Navigate to="/caja/aperturas?cerrar=1" replace />} />
            <Route path="/caja/aperturas/*" element={<AperturasCierresPage />} />
            {/* El seguimiento va ahora dentro de Control de Repartos (misma ventana). */}
            <Route path="/repartos/seguimiento" element={<Navigate to="/repartos" replace />} />
            <Route path="/repartos/generar" element={<Navigate to="/repartos?generar=1" replace />} />
            <Route path="/repartos/*" element={<RepartoFichaPage />} />
            <Route path="/gestor-pedidos" element={<GestorPedidosPage />} />
            <Route path="/gestor-presupuestos" element={<GestorPresupuestosPage />} />
            <Route path="/ofertas-demanda" element={<CatalogosOfertasPage />} />
            <Route path="/catalogos-impresos" element={<Navigate to="/ofertas-demanda" replace />} />
            <Route path="/numeros-serie/*" element={<NumeroSerieFichaPage />} />
            <Route path="/reparaciones/*" element={<ReparacionFichaPage />} />
            <Route path="/vendedores/*" element={<VendedorFichaPage tipo="vendedor" />} />
            <Route path="/tecnicos/*" element={<VendedorFichaPage tipo="tecnico" />} />
            <Route path="/repartidores/*" element={<RepartidorFichaPage />} />
            <Route path="/zonas-territoriales/*" element={<ZonaFichaPage />} />
            <Route path="/rutas-reparto/*" element={<RutaFichaPage />} />
            <Route path="/vehiculos/*" element={<VehiculoFichaPage />} />
            <Route path="/licitaciones" element={<LicitacionesPage />} />
            <Route path="/licitaciones/certificados" element={<CertificadosPage />} />
            <Route path="/acuerdos-precios" element={<AcuerdosPreciosPage />} />
            <Route path="/familias/*" element={<FamiliaFichaPage />} />
            <Route path="/marcas/*" element={<MarcaFichaPage />} />
            <Route path="/plantillas-tarifas/*" element={<PlantillaTarifaFichaPage />} />
            {/* «Pagos» (barra lateral) es el Gestor de Pagos de Clientes (cobros); los pagos a proveedor siguen en Compras */}
            <Route path="/pagos" element={<Navigate to="/gestor-cobros-clientes" replace />} />
            <Route path="/gestor-cobros-clientes" element={<GestorCobrosClientePage />} />
            <Route path="/cobros-clientes/*" element={<CobroClienteFichaPage />} />
            {/* Menú Facturación (la antigua FacturacionPage provisional queda desenrutada) */}
            <Route path="/facturacion/imprimir" element={<ImprimirFacturasGwPage />} />
            <Route path="/facturacion/electronicas" element={<FacturasElectronicasPage />} />
            <Route path="/facturacion/*" element={<FacturaClienteFichaPage />} />
            <Route path="/generar-facturas" element={<GenerarFacturasPage />} />
            <Route path="/listado-facturas" element={<ListadoFacturasPage />} />
            <Route path="/liquidacion" element={<LiquidacionPage />} />
            {/* Ventas → Listados y Compras → Listados (pieza común GwListado) */}
            <Route path="/listados-ventas/ventas" element={<ListadoVentasPage />} />
            <Route path="/listados-ventas/articulos" element={<VentasArticuloPage />} />
            <Route path="/listados-ventas/reparaciones" element={<ListadoReparacionesPage />} />
            <Route path="/listados-ventas/presupuestos" element={<ListadoPresupuestosPage />} />
            <Route path="/listados-ventas/tarjetas" element={<CobrosTarjetasPage />} />
            <Route path="/listados-ventas/divisas" element={<CobrosDivisasPage />} />
            <Route path="/listados-ventas/cajon" element={<AperturasCajonPage />} />
            <Route path="/listados-compras/pedidos" element={<ListadoPedidosProveedorPage />} />
            <Route path="/listados-compras/proveedores" element={<ListadoProveedoresPage />} />
            <Route path="/listados-compras/facturas" element={<ListadoFacturasProveedorPage />} />
            {/* Clientes → Listados, Facturación → Listados (pend. de cobro, extracto), Ventas → List Pedidos y Recalcular deuda */}
            <Route path="/listados-clientes/clientes" element={<ListadosClientes.ListadoClientesPage />} />
            <Route path="/listados-clientes/ventas-facturas" element={<ListadosClientes.VentasFacturasClientePage />} />
            <Route path="/listados-clientes/zonas" element={<ListadosClientes.ClientesZonasPage />} />
            <Route path="/listados-clientes/no-pagado" element={<ListadosClientes.ClientesImpagadosPage />} />
            <Route path="/listados-facturacion/pendiente-cobro" element={<ListadosClientes.PendienteCobroPage />} />
            <Route path="/listados-facturacion/extracto" element={<ListadosClientes.ExtractoClientesPage />} />
            <Route path="/listados-ventas/pedidos" element={<ListadosClientes.ListadoPedidosClientesPage />} />
            <Route path="/recalcular-deuda" element={<RecalcularDeudaPage />} />
            <Route path="/cambiar-clave" element={<CambiarClavePage />} />
            {/* Utilidades → Examinar y Archivo → Periodos o Ejercicios (sin captura) */}
            <Route path="/utilidades/*" element={<UtilidadesRoutes />} />
            <Route path="/registros-verifactu" element={<RegistrosVerifactuPage />} />
            {/* Menú Contabilidad */}
            <Route path="/contabilidad/*" element={<ContabilidadRoutes />} />
            {/* Menú Web (WooCommerce, solo lectura de la web) */}
            {/* Web nueva (en pruebas): contenidos que lee el sitio web-nueva/ */}
            <Route path="/web/contenidos" element={<ContenidosWebPage />} />
            <Route path="/web/catalogo-web" element={<CatalogoWebNuevaPage />} />
            <Route path="/web/vista-previa" element={<VistaPreviaWebPage />} />
            <Route path="/web/configuracion" element={<ConfiguracionWebPage />} />
            <Route path="/web/importar-pedidos" element={<ImportarPedidosWebPage />} />
            <Route path="/web/catalogo" element={<SincronizarCatalogoPage />} />
            <Route path="/web/errores" element={<ErroresWebPage />} />
            <Route path="/web/precios" element={<PreciosWebPage />} />
            <Route path="/web/categorias" element={<CategoriasWebPage />} />
            <Route path="/web/pendientes" element={<PendientesServirPage />} />
            <Route path="/web/stock-reservado" element={<StockReservadoPage />} />
            <Route path="/web/estado-pedidos" element={<EstadoPedidosWebPage />} />
            <Route path="/web/devoluciones" element={<DevolucionesWebPage />} />
            <Route path="/web/clientes" element={<ClientesWebPage />} />
            <Route path="/web/clientes-empresa" element={<ClientesWebPage empresa />} />
            <Route path="/web/cupones" element={<CuponesWebPage />} />
            <Route path="/web/registro" element={<RegistroSincronizacionPage />} />
            <Route path="/web/estadisticas" element={<EstadisticasWebPage />} />
            <Route path="/web/publicar" element={<PublicarArticulosWebPage />} />
            <Route path="/web/whatsapp" element={<WhatsAppWebPage />} />
            <Route path="/web/imagenes-textos" element={<ImagenesTextosWebPage />} />
            <Route path="/web/variaciones" element={<VariacionesWebPage />} />
            <Route path="/web/relacionados" element={<RelacionadosWebPage />} />
            <Route path="/web/facturas-pedidos" element={<FacturasPedidosWebPage />} />
            <Route path="/web/envios" element={<EnviosWebPage />} />
            <Route path="/web/presupuestos" element={<PresupuestosWebPage />} />
            <Route path="/web/resenas" element={<ResenasWebPage />} />
            <Route path="/web/carritos-abandonados" element={<CarritosAbandonadosWebPage />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
