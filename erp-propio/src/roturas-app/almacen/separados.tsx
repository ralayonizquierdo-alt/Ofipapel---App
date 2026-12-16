import Link from "../nav";

import { listarExpedientesRecientes, useCarga } from "../datos";
import { Cargando } from "../cargando";
import { RUTAS } from "../nav";
import type { Expediente } from "../dominio/tipos";
import { BotonImprimirListado } from "./boton-imprimir-listado";

const formatoFecha = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

export default function SeparadosPage() {
  const carga = useCarga(listarExpedientesRecientes);
  if (!carga.datos) return <Cargando error={carga.error} />;
  const expedientes = carga.datos;
  const separados = expedientes.filter((e) => e.estadoActual === "SEPARADO_PROVEEDOR");

  const porProveedor = new Map<string, Expediente[]>();
  for (const e of separados) {
    const lista = porProveedor.get(e.proveedorNombre) ?? [];
    lista.push(e);
    porProveedor.set(e.proveedorNombre, lista);
  }
  const grupos = [...porProveedor.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Etiquetas · Separado para proveedor</h1>
          <p className="text-muted-foreground text-sm">
            {grupos.length} proveedor(es), {separados.length} artículo(s) separados a la espera de su
            visita.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`${RUTAS.almacen}?tab=tareas`} className="text-primary text-sm hover:underline">
            Volver a Mis tareas
          </Link>
          <BotonImprimirListado />
        </div>
      </div>

      {grupos.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          No hay artículos separados a la espera de un proveedor ahora mismo.
        </p>
      ) : (
        <div className="flex flex-col gap-8 print:gap-0">
          {grupos.map(([proveedorNombre, items], i) => (
            <EtiquetaCaja
              key={proveedorNombre}
              proveedorNombre={proveedorNombre}
              items={items}
              ultima={i === grupos.length - 1}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function EtiquetaCaja({
  proveedorNombre,
  items,
  ultima,
}: {
  proveedorNombre: string;
  items: Expediente[];
  ultima: boolean;
}) {
  const totalUnidades = items.reduce((acc, e) => acc + e.cantidad, 0);

  return (
    <div
      className={
        "border-foreground mx-auto w-full max-w-[14cm] rounded-md border-2 p-5 print:mx-0 print:max-w-none print:rounded-none " +
        (ultima ? "" : "print:break-after-page")
      }
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm font-bold">OFIPAPEL</span>
        <span className="text-muted-foreground text-xs">Gestor de Devoluciones 2.0</span>
      </div>

      <div className="border-foreground mb-3 rounded-md border-2 border-dashed bg-teal-50 p-4 text-center dark:bg-teal-950">
        <p className="text-xs font-semibold tracking-wide">SEPARADO · PENDIENTE DE VISITA DEL PROVEEDOR</p>
        <p className="mt-1 text-3xl leading-tight font-extrabold break-words">{proveedorNombre}</p>
      </div>

      <div className="mb-3 flex justify-between text-sm">
        <span className="text-muted-foreground">No abrir hasta la visita del proveedor</span>
        <span className="text-muted-foreground">{formatoFecha.format(new Date())}</span>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-b text-left">
            <th className="py-1 pr-2 font-medium">Nº</th>
            <th className="py-1 pr-2 font-medium">Cód.</th>
            <th className="py-1 pr-2 font-medium">Artículo</th>
            <th className="py-1 pl-2 text-right font-medium">Cant.</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr key={e.id} className="border-b">
              <td className="py-1 pr-2 font-mono">{e.numero}</td>
              <td className="py-1 pr-2 font-mono">{e.articuloCodigoInterno || "—"}</td>
              <td className="py-1 pr-2">{e.articuloDescripcion}</td>
              <td className="py-1 pl-2 text-right">{e.cantidad}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-muted-foreground mt-3 text-right text-xs">
        {items.length} expediente(s) · {totalUnidades} unidad(es) en total
      </p>
    </div>
  );
}
