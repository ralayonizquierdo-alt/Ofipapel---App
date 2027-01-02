// Árbol de menús de la ventana principal, copiado del mapa funcional de GeminisWin
// (págs. 1-3). Las opciones con `to` o `action` funcionan; el resto sale en gris.

import type { LucideIcon } from 'lucide-react'
import { Banknote, BookOpenText, FileDown, Landmark, NotebookText, ShieldCheck, ShoppingBasket, Wrench } from 'lucide-react'
import { COLOR_SECCION } from './secciones'
import { ponerIconos } from './iconosMenu'

export type MenuAction = 'signout' | 'close-window' | 'hide-window' | 'show-all' | 'cycle-window' | 'new-window' | 'about' | 'undo' | 'redo' | 'cut' | 'copy' | 'delete' | 'selectAll' | 'generar-peticion' | 'paste' | 'find' | 'replace' | 'cambiar-grupo' | 'cambiar-area' | AccionUtilidad

/** Diálogos de Utilidades (y Seleccionar Periodo) que abre UtilidadesHost con el evento «gw:utilidad». */
export const ACCIONES_UTILIDAD = ['cambio-tienda', 'cambio-fecha', 'cambio-fecha-hora', 'seleccionar-periodo', 'hacer-copia', 'testear-copia', 'eliminar-temporales', 'preparar-pagina', 'presentacion-preliminar', 'elegir-impresora', 'configurar-utilidades', 'ejecutar-informe'] as const
export type AccionUtilidad = (typeof ACCIONES_UTILIDAD)[number]
export const esAccionUtilidad = (a: MenuAction | undefined): a is AccionUtilidad => (ACCIONES_UTILIDAD as readonly string[]).includes(a ?? '')

export interface MenuItem {
  label: string
  to?: string
  action?: MenuAction
  shortcut?: string
  /** Texto de la barra de estado al pasar el ratón (p. ej. «Ficha de Vendedores»). */
  description?: string
  children?: MenuEntry[]
  checked?: boolean
  /** Letra subrayada (Alt+letra / letra con el menú abierto) cuando se conoce la de GeminisWin o
   *  Windows; si no, la elige `mnemonicos.ts` (primera letra libre de cada palabra). */
  letra?: string
  /** Solo para super administradores (para el resto sale apagada), p. ej. Archivo → Auditoría. */
  soloSuperAdmin?: boolean
  /** Icono a la izquierda en el menú desplegable, como GeminisWin en las opciones importantes. */
  icono?: LucideIcon
  colorIcono?: string
}

export type MenuEntry = MenuItem | 'sep'

export interface TopMenu {
  label: string
  items: MenuEntry[]
}

const item = (label: string, extra: Omit<MenuItem, 'label'> = {}): MenuItem => ({ label, ...extra })
const off = (labels: string[]): MenuItem[] => labels.map((l) => item(l))

