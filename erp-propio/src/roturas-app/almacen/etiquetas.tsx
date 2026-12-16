import Link from "../nav";

import { listarExpedientesRecientes, useCarga } from "../datos";
import { Cargando } from "../cargando";
import { RUTAS, useSearchParams } from "../nav";
import type { Expediente } from "../dominio/tipos";
import { BotonImprimirListado } from "./boton-imprimir-listado";
import { EtiquetasSelector } from "./etiquetas-selector";

export default function EtiquetasPendientesPage() {
  const parametros = useSearchParams();
  const carga = useCarga(listarExpedientesRecientes);
  // `transporte` = id de una rotura de transporte recién registrada: sus
  // artículos van directos a reclamación (nunca pasan por PENDIENTE_COMPRAS),
  // así que se piden por ese id en vez de por estado.
  const desde = parametros.get("desde") || undefined;
  const hasta = parametros.get("hasta") || undefined;
  const transporte = parametros.get("transporte") || undefined;
  const desdeFecha = desde ? new Date(desde + "T00:00:00") : null;
  const hastaFecha = hasta ? new Date(hasta + "T23:59:59.999") : null;

  if (!carga.datos) return <Cargando error={carga.error} />;
  const expedientes = carga.datos;
  const pendientes = expedientes
    .filter((e) => (transporte ? e.roturaTransporteId === transporte : e.estadoActual === "PENDIENTE_COMPRAS"))
    .filter((e) => {
      const fecha = new Date(e.fechaCreacion);
      if (desdeFecha && fecha < desdeFecha) return false;
      if (hastaFecha && fecha > hastaFecha) return false;
      return true;
    });

  const porProveedor = new Map<string, Expediente[]>();
  for (const e of pendientes) {
    const lista = porProveedor.get(e.proveedorNombre) ?? [];
    lista.push(e);
    porProveedor.set(e.proveedorNombre, lista);
  }
  const grupos = [...porProveedor.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));

  const hayFiltro = Boolean(desde || hasta);
  const hoy = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD en hora local

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {transporte ? "Etiquetas de la rotura de transporte" : "Etiquetas pendientes de imprimir"}
          </h1>
          <p className="text-muted-foreground text-sm">
            {transporte
              ? `${pendientes.length} artículo(s) dañados de esta entrega, ya en reclamación al proveedor.`
              : `${grupos.length} proveedor(es), ${pendientes.length} artículo(s) dados de alta y aún a la espera de decisión de Compras. Elige qué proveedores imprimir.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={RUTAS.almacen} className="text-primary text-sm hover:underline">
            Volver a Petición de Abono
          </Link>
          <BotonImprimirListado />
        </div>
      </div>

      <form className="flex items-end gap-2 text-sm print:hidden" action={RUTAS.etiquetas}>
        <div className="flex flex-col gap-1">
          <label htmlFor="desde" className="text-muted-foreground text-xs">
            Dadas de alta desde
          </label>
          <input
            id="desde"
            name="desde"
            type="date"
            defaultValue={desde ?? ""}
            className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="hasta" className="text-muted-foreground text-xs">
            hasta
          </label>
          <input
            id="hasta"
            name="hasta"
            type="date"
            defaultValue={hasta ?? ""}
            className="border-input h-9 rounded-md border bg-transparent px-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className="border-input h-9 rounded-md border px-3 text-sm hover:bg-accent"
        >
          Filtrar
        </button>
        <Link
          href={`${RUTAS.etiquetas}?desde=${hoy}&hasta=${hoy}`}
          className="text-primary h-9 px-2 text-sm leading-9 hover:underline"
        >
          Solo hoy
        </Link>
        {hayFiltro && (
          <Link href={RUTAS.etiquetas} className="text-primary h-9 px-2 text-sm leading-9 hover:underline">
            Quitar filtro
          </Link>
        )}
      </form>

      {grupos.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          {hayFiltro
            ? "No hay peticiones pendientes de imprimir en ese rango de fechas."
            : "No hay peticiones pendientes de imprimir ahora mismo."}
        </p>
      ) : (
        <EtiquetasSelector grupos={grupos} />
      )}
    </div>
  );
}
