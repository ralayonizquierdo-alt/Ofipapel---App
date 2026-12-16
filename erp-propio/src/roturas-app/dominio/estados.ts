import type { EstadoExpediente } from "./tipos";

/**
 * Colores y etiquetas fijas por estado, consistentes en toda la app
 * (tablas, badges, dashboard). Las variables --estado-* están definidas en
 * src/app/globals.css. Ver docs/01-ANALISIS-Y-ARQUITECTURA.md §4.
 */
export const ESTADO_INFO: Record<
  EstadoExpediente,
  { label: string; colorVar: string; terminal: boolean }
> = {
  PENDIENTE_COMPRAS: {
    label: "Pendiente de Compras",
    colorVar: "--estado-pendiente-compras",
    terminal: false,
  },
  OBSOLETO_DESTRUIR: {
    label: "Obsoleto · Destruir",
    colorVar: "--estado-obsoleto-destruir",
    terminal: false,
  },
  ABONADO_DESTRUIR: {
    label: "Abonado · Destruir",
    colorVar: "--estado-abonado-destruir",
    terminal: false,
  },
  COMPENSADO_DESTRUIR: {
    label: "Compensado con género · Destruir",
    colorVar: "--estado-compensado-destruir",
    terminal: false,
  },
  DESTRUIDO: {
    label: "Destruido",
    colorVar: "--estado-destruido",
    terminal: true,
  },
  ABONO_PROVEEDOR: {
    label: "Abono Proveedor",
    colorVar: "--estado-abono-proveedor",
    terminal: false,
  },
  SEPARADO_PROVEEDOR: {
    label: "Separado · Visita proveedor",
    colorVar: "--estado-separado-proveedor",
    terminal: false,
  },
  PENDIENTE: {
    label: "Pendiente",
    colorVar: "--estado-pendiente-pedidos",
    terminal: false,
  },
  RECHAZADO: {
    label: "Rechazado",
    colorVar: "--estado-rechazado",
    terminal: false,
  },
  /** Abono cuadrado para un artículo que el proveedor ya retiró (SEPARADO_PROVEEDOR): no hay nada que destruir en Almacén. */
  ABONADO: {
    label: "Abonado",
    colorVar: "--estado-abonado",
    terminal: true,
  },
};

export const ORIGEN_ROTURA_LABEL = {
  REPARTO: "Reparto",
  PROVEEDOR: "Proveedor",
  TIENDA: "Tienda",
  ALMACEN: "Almacén",
  TRANSPORTE: "Transporte (recepción de pedido)",
  FALTA: "Falta de artículos (no ha llegado)",
} as const;