export const MENUS: TopMenu[] = [
  {
    label: 'Archivo',
    // Calcado de GeminisWin (captura 05-00 y capturas ZIP 7: 36 con empleado normal y 82 con clave de
    // administrador, 04/11/2026). Orden, nombres y separadores de GeminisWin; además, opciones propias del
    // ERP (Auditoría… Diccionario, Cambiar de Área, Cambiar Contraseña, Fichaje y Grupos de Acceso). Lo que
    // en GeminisWin sale en gris al empleado normal lo apagan aquí los grupos de acceso.
    items: [
      // SIN CAPTURA (Seleccionar Periodo y Periodos o Ejercicios): tabla `ejercicio`, ver pages/utilidades.
      item('Seleccionar Periodo', { action: 'seleccionar-periodo', description: 'Crea, modifica, elimina, establece el período de trabajo actual' }),
      item('Periodos o Ejercicios', { to: '/utilidades/ejercicios', description: 'Periodos: el periodo en curso y los cerrados (solo super administradores)' }),
      item('Datos de Empresa', { to: '/empresa', description: 'Datos de la empresa' }),
      item('Tiendas', { to: '/tiendas', description: 'Ficha de Tiendas' }),
      // SIN CAPTURA (Parámetros, Zonas de servicio, Carga Cotización, Importar e impresión): pages/archivo y pages/utilidades/ImpresionDialogs.
      item('Parámetros', { to: '/archivo/parametros', description: 'Parámetros generales del programa (sin captura)' }),
      // Propio del ERP: registro de todos los cambios (solo super administradores).
      item('Auditoría', { to: '/archivo/auditoria', soloSuperAdmin: true, description: 'Quién cambió qué y cuándo (solo super administradores)' }),
      item('Acuerdos de Dirección', {
        to: '/archivo/acuerdos',
        soloSuperAdmin: true,
        description: 'Reglas de control de la empresa: solo cambian con un acuerdo firmado (de momento, solo la gerencia)',
      }),
      item('Uso por Operario', {
        to: '/archivo/uso',
        soloSuperAdmin: true,
        description: 'Entradas, minutos de uso, pantallas, descargas, teletrabajo y redes de las tiendas (solo super administradores)',
      }),
      // Propio del ERP (Rober, 17/11/2026): control de la copia continua desde GeminisWin y áreas de solo consulta.
      item('Espejo de GeminisWin', {
        to: '/archivo/espejo',
        soloSuperAdmin: true,
        description: 'Qué ha llegado de GeminisWin, qué falta y qué áreas son de solo consulta (solo super administradores)',
      }),
      item('Textos legales', {
        to: '/archivo/textos-legales',
        soloSuperAdmin: true,
        description: 'Aviso legal a empleados: autorizados y denegados, y documentos (solo super administradores)',
      }),
      // Fallos de programación, mejoras y dudas (Luis, 01/11/2026): todos los grupos.
      item('Registro de incidencias', { to: '/archivo/incidencias', description: 'Fallos, mejoras y dudas: apuntarlos y ver cómo van' }),
      item('Diccionario de textos', { to: '/archivo/diccionario', description: 'Cómo se escribe cada palabra al pasar las descripciones de MAYÚSCULAS a minúsculas (ERP y web)' }),
      'sep',
      item('Cambiar Empleado', { action: 'signout', shortcut: 'CTRL+E' }),
      // Áreas de trabajo (Luis, 01/11/2026): Gestión, Contabilidad, Web o AVATAR (todo).
      item('Cambiar de Área', { action: 'cambiar-area', description: 'Volver a la ventana de entrada: Gestión, Contabilidad, Web o AVATAR' }),
      item('Cambiar Grupo de Acceso', { action: 'cambiar-grupo', shortcut: 'CTRL+O', description: 'Ver el programa como otro grupo de acceso (solo administradores)' }),
      item('Cambiar Contraseña', { to: '/cambiar-clave', description: 'Cambiar la contraseña del empleado conectado' }),
      'sep',
      // SIN CAPTURA (Códigos Postales, Cód. Bancarios y Monedas): hechas con el esquema y el estilo de Formas de Pago.
      item('Códigos Postales', { to: '/codigos-postales', description: 'Ficha de Códigos Postales (sin captura)' }),
      item('Cód. Bancarios', { to: '/bancos', description: 'Bancos y sus sucursales (sin captura)' }),
      item('Formas de Pago', { to: '/formas-pago', description: 'Ficha de Formas de Pago' }),
      item('Monedas', { to: '/monedas', description: 'Ficha de Monedas (sin captura)' }),
      item('Carga Cotización', { to: '/archivo/carga-cotizacion', description: 'Actualizar la cotización de las monedas, a mano o del BCE (sin captura)' }),
      item('Zonas de servicio', { to: '/archivo/zonas-servicio', description: 'Ficha de Zonas de servicio (sin captura)' }),
      item('Empleados', { to: '/empleados', description: 'Ficha de Empleados' }),
      item('Fichaje', { to: '/fichaje-gestion', description: 'Registro horario del personal: quién ha fichado, correcciones, horarios y exportar' }),
      // Propio del ERP (en GeminisWin los grupos se eligen en Empleados → Seguridad): qué opciones puede usar cada grupo.
      item('Grupos de Acceso', { to: '/grupos-acceso', description: 'Grupos de acceso: opciones de menú permitidas a cada grupo' }),
      'sep',
      // Traspaso Información → Enviar / Recibir (captura 86): no aplica, una sola base de datos para todas las tiendas.
      item('Traspaso Información', {
        description: 'No aplica en el ERP web: todas las tiendas trabajan sobre la misma base de datos, no hay que traspasar información entre ellas',
        children: ['Enviar', 'Recibir'].map((l) =>
          item(l, { description: 'No aplica en el ERP web: todas las tiendas trabajan sobre la misma base de datos, no hay que enviar ni recibir información entre ellas' }),
        ),
      }),
      // Captura 87-89: solo la ventana; los asientos los lleva el plan de contabilidad (Luis).
      item('Traspaso a Contabilidad', { to: '/archivo/traspaso-contabilidad', description: 'Traspaso a contabilidad externa (solo la ventana: lo prepara el plan de contabilidad)' }),
      'sep',
      item('Preparar página...', { action: 'preparar-pagina', description: 'Tamaño, orientación y márgenes del papel en este puesto' }),
      item('Presentación preliminar', { action: 'presentacion-preliminar', description: 'Vista previa del listado o documento de la ventana activa' }),
      item('Elegir Impresora...', { action: 'elegir-impresora', description: 'Impresoras de A4 y de tickets de este puesto' }),
      item('Importar', { to: '/archivo/importar', description: 'Importar artículos, clientes o proveedores desde Excel o CSV (sin captura)' }),
      item('Salir', { action: 'signout' }),
    ],
  },
  {
    label: 'Edición',
    items: [
      item('Deshacer', { action: 'undo', shortcut: 'Ctrl+Z' }),
      item('Rehacer', { action: 'redo', shortcut: 'Ctrl+Y' }),
      'sep',
      item('Cortar', { action: 'cut', shortcut: 'Ctrl+X', letra: 't' }),
      item('Copiar', { action: 'copy', shortcut: 'Ctrl+C' }),
      item('Pegar', { action: 'paste', shortcut: 'Ctrl+V' }),
      item('Borrar', { action: 'delete', shortcut: 'Supr' }),
      item('Seleccionar todo', { action: 'selectAll', shortcut: 'Ctrl+A' }),
      'sep',
      item('Encontrar', { action: 'find', shortcut: 'Ctrl+F', description: 'Busca un texto en la rejilla de la ventana activa' }),
      item('Reemplazar', { action: 'replace', shortcut: 'Ctrl+H', description: 'Reemplaza un texto en los campos de la ficha en modificación' }),
    ],
  },
  {
    label: 'Clientes',
    items: [
      item('Clientes', { to: '/clientes' }),
      item('Tipo Cliente', { to: '/tipos-cliente', description: 'Tipos de Cliente: condiciones por defecto (sin captura)' }),
      item('Recalcular deuda', { to: '/recalcular-deuda', description: 'Recalcular la deuda de los clientes (sin captura)' }),
      item('Pagos de Clientes, Cobros', { to: '/cobros-clientes/ficha', shortcut: 'Alt+F7', description: 'Pagos de Clientes, Cobros' }),
      'sep',
      item('Listados', {
        // SIN CAPTURA: construidos con la pieza GwListado (filtros y columnas a confirmar con Luis).
        children: [
          item('List. de Clientes', { to: '/listados-clientes/clientes', description: 'Listados de Clientes' }),
          item('List. de Ventas y Facturas por Cliente', { to: '/listados-clientes/ventas-facturas', description: 'Ventas y Facturas por Cliente (sin captura)' }),
          item('Por Zonas Terr., Vendedores, Facturas y Artículos Pend.', {
            to: '/listados-clientes/zonas',
            description: 'Clientes por Zonas, Vendedores, Facturas y Artículos Pendientes (sin captura)',
          }),
          item('Cli. que no han pagado', { to: '/listados-clientes/no-pagado', description: 'Clientes que no han pagado (sin captura)' }),
          'sep',
          item('Generador de listados', { to: '/listados?fuente=clientes', description: 'Generador de listados: clientes a medida' }),
        ],
      }),
    ],
  },
  {
    label: 'Ventas',
    items: [
      item('Vendedores', { to: '/vendedores', description: 'Ficha de Vendedores' }),
      item('Repartidores', { to: '/repartidores', description: 'Ficha de Repartidores' }),
      item('Zonas Territoriales', { to: '/zonas-territoriales', description: 'Zonas Territoriales' }),
      item('Rutas de Reparto', { to: '/rutas-reparto', description: 'Rutas de Reparto' }),
      item('Vehículos', { to: '/vehiculos', description: 'Vehículos de reparto: matrícula, ITV, seguro y revisión, con avisos de vencimiento' }),
      // Desde el 19/11/2026 también se generan aquí («Generar repartos», arriba del control): todo en el mismo sitio.
      item('Control de Repartos', { to: '/repartos', description: 'Repartos de hoy en vivo (app de reparto), generar y cerrar los repartos, compararlos con GeminisWin y ficha de cada reparto' }),
      item('Técnicos', { to: '/tecnicos', description: 'Ficha de Técnicos' }),
      item('Nº Serie', { to: '/numeros-serie', description: 'Números de Serie' }),
      'sep',
      // Con icono, como en GeminisWin (Luis, 31/10/2026).
      item('Pedidos', { to: '/pedidos', description: 'Pedidos de Clientes', icono: ShoppingBasket, colorIcono: COLOR_SECCION.pedidos }),
      item('TPV / Ventas', { to: '/tpv', shortcut: 'CTRL+F12', description: 'TPV / Ventas', icono: Banknote, colorIcono: COLOR_SECCION.ventas }),
      item('Ventas / Facturas', { to: '/ventas', description: 'Ventas / Facturas', icono: NotebookText, colorIcono: COLOR_SECCION.facturacion }),
      item('Reparaciones', { to: '/reparaciones', shortcut: 'CTRL+F11', description: 'Reparaciones', icono: Wrench, colorIcono: '#6b4f9e' }),
      item('Presupuestos', { to: '/presupuestos', description: 'Presupuestos' }),
      item('Acuerdos de precios', { to: '/acuerdos-precios', description: 'Acuerdos de precios con clientes (de GeminisWin): vencimientos, subidas de coste, margen y renovación' }),
      item('Catálogos y ofertas', { to: '/ofertas-demanda', description: 'Catálogos por familia o de temporada, y ofertas con precio especial para imprimir o mandar por correo o WhatsApp' }),
      item('Gestor de Pedidos', { to: '/gestor-pedidos', shortcut: 'ALT+F6', description: 'Gestor de Pedidos' }),
      item('Gestor de Presupuestos', { to: '/gestor-presupuestos', description: 'Gestor de Presupuestos' }),
      item('Licitaciones (Titsa)', { to: '/licitaciones', description: 'Histórico de licitaciones de Vortal: qué ofertó cada licitador, quién ganó y a qué precio ofertar' }),
      item('Certificados de buena ejecución', { to: '/licitaciones/certificados', description: 'Certificados de buena ejecución para concursos: se proponen cada enero, se mandan al cliente para firmar y se guardan firmados' }),
      'sep',
      item('Listados', {
        children: [
          item('List. Ventas', {
            children: [
              item('List. de Ventas', { to: '/listados-ventas/ventas', description: 'Listados de Ventas' }),
              item('Ventas por Artículo', { to: '/listados-ventas/articulos', shortcut: 'ALT+F9', description: 'Listado de Ventas por Artículo' }),
            ],
          }),
          // «List Pedidos» (de clientes): ventana «Informes» calcada (capturas ZIP 7, 04/11/2026).
          item('List Pedidos', { to: '/listados-ventas/pedidos', description: 'Informes de Pedidos de Clientes' }),
          item('L. Reparaciones', { to: '/listados-ventas/reparaciones', description: 'Listado de Reparaciones' }),
          item('List. Presupuestos', { to: '/listados-ventas/presupuestos', description: 'Listado de presupuestos' }),
          item('List. Tarjetas', { to: '/listados-ventas/tarjetas', description: 'Listado de Cobros en Tarjetas' }),
          item('List. Divisas', { to: '/listados-ventas/divisas', description: 'Listado de Cobros en Divisas' }),
          item('List. Apert. Cajón', { to: '/listados-ventas/cajon', description: 'Listado de Aperturas de Cajón' }),
          'sep',
          item('Generador de listados', { to: '/listados?fuente=ventas_lineas', description: 'Generador de listados: ventas a medida' }),
        ],
      }),
    ],
  },
  {
    label: 'Caja',
    items: [
      // Como en GeminisWin, Mov. de Caja abre la ventana en alta.
      item('Mov. de Caja', { to: '/caja/movimientos/nuevo', shortcut: 'Alt+F5', description: 'Movimientos de caja: entradas, salidas, ventas, cobros y pagos' }),
      item('Listado de Caja', { to: '/caja/listado', shortcut: 'Ctrl+F5', description: 'Informes de Caja' }),
      item('Generador de listados', { to: '/listados?fuente=caja', description: 'Generador de listados: movimientos de caja a medida' }),
      'sep',
      item('Entrada en caja', { to: '/caja/entrada', description: 'Entrada de dinero en la caja abierta' }),
      item('Salida de caja', { to: '/caja/salida', description: 'Salida de dinero de la caja abierta' }),
      'sep',
      // En GeminisWin Apertura de Caja y Gestor de Pedidos muestran los dos Alt+F6; el atajo real va al Gestor
      // (Layout: con dos opciones con el mismo atajo, gana la primera del árbol de menús).
      item('Apertura de Caja', { to: '/caja/apertura', shortcut: 'Alt+F6', description: 'Abrir la caja de la tienda/terminal con el fondo inicial' }),
      item('Cierre de Caja', { to: '/caja/cierre', shortcut: 'Ctrl+F6', description: 'Cerrar la caja abierta con el arqueo' }),
      item('Aperturas y Cierres', { to: '/caja/aperturas', description: 'Aperturas y Cierres de Caja' }),
    ],
  },
  {
    label: 'Facturación',
    items: [
      // Calcado de GeminisWin (capturas 04-10 y 04-11). Registros VeriFactu está en Contabilidad.
      item('Generar Facturas', { to: '/generar-facturas', description: 'Generar facturación mensual, etc' }),
      item('Facturas', { to: '/facturacion', description: 'Facturas Clientes' }),
      item('Imprimir Facturas y Albaranes', { to: '/facturacion/imprimir', description: 'Imprimir o sacar en PDF facturas y albaranes de GeminisWin, con sus mismos formatos' }),
      item('Facturas electrónicas (FACe)', { to: '/facturacion/electronicas', description: 'Generar de golpe los ficheros de factura electrónica para B2Brouter, iguales a los de GeminisWin' }),
      item('Gestor de Pagos de Clientes', { to: '/gestor-cobros-clientes', description: 'Gestor de Pagos de Clientes (cobros)' }),
      item('Listados', {
        children: [
          item('List. Facturas', { to: '/listado-facturas', description: 'Listado de facturas de clientes con desglose de IGIC' }),
          item('L. Pend. de Cobro', { to: '/listados-facturacion/pendiente-cobro', description: 'Listado de Pendiente de Cobro (sin captura)' }),
          ...off(['List. Remesas']),
          item('Extracto clientes', { to: '/listados-facturacion/extracto', description: 'Extracto de Clientes (sin captura)' }),
          'sep',
          item('Generador de listados', { to: '/listados?fuente=facturas', description: 'Generador de listados: facturas a medida' }),
        ],
      }),
      // SIN CAPTURA: interpretado como liquidación de comisiones (confirmar con Luis).
      item('Liquidación', { to: '/liquidacion', description: 'Liquidación de comisiones de vendedores, técnicos y repartidores (sin captura)' }),
    ],
  },
  {
    label: 'Contabilidad',
    // Menú propio del ERP (Rober, 27/10/2026), ordenado desde el 17/11/2026 como la barra de CONTANET
    // (Archivo · Plan · Diario · Balances · IVA/IGIC · Retenciones · Módulos): Rober quiere UNA sola
    // contabilidad con la forma de CONTANET, no la de CONTANET añadida al lado de la que había.
    // Cada pantalla sale una sola vez. Ver docs/CONTANET_INVENTARIO.md.
    items: [
      // La pantalla principal, como en CONTANET: se entra y ya se está en el diario.
      item('Diario', { to: '/contabilidad/diario/entrada', description: 'El diario: los últimos asientos y la línea para meter los nuevos, como en CONTANET', icono: BookOpenText, colorIcono: '#1d3a8a' }),
      'sep',
      item('Archivo', {
        children: [
          item('Empresas de la Contabilidad', { to: '/contabilidad/empresas', description: 'Empresas del grupo con contabilidad: elegir con cuál se trabaja y dar de alta otras' }),
          item('Exportar a Gestoría', { to: '/contabilidad/exportar', description: 'Diario y libros de IGIC en CSV para la gestoría', icono: FileDown, colorIcono: '#2b5ea8' }),
          item('Configuración Contable', { to: '/contabilidad/configuracion', description: 'Cuentas por defecto de los asientos automáticos' }),
        ],
      }),
      item('Plan', {
        children: [
          item('Plan de Cuentas', { to: '/contabilidad/plan-cuentas', description: 'Plan de cuentas y subcuentas' }),
          item('Extractos Contables', { to: '/contabilidad/mayor', description: 'Extracto (mayor) de una cuenta con saldo acumulado' }),
        ],
      }),
      item('Asientos', {
        children: [
          item('Consultar y Modificar Asientos', { to: '/contabilidad/diario', description: 'Buscar asientos por fechas, modificarlos, anularlos y renumerar' }),
          item('Generar Asientos Automáticos', { to: '/contabilidad/generar', description: 'Genera los asientos de ventas, facturas, cobros, pagos y caja' }),
          item('Asientos Pendientes / con Errores', { to: '/contabilidad/pendientes', description: 'Asientos que no cuadran o sin cuenta contable' }),
          ...off(['Cierre y Apertura de Ejercicio']),
        ],
      }),
      item('Balances', {
        children: [
          item('Balance de Sumas y Saldos', { to: '/contabilidad/sumas-saldos', description: 'Balance de sumas y saldos' }),
          item('Balance de Situación', { to: '/contabilidad/balance-situacion', description: 'Activo, patrimonio neto y pasivo, del año y del anterior' }),
          item('Pérdidas y Ganancias', { to: '/contabilidad/perdidas-ganancias', description: 'Cuenta de pérdidas y ganancias (grupos 6 y 7)' }),
          item('Resultados por Tienda', { to: '/contabilidad/resultados-tiendas', description: 'Ingresos, gastos y resultado de cada tienda' }),
        ],
      }),
      item('IVA/IGIC', {
        children: [
          item('Libros Registro de IGIC', { to: '/contabilidad/libros-igic', description: 'Libros registro de facturas emitidas y recibidas' }),
          item('Modelo 420 (IGIC Trimestral)', { to: '/contabilidad/modelo-420', description: 'Autoliquidación trimestral de IGIC' }),
          item('Modelo 425 (IGIC Anual)', { to: '/contabilidad/modelo-425', description: 'Resumen anual de IGIC' }),
          item('Verifactu (Registro y Envío)', { to: '/registros-verifactu', description: 'Registros de facturación VeriFactu encadenados', icono: ShieldCheck, colorIcono: '#127a12' }),
        ],
      }),
      item('Retenciones', { children: [...off(['Retenciones 111 / 115'])] }),
      item('Módulos', {
        children: [
          item('Conciliación Bancaria', { to: '/contabilidad/conciliacion', description: 'Importar extractos Norma 43 y casarlos con la contabilidad', icono: Landmark, colorIcono: '#b07d0a' }),
          item('Remesas SEPA', { to: '/contabilidad/remesas', description: 'Cobrar recibos domiciliados: fichero SEPA para el banco, abonos y devoluciones' }),
          item('Previsión de Liquidez', { to: '/contabilidad/tesoreria', description: 'Cobros y pagos pendientes por vencimiento' }),
          item('Módulo 347', { to: '/contabilidad/modelo-347', description: 'Operaciones con terceros de más de 3.005,06 €' }),
          item('Control y Firmas', { to: '/contabilidad/control', description: 'Asientos por firmar, cierre de meses y comprobación de que nadie ha tocado los asientos' }),
        ],
      }),
    ],
  },
  {
    label: 'Compras',
    items: [
      item('Pedidos a Proveedores', {
        to: '/pedidos-proveedor',
        description: 'Realiza pedidos a los proveedores, actualiza stock, precios y crea nuevos artículos',
      }),
      // Nuevo (22/11/2026): los pedidos de GeminisWin que trae el espejo, de solo consulta.
      item('Pedidos de GeminisWin (consulta)', { to: '/pedidos-geminiswin', description: 'Pedidos a proveedor hechos en GeminisWin, copiados por el espejo (solo consulta)' }),
      item('Creación Ráp. de Pedidos', { to: '/creacion-rapida-pedidos', description: 'Creación Rápida de Pedidos a Proveedores' }),
      item('Listados de Pedidos', { to: '/listados-compras/pedidos', description: 'Informes de Pedidos a Proveedores' }),
      item('Listados de Proveedores', { to: '/listados-compras/proveedores', description: 'Informes de Proveedores (también con la impresora de la ficha)' }),
      item('Facturas Proveedor', { to: '/facturas-proveedor', description: 'Facturas de Proveedores' }),
      item('Listados de Facturas', { to: '/listados-compras/facturas', description: 'Informes de Facturas de Proveedores' }),
      item('Generador de listados', { to: '/listados?fuente=compras', description: 'Generador de listados: compras a medida' }),
      item('Pagos', { to: '/pagos-proveedor', description: 'Pagos a Proveedores' }),
      item('Gestor de Pagos', { to: '/gestor-pagos-proveedor', description: 'Gestor de Pagos a Proveedores' }),
      'sep',
      item('Proveedores', { to: '/proveedores', description: 'Ficha de Proveedores y Acreedores' }),
      item('Transportistas', { to: '/transportistas', description: 'Ficha de Transportistas' }),
      'sep',
      // Nuevo, no existe en GeminisWin (Rober, 17/11/2026): propuesta semanal por mínimos y máximos.
      item('Gestor de Pedidos 2.0 (semanal)', { to: '/gestor-pedidos-proveedor/semanal', description: 'Pedidos de la semana: lo que el programa propone pedir a cada proveedor' }),
      // SIN CAPTURA de GeminisWin: ficha y alta rápida hechas sobre PETICION/PETIDETA.
      item('Peticiones de Artículos', { to: '/peticiones', description: 'Peticiones de Artículos: encargos internos que se tramitan como pedido a proveedor' }),
      // El atajo CTRL+P lo recoge GenerarPeticionHost (abre el alta rápida encima de la ventana actual).
      item('Generar Petición', { action: 'generar-peticion', shortcut: 'CTRL+P', description: 'Generar una Petición de Artículo' }),
    ],
  },
  {
    label: 'Almacén',
    items: [
      item('Artículos', { to: '/articulos', description: 'Crea, modifica, anula, artículos en los diversos almacenes' }),
      item('Creación Ráp. de Artic.', { to: '/almacen/creacion-rapida', description: 'Creación rápida de artículos' }),
      item('Listados Artículos', { to: '/almacen/listados-articulos', description: 'Listados de Artículos' }),
      item('List. de Movimientos de Artículos', { to: '/almacen/movimientos', description: 'Listados de Movimientos de los Artículos' }),
      item('Etiquetas de Cód. de Barras', { to: '/almacen/etiquetas', description: 'Listados de Etiquetas de Artículos' }),
      item('Generador de listados', { to: '/listados?fuente=articulos', description: 'Generador de listados: artículos y stock a medida' }),
      'sep',
      item('Traspasos', { to: '/traspasos', description: 'Traspasos entre Almacenes' }),
      item('Control de Lotes', { to: '/almacen/lotes', description: 'Control de Lotes' }),
      item('Almacenes', { to: '/almacenes', description: 'Ficha de Almacenes' }),
      item('Regularización de Stock', { to: '/regularizacion-stock', description: 'Regularización de Stock' }),
      // UNA sola entrada para todo (Rober, 12/11/2026). Entra cualquiera que pueda registrar; dentro, cada
      // pestaña se enseña según su permiso (/roturas-destruccion, /gestor-roturas).
      item('Gestor de Devoluciones 2.0', { to: '/roturas-peticion', description: 'Devoluciones y roturas: pedir el abono, reclamar al proveedor, cuadrar y destruir (cada uno ve lo que le toca)' }),
      item('Inventarios', { to: '/inventario', description: 'Inventarios' }),
      item('Inventariar Almacén', { to: '/almacen/inventariar', description: 'Inventariar Almacén' }),
      item('Familias', { to: '/familias', description: 'Ficha de Familias' }),
      item('Marcas', { to: '/marcas', description: 'Ficha de Marcas' }),
      item('Plantillas Tarifas', { to: '/plantillas-tarifas', description: 'Plantillas de Tarifas' }),
      'sep',
      item('Tarifas de Oferta', { to: '/tarifas-oferta', description: 'Tarifas de Oferta' }),
      item('Modificación de Precios', { to: '/modificacion-precios', description: 'Modificación de Precios' }),
      item('Modif. de Artículos en bloque', { to: '/almacen/modificacion-bloque', description: 'Modificación datos de Artículos' }),
      // Calcadas de GeminisWin (capturas 8 y 9, 12/11/2026). Recalcular Stock y Eliminación de Artículos
      // son solo para administradores (en GeminisWin piden clave): lo exige también la base de datos.
      item('Puntos de Restauración Stock', { to: '/almacen/puntos-restauracion', description: 'Puntos de Restauración de Stock: copia del stock por almacén' }),
      item('Recalcular Stock', {
        children: [
          item('Recalcular Stock', { to: '/almacen/recalcular-stock?proceso=stock', description: 'Rehace el stock desde los movimientos (solo administradores)' }),
          item('Recalcular Stock de Lotes', { to: '/almacen/recalcular-stock?proceso=lotes', description: 'Rehace el stock de cada lote desde sus movimientos (solo administradores)' }),
          item('Recalcular Stock Reservado', { to: '/almacen/recalcular-stock?proceso=reservado', description: 'Rehace las unidades reservadas desde los pedidos de clientes (solo administradores)' }),
          item('Recalcular Stock Pedido', { to: '/almacen/recalcular-stock?proceso=pedido', description: 'Rehace las unidades pedidas desde los pedidos a proveedores (solo administradores)' }),
        ],
      }),
      item('Eliminación de Artículos', { to: '/almacen/eliminacion-articulos', description: 'Dar de baja artículos por filtros y restricciones (solo administradores)' }),
      'sep',
      item("Plu's", { to: '/almacen/plus', description: "Asignación de Plu's" }),
    ],
  },
  {
    label: 'Web',
    // Menú nuevo, no existe en GeminisWin (petición de Rober, 27/10/2026): conexión con WooCommerce.
    // SOLO LECTURA de la web (la gestiona una empresa externa): lo que escribiría en ella es vista
    // previa con el botón desactivado, «Pendiente de autorización de Rober». En gris lo aún no hecho.
    items: [
      // Web NUEVA (en pruebas, 3/12/2026): la web que lee del ERP. Sitio aparte (web-nueva/), no WooCommerce.
      item('Web Nueva: Contenidos', { to: '/web/contenidos', description: 'Portada (hero, banners, preguntas, opiniones), páginas y ajustes de la web nueva (en pruebas)' }),
      item('Web Nueva: Catálogo Web', { to: '/web/catalogo-web', description: 'Fotos, nombre y textos de los artículos en la web nueva (en pruebas)' }),
      item('Web Nueva: Vista Previa', { to: '/web/vista-previa', description: 'La web nueva de pruebas dentro del ERP (ordenador, tableta, móvil)' }),
      'sep',
      item('Publicar Artículos en la Web', { to: '/web/publicar', description: 'Vista previa de los artículos a publicar en la web (pendiente de autorización)' }),
      item('Sincronizar Catálogo', { to: '/web/catalogo', description: 'Comparación del catálogo de la web con los artículos del ERP' }),
      item('Artículos con Errores Web', { to: '/web/errores', description: 'Artículos sin imagen, descripción, stock o precio, o con SKU duplicado' }),
      item('Precios Web', { to: '/web/precios', description: 'Comparación de precios y ofertas con fecha de la web y del ERP' }),
      item('Categorías Web', { to: '/web/categorias', description: 'Familias del ERP frente a las categorías de la web' }),
      item('Imágenes y Textos Web', { to: '/web/imagenes-textos', description: 'Imágenes, descripciones y SEO de la web frente al ERP (consulta)' }),
      item('Variaciones', { to: '/web/variaciones', description: 'Productos variables de la web y sus variaciones (consulta)' }),
      item('Productos Relacionados', { to: '/web/relacionados', description: 'Ventas dirigidas y cruzadas de cada producto de la web (consulta)' }),
      'sep',
      item('Importar Pedidos Web', { to: '/web/importar-pedidos', description: 'Importa los pedidos de la tienda online como pedidos de cliente' }),
      item('Pedidos Web Pendientes de Servir', { to: '/web/pendientes', description: 'Pedidos web importados aún sin entregar' }),
      item('Estado de Pedidos Web', { to: '/web/estado-pedidos', description: 'Estado de los pedidos en la web y en el ERP' }),
      item('Facturas de Pedidos Web', { to: '/web/facturas-pedidos', description: 'Pedidos web completados y su factura del ERP' }),
      item('Envíos y Seguimiento', { to: '/web/envios', description: 'Método de envío, seguimiento y notas de los pedidos web (consulta)' }),
      item('Devoluciones y Reembolsos Web', { to: '/web/devoluciones', description: 'Reembolsos de la tienda online (consulta)' }),
      'sep',
      item('Clientes Web', { to: '/web/clientes', description: 'Clientes de la tienda online y su cliente del ERP' }),
      item('Clientes de Empresa', { to: '/web/clientes-empresa', description: 'Clientes web enlazados y su tarifa según la ficha del cliente' }),
      item('Solicitudes de Presupuesto Web', { to: '/web/presupuestos', description: 'Pedidos web en estado de presupuesto (consulta)' }),
      item('Ofertas y Cupones Web', { to: '/web/cupones', description: 'Cupones de la tienda online (consulta)' }),
      item('Reseñas de Productos', { to: '/web/resenas', description: 'Reseñas de los productos de la web (consulta)' }),
      item('Carritos Abandonados', { to: '/web/carritos-abandonados', description: 'Carritos abandonados (requiere un plugin en la web)' }),
      'sep',
      item('Pedidos y Consultas por WhatsApp', { to: '/web/whatsapp', description: 'Enlace de consulta con el bot de WhatsApp' }),
      'sep',
      item('Stock Reservado por Pedidos Web', { to: '/web/stock-reservado', description: 'Unidades comprometidas por pedidos web sin servir' }),
      item('Registro de Sincronización', { to: '/web/registro', description: 'Lecturas de la web e importaciones en el ERP' }),
      item('Estadísticas Web', { to: '/web/estadisticas', description: 'Ventas web por día o mes y productos más vendidos' }),
      item('Configuración de la Conexión', { to: '/web/configuracion', description: 'Conexión con WooCommerce (solo lectura) y ajustes de importación' }),
    ],
  },
  {
    label: 'Utilidades',
    // Calcado de GeminisWin (capturas 05-20, 05-21 y ZIP 7: 26-29, 04/11/2026). Ventanas calcadas (ZIP 7):
    // Examinar («Usar»), Cambio de Fecha (y Hora), Configurar Utilidades y Informes → Ejecutar. Sin captura:
    // Cambio de Tienda, Copia de Seguridad y Eliminar Ficheros Temporales (pages/utilidades). Además,
    // «Generador de listados» (propio del ERP).
    items: [
      item('Generador de listados', { to: '/listados', description: 'Cualquier listado del ERP: columnas, filtros, agrupar y sumar; imprimir, PDF y Excel; guardar y compartir' }),
      item('Examinar', { to: '/utilidades/examinar', shortcut: 'F11', description: 'Examina las tablas de la base de datos (solo lectura, administradores)' }),
      item('Copia de Seguridad', {
        children: [
          item('Hacer Copia', { action: 'hacer-copia', shortcut: 'Alt+F8', description: 'Descarga un ZIP con los datos de las tablas del ERP' }),
          item('Testear Copia', { action: 'testear-copia', description: 'Comprueba que un ZIP de copia se puede leer entero' }),
          item('Restaurar Copia', { description: 'Las copias diarias las hace Supabase (7 días); restaurarlas lo hace el administrador desde Supabase' }),
        ],
      }),
      item('Cambio de Fecha', { action: 'cambio-fecha', description: 'Fecha de trabajo de la sesión para los documentos nuevos' }),
      item('Cambio de Fecha y Hora', { action: 'cambio-fecha-hora', description: 'Fecha y hora de trabajo de la sesión para los documentos nuevos' }),
      item('Cambio de Tienda', { action: 'cambio-tienda', description: 'Tienda / terminal de trabajo de este puesto' }),
      'sep',
      item('Reparar Base de Datos', { shortcut: 'ALT+F12', description: 'No aplica en el ERP web: la base de datos es única, central y la mantiene Supabase' }),
      item('Reconstruir Ficheros', { shortcut: 'ALT+F11', description: 'No aplica en el ERP web: la base de datos es única, central y la mantiene Supabase' }),
      'sep',
      ...['Act. Tablas del Terminal', 'Act.Tablas y Ejecutable del Terminal', 'Actualizar Tabla...', 'Ejecutar Programa'].map((l) =>
        item(l, { description: 'No aplica en el ERP web: no hay terminales que actualizar, el programa se publica solo en la web' }),
      ),
      // Captura 28. Los informes del ERP son los listados guardados del Generador de listados.
      item('Informes', {
        children: [
          item('Crear', { to: '/listados', description: 'Crear un informe: Generador de listados' }),
          item('Modificar', { to: '/listados', description: 'Modificar un informe: Generador de listados (elige el listado guardado)' }),
          ...['Crear Etiqueta', 'Mod. Etiqueta'].map((l) =>
            item(l, { description: 'Pendiente: el diseñador de etiquetas de GeminisWin no existe en el ERP; las etiquetas se imprimen en Almacén → Etiquetas de Cód. de Barras' }),
          ),
          item('Ejecutar', { action: 'ejecutar-informe', description: 'Ejecutar un informe (listado guardado)' }),
        ],
      }),
      item('Control de Módulos', { description: 'No aplica en el ERP web: los módulos se controlan con los grupos de acceso' }),
      item('Opciones de tablas', { description: 'No aplica en el ERP web: la base de datos es única, central y la mantiene Supabase' }),
      'sep',
      // Captura 29: submenú de tres opciones, ninguna aplica.
      item('Enviar Información a IdsSoft, S.L.', {
        description: 'No aplica: el ERP propio no depende de IdsSoft',
        children: ['Enviar Sólo base de datos', 'Enviar Sólo Ficheros del programa', 'Enviar Todo'].map((l) => item(l, { description: 'No aplica: el ERP propio no depende de IdsSoft' })),
      }),
      item('Eliminar Ficheros Temporales', { action: 'eliminar-temporales', description: 'Limpia los datos temporales del ERP en este navegador' }),
      'sep',
      // Captura 30-35: lista de las utilidades de abajo (en el ERP son pantallas, no programas de Windows).
      item('Configurar Utilidades', { action: 'configurar-utilidades', description: 'Utilidades del final de este menú y la pantalla que abre cada una' }),
      'sep',
      // Etiquetas y Listado De Ventas abren las pantallas que ya existen (Almacén y Ventas).
      item('Etiquetas', { to: '/almacen/etiquetas', description: 'Listados de Etiquetas de Artículos' }),
      item('Listado De Ventas', { to: '/listados-ventas/ventas', description: 'Listados de Ventas' }),
      item('Stock A 0 de Familia', { to: '/almacen/stock-cero-familia', description: 'Pone a 0 el stock de una familia en un almacén' }),
      item('Elimina ArtiEnBlanco', { to: '/almacen/articulos-en-blanco', description: 'Da de baja los artículos en blanco' }),
      item('Conectar David', { description: 'No aplica: conexión remota propia de GeminisWin' }),
      'sep',
      item('Conectar con IdsSoft', { description: 'No aplica: el ERP propio no depende de IdsSoft' }),
    ],
  },
  {
    label: 'Ventana',
    items: [
      // Una sola ventana a la vez (ver Layout): Ocultar la deja en la lista, Borrar la cierra,
      // Mostrar todo vuelve a enseñar la ocultada y Recorrer pasa a la siguiente de la lista.
      item('Ocultar', { action: 'hide-window', description: 'Oculta la ventana activa' }),
      item('Ocultar todo', { action: 'hide-window', description: 'Oculta la ventana activa' }),
      item('Mostrar todo', { action: 'show-all', description: 'Vuelve a mostrar la ventana ocultada' }),
      item('Borrar', { action: 'close-window', description: 'Cierra la ventana activa' }),
      item('Recorrer', { action: 'cycle-window', shortcut: 'Ctrl+F1', description: 'Pasa a la siguiente ventana abierta' }),
      'sep',
      item('Abrir en otra ventana', { action: 'new-window', description: 'Abre esta pantalla en otra ventana del navegador para tener dos a la vez (también Ctrl+clic en cualquier opción del menú)' }),
    ],
  },
  {
    label: '?',
    items: [item('Panel de Control', { to: '/resumen' }), 'sep', item('Acerca de Ofipapel ERP', { action: 'about', description: 'Versión del programa' })],
  },
]

