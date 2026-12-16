import type { RolUsuario } from "./tipos";
import { RUTAS } from "../nav";
import {
  Boxes,
  ShoppingCart,
  LineChart,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface ModuloNav {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Roles con acceso a este módulo, además de admin (que ve todo). */
  roles: RolUsuario[];
}

export const MODULOS: ModuloNav[] = [
  {
    href: RUTAS.almacen,
    label: "Petición de Abono",
    icon: Boxes,
    roles: ["almacen", "direccion"],
  },
  {
    href: RUTAS.compras,
    label: "Gestión de Roturas",
    icon: ShoppingCart,
    // Compras y Dirección gestionan juntas el seguimiento de proveedor.
    roles: ["compras", "direccion"],
  },
  {
    href: RUTAS.analisis,
    label: "Control y Análisis",
    icon: LineChart,
    roles: ["direccion"],
  },
  {
    href: RUTAS.administracion,
    label: "Administración",
    icon: Settings,
    roles: ["direccion"],
  },
];

/**
 * Nombres reales de los departamentos en Ofipapel. "Almacén" es genérico
 * porque cubre varias ubicaciones (Aliz 1, Aliz 2, Ofipapel Tienda); la
 * ubicación concreta del usuario se muestra aparte (ver Ubicacion.nombre).
 */
export const ROL_LABEL: Record<RolUsuario, string> = {
  almacen: "Almacén",
  compras: "Compras",
  direccion: "Gerencia",
  admin: "Informática",
};

export function tieneAccesoModulo(rol: RolUsuario, modulo: ModuloNav): boolean {
  return rol === "admin" || modulo.roles.includes(rol);
}

export function modulosVisibles(rol: RolUsuario): ModuloNav[] {
  return MODULOS.filter((m) => tieneAccesoModulo(rol, m));
}

/** Página de aterrizaje tras el login, según el rol. */
export function rutaInicioParaRol(rol: RolUsuario): string {
  switch (rol) {
    case "almacen":
      return RUTAS.almacen;
    case "compras":
      return RUTAS.compras;
    case "direccion":
      return RUTAS.analisis;
    case "admin":
      return RUTAS.analisis;
  }
}
