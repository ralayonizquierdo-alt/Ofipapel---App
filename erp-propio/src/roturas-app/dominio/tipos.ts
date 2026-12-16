/**
 * Tipos de dominio compartidos por todo el código de Next.js (cliente y
 * Server Actions).
 */

export type RolUsuario = "almacen" | "compras" | "direccion" | "admin";

export type Departamento = "ALMACEN" | "COMPRAS" | "DIRECCION" | "ADMIN";

export function departamentoDeRol(rol: RolUsuario): Departamento {
  switch (rol) {
    case "almacen":
      return "ALMACEN";
    case "compras":
      return "COMPRAS";
    case "direccion":
      return "DIRECCION";
    case "admin":
      return "ADMIN";
  }
}

/**
 * TRANSPORTE = rotura detectada al recepcionar un pedido de proveedor (la
 * agencia de transporte lo entregó dañado). No se elige en la Petición de
 * Abono normal: solo lo pone el formulario "Rotura de transporte".
 * FALTA = artículo facturado por el proveedor que no ha llegado. No hay género
 * que guardar ni destruir: se reclama y, al cuadrar, queda cerrado.
 */
export type OrigenRotura = "REPARTO" | "PROVEEDOR" | "TIENDA" | "ALMACEN" | "TRANSPORTE" | "FALTA";

/**
 * Simplificado de 16 a 10 estados (ver historial de git para el detalle):
 * EN_ESTUDIO se fundió con PENDIENTE (mismo significado real, "esperando al
 * proveedor"), y RETIRADO_POR_PROVEEDOR/A_ESPERA_DE_ABONO/
 * PROVEEDOR_ENVIA_RECAMBIO/A_ESPERA_DE_RECAMBIO/CERRADO se eliminaron por
 * completo: en 323 expedientes reales (901 cambios de estado) nunca se
 * usaron ni una sola vez, y su función la cubre ya el cuadre de abono/
 * compensación con género (confirmarDocumentoProveedor). ABONADO se
 * conserva pero cambia de significado: ya no es el final de aquella cadena
 * muerta, sino el destino de un abono cuadrado para un artículo que ya
 * retiró físicamente el proveedor (SEPARADO_PROVEEDOR) -- no hay nada que
 * destruir en Almacén, a diferencia de ABONADO_DESTRUIR.
 */
export type EstadoExpediente =
  | "PENDIENTE_COMPRAS"
  | "OBSOLETO_DESTRUIR"
  | "ABONADO_DESTRUIR"
  | "COMPENSADO_DESTRUIR"
  | "DESTRUIDO"
  | "ABONO_PROVEEDOR"
  | "SEPARADO_PROVEEDOR"
  | "PENDIENTE"
  | "RECHAZADO"
  | "ABONADO";

export type DocumentoTipo =
  | "FOTO"
  | "PDF"
  | "EMAIL"
  | "FACTURA"
  | "ALBARAN"
  | "EXCEL"
  | "ABONO"
  | "OTRO";

