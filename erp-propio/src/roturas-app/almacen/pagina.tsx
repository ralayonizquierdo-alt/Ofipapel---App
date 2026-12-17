import Link, { RUTAS } from "../nav";
import { Tag, WifiOff } from "lucide-react";

import { Button } from "../ui/button";
import {
  listarArticulosActivos,
  listarEmpleadosActivos,
  listarExpedientesRecientes,
  listarProveedores,
  UBICACIONES_ORIGEN,
  UBICACION_ALMACEN,
  useCarga,
  usePerfil,
} from "../datos";
import { Cargando } from "../cargando";
import { PeticionAbonoForm } from "./peticion-abono-form";
import { RoturaTransporteForm } from "./rotura-transporte-form";
import { AlmacenTareas } from "./almacen-tareas";
import { AlmacenTabs } from "./almacen-tabs";
import { SincronizadorFondo } from "./sin-conexion";

const ESTADOS_TAREAS = [
  "OBSOLETO_DESTRUIR",
  "ABONADO_DESTRUIR",
  "COMPENSADO_DESTRUIR",
  "RECHAZADO",
  "SEPARADO_PROVEEDOR",
  "PENDIENTE",
] as const;

export default function AlmacenPage() {
  const { perfil } = usePerfil();
  // Almacén tramita todas las peticiones de forma centralizada en Ofipapel,
  // sea cual sea el origen de la rotura.
  const carga = useCarga(() =>
    Promise.all([listarArticulosActivos(), listarExpedientesRecientes(), listarEmpleadosActivos(), listarProveedores()])
  );
  if (!carga.datos || !perfil) return <Cargando error={carga.error} />;
  const [articulos, expedientes, empleados, proveedores] = carga.datos;
  const ubicacionAlmacen = UBICACION_ALMACEN;
  const ubicacionesOrigen = UBICACIONES_ORIGEN;
  const proveedoresActivos = proveedores.filter((p) => p.activo);

  // Las faltas (artículos que no llegaron) no dan trabajo a Almacén: no hay género que guardar ni destruir.
  const tareas = expedientes.filter(
    (e) => (ESTADOS_TAREAS as readonly string[]).includes(e.estadoActual) && e.origenRotura !== "FALTA"
  );
  const pendientesEtiquetas = expedientes.filter((e) => e.estadoActual === "PENDIENTE_COMPRAS").length;

  return (
    <div className="flex flex-col gap-4">
      <SincronizadorFondo />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Petición de Abono</h1>
        <Button variant="outline" size="sm" asChild>
          <Link href={RUTAS.sinConexion}>
            <WifiOff /> Modo sin conexión
          </Link>
        </Button>
      </div>
      <AlmacenTabs
        tareasCount={tareas.length}
        peticionContent={
          <div className="mx-auto flex max-w-xl flex-col gap-4 pt-2">
            <div className="flex justify-end gap-2">
              {pendientesEtiquetas > 0 && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={RUTAS.etiquetas} target="_blank" rel="noopener">
                    <Tag /> Imprimir etiquetas pendientes ({pendientesEtiquetas})
                  </Link>
                </Button>
              )}
            </div>
            <PeticionAbonoForm
              articulosIniciales={articulos}
              ubicacionId={ubicacionAlmacen.id}
              ubicacionNombre={ubicacionAlmacen.nombre}
              ubicacionesOrigen={ubicacionesOrigen}
              empleados={empleados}
              proveedores={proveedoresActivos}
              nombreSolicitante={perfil.nombre}
            />
          </div>
        }
        transporteContent={
          <RoturaTransporteForm articulosIniciales={articulos} proveedores={proveedoresActivos} />
        }
        faltaContent={
          <RoturaTransporteForm key="falta" falta articulosIniciales={articulos} proveedores={proveedoresActivos} />
        }
        sobraContent={
          <RoturaTransporteForm key="sobra" sobra articulosIniciales={articulos} proveedores={proveedoresActivos} />
        }
        tareasContent={
          <AlmacenTareas expedientes={tareas} proveedores={proveedoresActivos} rol={perfil.rol} />
        }
      />
    </div>
  );
}