// Iconos de todas las opciones (iconosMenu.ts), como GeminisWin.
ponerIconos(MENUS)

/** Descripción de cada ventana para la barra de título de la ventana hija y la barra de estado. */
export const WINDOW_TITLES: { prefix: string; title: string }[] = [
  { prefix: '/listados-ventas/ventas', title: 'Listados de Ventas' },
  { prefix: '/listados-ventas/articulos', title: 'Listado de Ventas por Artículo' },
  { prefix: '/listados-ventas/reparaciones', title: 'Informes' },
  { prefix: '/listados-ventas/presupuestos', title: 'Listado de presupuestos' },
  { prefix: '/listados-ventas/tarjetas', title: 'Listado de Cobros en Tarjetas' },
  { prefix: '/listados-ventas/divisas', title: 'Listado de Cobros en Divisas' },
  { prefix: '/listados-ventas/cajon', title: 'Listado de Aperturas de Cajón' },
  { prefix: '/listados-compras/pedidos', title: 'Informes de Pedidos' },
  { prefix: '/listados-compras/proveedores', title: 'Informes de Proveedores' },
  { prefix: '/listados-ventas/pedidos', title: 'Informes' },
  { prefix: '/listados-clientes/clientes', title: 'Listados de Clientes' },
  { prefix: '/listados-clientes/ventas-facturas', title: 'Ventas y Facturas por Cliente' },
  { prefix: '/listados-clientes/zonas', title: 'Clientes por Zonas, Vendedores, Facturas y Artículos Pendientes' },
  { prefix: '/listados-clientes/no-pagado', title: 'Clientes que no han pagado' },
  { prefix: '/listados-facturacion/pendiente-cobro', title: 'Listado de Pendiente de Cobro' },
  { prefix: '/listados-facturacion/extracto', title: 'Extracto de Clientes' },
  { prefix: '/recalcular-deuda', title: 'Recalcular Deuda de Clientes' },
  { prefix: '/listados-compras/facturas', title: 'Informes de Facturas de Proveedores' },
  { prefix: '/articulos', title: 'Artículos' },
  { prefix: '/familias', title: 'Familias' },
  { prefix: '/marcas', title: 'Marcas' },
  { prefix: '/plantillas-tarifas', title: 'Plantillas de Tarifas' },
  { prefix: '/clientes', title: 'Clientes' },
  { prefix: '/proveedores', title: 'Proveedores' },
  { prefix: '/almacenes', title: 'Almacenes' },
  { prefix: '/tiendas', title: 'Tiendas' },
  { prefix: '/empleados', title: 'Empleados' },
  { prefix: '/fichaje-gestion', title: 'Fichaje' },
  { prefix: '/grupos-acceso', title: 'Grupos de Acceso' },
  { prefix: '/empresa', title: 'Empresa' },
  { prefix: '/formas-pago', title: 'Formas de pago' },
  { prefix: '/codigos-postales', title: 'Códigos Postales' },
  { prefix: '/bancos', title: 'Códigos Bancarios' },
  { prefix: '/monedas', title: 'Monedas' },
  { prefix: '/archivo/parametros', title: 'Parámetros' },
  { prefix: '/archivo/auditoria', title: 'Auditoría' },
  { prefix: '/archivo/textos-legales', title: 'Textos legales' },
  { prefix: '/archivo/zonas-servicio', title: 'Zonas de servicio' },
  { prefix: '/archivo/carga-cotizacion', title: 'Carga Cotización' },
  { prefix: '/archivo/importar', title: 'Importar' },
  { prefix: '/archivo/traspaso-contabilidad', title: 'Traspaso a Contabilidad' },
  { prefix: '/liquidacion', title: 'Liquidación de Comisiones' },
  { prefix: '/tipos-cliente', title: 'Tipos de Cliente' },
  { prefix: '/stock', title: 'Listados de Artículos' },
  { prefix: '/almacen/listados-articulos', title: 'Listados de Artículos' },
  { prefix: '/almacen/movimientos', title: 'Listados de Movimientos de los Artículos' },
  { prefix: '/almacen/etiquetas', title: 'Listados de Etiquetas de Artículos' },
  { prefix: '/almacen/creacion-rapida', title: 'Artículos' },
  { prefix: '/almacen/modificacion-bloque', title: 'Modificación datos de Artículos' },
  { prefix: '/almacen/plus', title: "Asignación de Plu's" },
  { prefix: '/almacen/inventariar', title: 'Inventariar Almacén' },
  { prefix: '/almacen/puntos-restauracion', title: 'Puntos de Restauración de Stock' },
  { prefix: '/almacen/recalcular-stock', title: 'Recalcular Stock' },
  { prefix: '/almacen/eliminacion-articulos', title: 'Eliminación de Artículos' },
  { prefix: '/almacen/lotes', title: 'Control de Lotes' },
  { prefix: '/almacen/stock-cero-familia', title: 'Stock A 0 de Familia' },
  { prefix: '/almacen/articulos-en-blanco', title: 'Elimina Artículos en Blanco' },
  { prefix: '/traspasos', title: 'Traspasos de artículos entre almacenes' },
  { prefix: '/inventario', title: 'Inventarios' },
  { prefix: '/compras', title: 'Pedidos a Proveedores' },
  { prefix: '/pedidos-proveedor', title: 'Pedidos a Proveedores' },
  { prefix: '/pedidos-geminiswin', title: 'Pedidos de GeminisWin (consulta)' },
  { prefix: '/creacion-rapida-pedidos', title: 'Creación Rápida de Pedidos' },
  { prefix: '/pagos-proveedor', title: 'Pagos de Gastos, pagos a proveedores, pagos a transportistas, etc' },
  { prefix: '/gestor-pagos-proveedor', title: 'Gestor de Pagos' },
  { prefix: '/facturas-proveedor', title: 'Facturas de Proveedores' },
  { prefix: '/gestor-pedidos-proveedor/semanal', title: 'Gestor de Pedidos 2.0' },
  { prefix: '/gestor-pedidos-proveedor', title: 'Gestor de Pedidos 2.0' },
  { prefix: '/transportistas', title: 'Transportistas' },
  { prefix: '/peticiones', title: 'Peticiones de Artículos' },
  { prefix: '/regularizacion-stock', title: 'Regularización de Stock' },
  { prefix: '/gestor-roturas', title: 'Gestor de Devoluciones 2.0' },
  { prefix: '/roturas-peticion', title: 'Gestor de Devoluciones 2.0' },
  { prefix: '/roturas-destruccion', title: 'Gestor de Devoluciones 2.0' },
  { prefix: '/tarifas-oferta', title: 'Tarifas de Oferta' },
  { prefix: '/modificacion-precios', title: 'Modificación de Precios' },
  { prefix: '/pedidos', title: 'Pedidos de Clientes' },
  { prefix: '/repartos', title: 'Control de Repartos' },
  { prefix: '/tpv', title: 'Ventas' },
  { prefix: '/ventas', title: 'Ventas' },
  { prefix: '/caja/movimientos', title: 'Caja' },
  { prefix: '/caja/listado', title: 'Informes de Caja' },
  { prefix: '/caja/entrada', title: 'Entrada en caja' },
  { prefix: '/caja/salida', title: 'Salida de caja' },
  { prefix: '/caja/aperturas', title: 'Aperturas y Cierres de Caja' },
  { prefix: '/caja', title: 'Aperturas y Cierres de Caja' },
  { prefix: '/presupuestos', title: 'Presupuestos' },
  { prefix: '/ofertas-demanda', title: 'Catálogos y ofertas' },
  { prefix: '/gestor-pedidos', title: 'Control y Gestion de Pedidos de Clientes' },
  { prefix: '/gestor-presupuestos', title: 'Control y Gestion de Presupuestos de Clientes y/o Pactos de Tarifas' },
  { prefix: '/numeros-serie', title: 'Números de Serie' },
  { prefix: '/reparaciones', title: 'Reparaciones' },
  { prefix: '/vendedores', title: 'Vendedores' },
  { prefix: '/tecnicos', title: 'Técnicos' },
  { prefix: '/repartidores', title: 'Repartidores' },
  { prefix: '/zonas-territoriales', title: 'Zonas Territoriales' },
  { prefix: '/rutas-reparto', title: 'Rutas de Reparto' },
  { prefix: '/vehiculos', title: 'Vehículos' },
  { prefix: '/acuerdos-precios', title: 'Acuerdos de precios' },
  { prefix: '/licitaciones/certificados', title: 'Certificados de buena ejecución' },
  { prefix: '/licitaciones', title: 'Licitaciones' },
  { prefix: '/cobros-clientes', title: 'Pagos de Clientes, Cobros' },
  { prefix: '/gestor-cobros-clientes', title: 'Gestor de Pagos de Clientes' },
  { prefix: '/pagos', title: 'Pagos' },
  { prefix: '/facturacion/imprimir', title: 'Imprimir Facturas y Albaranes' },
  { prefix: '/facturacion/electronicas', title: 'Facturas electrónicas (FACe)' },
  { prefix: '/facturacion', title: 'Facturas Clientes' },
  { prefix: '/generar-facturas', title: 'Generar Facturas' },
  { prefix: '/listado-facturas', title: 'Listado de Facturas' },
  { prefix: '/listados', title: 'Generador de listados' },
  { prefix: '/registros-verifactu', title: 'Registros de Facturación VeriFactu' },
  { prefix: '/contabilidad/generar', title: 'Generar Asientos Automáticos' },
  { prefix: '/contabilidad/pendientes', title: 'Asientos Pendientes / con Errores' },
  { prefix: '/contabilidad/diario', title: 'Diario de Asientos' },
  { prefix: '/contabilidad/empresas', title: 'Empresas de la Contabilidad' },
  { prefix: '/contabilidad/plan-cuentas', title: 'Plan de Cuentas' },
  { prefix: '/contabilidad/mayor', title: 'Mayor / Extracto de Cuenta' },
  { prefix: '/contabilidad/sumas-saldos', title: 'Sumas y Saldos' },
  { prefix: '/contabilidad/perdidas-ganancias', title: 'Pérdidas y Ganancias' },
  { prefix: '/contabilidad/balance-situacion', title: 'Balance de Situación' },
  { prefix: '/contabilidad/libros-igic', title: 'Libros Registro de IGIC' },
  { prefix: '/contabilidad/modelo-420', title: 'Modelo 420 - IGIC Trimestral' },
  { prefix: '/contabilidad/modelo-425', title: 'Modelo 425 - IGIC Resumen Anual' },
  { prefix: '/contabilidad/modelo-347', title: 'Modelo 347 - Operaciones con Terceros' },
  { prefix: '/contabilidad/conciliacion', title: 'Conciliación Bancaria' },
  { prefix: '/contabilidad/tesoreria', title: 'Previsión de Tesorería' },
  { prefix: '/contabilidad/exportar', title: 'Exportar a Gestoría' },
  { prefix: '/contabilidad/configuracion', title: 'Configuración Contable' },
  { prefix: '/contabilidad/remesas', title: 'Remesas SEPA' },
  { prefix: '/contabilidad/resultados-tiendas', title: 'Resultados por Tienda' },
  { prefix: '/archivo/incidencias', title: 'Registro de incidencias' },
  { prefix: '/archivo/uso', title: 'Uso por Operario' },
  { prefix: '/archivo/espejo', title: 'Espejo de GeminisWin' },
  { prefix: '/archivo/acuerdos', title: 'Acuerdos de Dirección' },
  { prefix: '/archivo/diccionario', title: 'Diccionario de textos' },
  { prefix: '/contabilidad/control', title: 'Control y Firmas' },
  { prefix: '/contabilidad', title: 'Contabilidad' },
  { prefix: '/cambiar-clave', title: 'Cambiar Contraseña' },
  { prefix: '/utilidades/examinar', title: 'Examinar' },
  { prefix: '/utilidades/ejercicios', title: 'Periodos' },
  { prefix: '/resumen', title: 'Panel de Control' },
  { prefix: '/web/contenidos', title: 'Web Nueva: Contenidos (en pruebas)' },
  { prefix: '/web/catalogo-web', title: 'Web Nueva: Catálogo Web (en pruebas)' },
  { prefix: '/web/vista-previa', title: 'Web Nueva: Vista Previa (en pruebas)' },
  { prefix: '/web/publicar', title: 'Publicar Artículos en la Web (vista previa)' },
  { prefix: '/web/catalogo', title: 'Sincronizar Catálogo (comparación web ↔ ERP)' },
  { prefix: '/web/errores', title: 'Artículos con Errores Web' },
  { prefix: '/web/precios', title: 'Precios Web (comparación)' },
  { prefix: '/web/categorias', title: 'Categorías Web (familias ↔ categorías)' },
  { prefix: '/web/importar-pedidos', title: 'Importar Pedidos Web' },
  { prefix: '/web/pendientes', title: 'Pedidos Web Pendientes de Servir' },
  { prefix: '/web/estado-pedidos', title: 'Estado de Pedidos Web' },
  { prefix: '/web/devoluciones', title: 'Devoluciones y Reembolsos Web' },
  { prefix: '/web/clientes', title: 'Clientes Web' },
  { prefix: '/web/clientes-empresa', title: 'Clientes de Empresa (web)' },
  { prefix: '/web/cupones', title: 'Ofertas y Cupones Web' },
  { prefix: '/web/whatsapp', title: 'Pedidos y Consultas por WhatsApp' },
  { prefix: '/web/stock-reservado', title: 'Stock Reservado por Pedidos Web' },
  { prefix: '/web/registro', title: 'Registro de Sincronización Web' },
  { prefix: '/web/estadisticas', title: 'Estadísticas Web' },
  { prefix: '/web/configuracion', title: 'Configuración de la Conexión con la Web' },
  { prefix: '/web/imagenes-textos', title: 'Imágenes y Textos Web' },
  { prefix: '/web/variaciones', title: 'Variaciones (web)' },
  { prefix: '/web/relacionados', title: 'Productos Relacionados (web)' },
  { prefix: '/web/facturas-pedidos', title: 'Facturas de Pedidos Web' },
  { prefix: '/web/envios', title: 'Envíos y Seguimiento (web)' },
  { prefix: '/web/presupuestos', title: 'Solicitudes de Presupuesto Web' },
  { prefix: '/web/resenas', title: 'Reseñas de Productos (web)' },
  { prefix: '/web/carritos-abandonados', title: 'Carritos Abandonados (web)' },
]

export function windowTitle(pathname: string) {
  return WINDOW_TITLES.find((w) => pathname === w.prefix || pathname.startsWith(w.prefix + '/'))?.title ?? ''
}

export function isEnabled(i: MenuItem) {
  return Boolean(i.to || i.action || (i.children && i.children.length > 0))
}