export interface Ubicacion {
  id: string;
  nombre: string;
  tipo: "ALMACEN" | "TIENDA";
  direccion?: string | null;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Empleado que puede entregar mercancía rota en Almacén (campo "Empleado
 * que entrega" del asistente de Petición de Abono). No tiene por qué tener
 * cuenta de acceso a la app (eso es Perfil) - es solo una lista de consulta
 * para no depender de texto libre.
 */
export interface Empleado {
  id: string;
  numeroEmpleado: string;
  nombre: string;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Perfil {
  id: string;
  email: string;
  nombre: string;
  numeroEmpleado?: string | null;
  rol: RolUsuario;
  ubicacionId?: string | null;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Proveedor {
  id: string;
  nombre: string;
  cif?: string | null;
  contacto?: string | null;
  email?: string | null;
  telefono?: string | null;
  condiciones?: string | null;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Articulo {
  id: string;
  codigoInterno: string;
  referencia: string;
  descripcion: string;
  marca?: string | null;
  proveedorId: string;
  proveedorNombre: string;
  costeUltimo?: number | null;
  categoria?: string | null;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HistorialCompra {
  id: string;
  articuloId: string;
  proveedorId: string;
  fecha: string;
  cantidad: number;
  coste: number;
  origen: string;
  creadoPor?: string | null;
  createdAt: string;
}

export interface Expediente {
  id: string;
  numero: string;
  articuloId: string;
  articuloCodigoInterno: string;
  articuloReferencia: string;
  articuloDescripcion: string;
  proveedorId: string;
  proveedorNombre: string;
  ubicacionId: string;
  ubicacionNombre: string;
  cantidad: number;
  motivo: string;
  descripcion?: string | null;
  origenRotura: OrigenRotura;
  procedenciaId?: string | null;
  procedenciaNombre?: string | null;
  empleadoSolicitanteId: string;
  empleadoSolicitanteNombre: string;
  numeroEmpleadoEntrega: string;
  nombreEmpleadoEntrega: string;
  /** Número de traspaso del movimiento de almacén asociado a esta devolución. Obligatorio para completar el proceso. */
  numeroTraspaso: string;
  /** Fecha en la que se compró el artículo al proveedor. Opcional. */
  fechaCompra?: string | null;
  /** Número de petición del software de gestión interno. Opcional, lo rellena Administración. */
  numeroPeticion?: string | null;
  fechaCreacion: string;
  estadoActual: EstadoExpediente;
  importeEstimado?: number | null;
  observaciones?: string | null;
  reclamacionEnviadaAt?: string | null;
  reclamacionPdfPath?: string | null;
  /** Documentos (abono o albarán de compensación, puede haber varios) que justificaron pasar a Abonado·Destruir o Compensado·Destruir. */
  abonoProveedorArchivos?: { storagePath: string; nombreArchivo: string }[];
  /** Identifica qué expedientes se cuadraron juntos en la misma confirmación, para agruparlos en "Lotes de abono". */
  loteAbonoId?: string | null;
  /** Qué cuadre dio origen a los documentos de arriba, para no mezclar lotes de abono con los de compensación. */
  tipoCuadre?: "ABONO" | "COMPENSACION_GENERO" | null;
  /** Nº de albarán/referencia y cantidad enviada sin cargo, para Compensado con género. */
  compensacionObservaciones?: string | null;
  /**
   * Nº de traspaso de almacén (6 → 04) hecho en Géminis para un artículo
   * Compensado con género: ese artículo no es una compra negativa como el
   * abono, así que se saca del Excel de la compra negativa y se informa en
   * el correo con este número.
   */
  traspasoAlmacen4Numero?: string | null;
  /**
   * Fecha en la que se envió el aviso del cuadre (abono/compensación) para
   * registrarlo en Géminis. null = pendiente de avisar. El aviso iba antes
   * a Gerencia -- de ahí el nombre del campo, que se conserva para no
   * migrar datos -- y ahora llega al buzón de Compras (ver destinatarios.ts).
   */
  gerenciaAvisadaAt?: string | null;
  /**
   * Rotura de transporte: identifica todos los artículos dañados de una
   * misma entrega (un pedido de proveedor recepcionado con daños). null en
   * las peticiones de abono normales.
   */
  roturaTransporteId?: string | null;
  /** Rotura de transporte: nº del pedido de compra en Géminis. */
  numeroPedidoGeminis?: string | null;
  /** Rotura de transporte: nº de la factura (o albarán) del proveedor de esa entrega. */
  numeroFacturaProveedor?: string | null;
  /** Rotura de transporte: importe total de la factura del proveedor (de toda la entrega, no de este artículo). */
  importeFacturaTotal?: number | null;
  /** Rotura de transporte: fecha en la que se envió a Compras el parte con el PDF y las fotos. null = no enviado. */
  parteTransporteEnviadoAt?: string | null;
  creadoOffline: boolean;
  sincronizadoAt?: string | null;
  anuladoAt?: string | null;
  anuladoMotivo?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HistorialEstadoExpediente {
  id: string;
  estadoAnterior: EstadoExpediente | null;
  estadoNuevo: EstadoExpediente;
  usuarioId: string;
  usuarioNombre: string;
  departamento: Departamento;
  observaciones?: string | null;
  fecha: string;
}

export interface DocumentoAdjunto {
  id: string;
  tipo: DocumentoTipo;
  storagePath: string;
  nombreOriginal?: string | null;
  subidoPor: string;
  fecha: string;
}

export interface Notificacion {
  id: string;
  destinoDepartamento: Departamento;
  tipo: string;
  expedienteId: string;
  leida: boolean;
  leidaPor?: string | null;
  leidaAt?: string | null;
  fecha: string;
}

export interface AuditoriaAccion {
  id: string;
  usuarioId: string | null;
  accion: string;
  entidad: string;
  entidadId?: string | null;
  detalle?: Record<string, unknown> | null;
  fecha: string;
}

export interface PlantillaImpresion {
  id: string;
  tipo: string;
  proveedorId?: string | null;
  contenido: string;
  activo: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Máquina de estados: quién puede ejecutar cada transición.
 * "Pedidos" no es un departamento aparte en Ofipapel: Compras y Dirección
 * comparten el seguimiento de la respuesta del proveedor.
 */
export const TRANSICIONES_VALIDAS: Record<
  EstadoExpediente,
  Partial<Record<EstadoExpediente, RolUsuario[]>>
> = {
  PENDIENTE_COMPRAS: {
    ABONO_PROVEEDOR: ["compras", "direccion"],
    OBSOLETO_DESTRUIR: ["compras", "direccion"],
    SEPARADO_PROVEEDOR: ["compras", "direccion"],
  },
  OBSOLETO_DESTRUIR: {
    DESTRUIDO: ["almacen", "direccion"],
  },
  ABONADO_DESTRUIR: {
    DESTRUIDO: ["almacen", "direccion"],
  },
  COMPENSADO_DESTRUIR: {
    DESTRUIDO: ["almacen", "direccion"],
  },
  // De ABONO_PROVEEDOR/SEPARADO_PROVEEDOR/PENDIENTE a ABONADO_DESTRUIR,
  // COMPENSADO_DESTRUIR o ABONADO no se pasa por aquí: lo hace el cuadre
  // documental (confirmarDocumentoProveedor), que valida contra la factura
  // real del proveedor en vez de un simple cambio de estado.
  // SEPARADO_PROVEEDOR también es alcanzable después de reclamar: el
  // proveedor (o su agencia de transporte, en una rotura de transporte)
  // puede decidir recoger la mercancía una vez vista la reclamación.
  ABONO_PROVEEDOR: {
    PENDIENTE: ["compras", "direccion"],
    SEPARADO_PROVEEDOR: ["compras", "direccion"],
    RECHAZADO: ["compras", "direccion"],
  },
  SEPARADO_PROVEEDOR: {
    PENDIENTE: ["compras", "direccion"],
    RECHAZADO: ["compras", "direccion"],
  },
  PENDIENTE: {
    SEPARADO_PROVEEDOR: ["compras", "direccion"],
    RECHAZADO: ["compras", "direccion"],
  },
  DESTRUIDO: {},
  ABONADO: {},
  RECHAZADO: {
    DESTRUIDO: ["almacen", "direccion"],
  },
};

export function transicionPermitida(
  origen: EstadoExpediente,
  destino: EstadoExpediente,
  rol: RolUsuario
): boolean {
  if (rol === "admin") return true;
  const roles = TRANSICIONES_VALIDAS[origen]?.[destino];
  return Boolean(roles?.includes(rol));
}

/** Estados a los que un rol puede mover un expediente desde el estado actual. */
export function destinosPermitidos(origen: EstadoExpediente, rol: RolUsuario): EstadoExpediente[] {
  const destinos = TRANSICIONES_VALIDAS[origen] ?? {};
  return (Object.keys(destinos) as EstadoExpediente[]).filter((destino) =>
    transicionPermitida(origen, destino, rol)
  );
}
