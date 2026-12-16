import Link from "../nav";

import { listarExpedientesRecientes, useCarga } from "../datos";
import { Cargando } from "../cargando";
import { RUTAS } from "../nav";
import { BotonImprimirListado } from "./boton-imprimir-listado";

const formatoFecha = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

export default function DestruirPage() {
  const carga = useCarga(listarExpedientesRecientes);
  if (!carga.datos) return <Cargando error={carga.error} />;
  const expedientes = carga.datos;
  const aDestruir = expedientes.filter(
    (e) =>
      e.origenRotura !== "FALTA" &&
      (e.estadoActual === "OBSOLETO_DESTRUIR" ||
      e.estadoActual === "ABONADO_DESTRUIR" ||
      e.estadoActual === "COMPENSADO_DESTRUIR" ||
      e.estadoActual === "RECHAZADO")
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Listado para destruir</h1>
          <p className="text-muted-foreground text-sm">
            {aDestruir.length} artículo(s) pendiente(s) de destrucción.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`${RUTAS.almacen}?tab=tareas`} className="text-primary text-sm hover:underline">
            Volver a Mis tareas
          </Link>
          <BotonImprimirListado />
        </div>
      </div>

      <div className="hidden print:mb-2 print:block">
        <h1 className="text-xl font-bold">Gestor de Devoluciones 2.0 · Ofipapel</h1>
        <p className="text-sm">
          Listado para destruir — {aDestruir.length} artículo(s) — Impreso el{" "}
          {formatoFecha.format(new Date())}
        </p>
      </div>

      {aDestruir.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          No hay artículos pendientes de destrucción ahora mismo.
        </p>
      ) : (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 pr-3 font-medium">Nº</th>
              <th className="py-2 pr-3 font-medium">Cód. interno</th>
              <th className="py-2 pr-3 font-medium">Artículo</th>
              <th className="py-2 pr-3 font-medium">Cant.</th>
              <th className="py-2 pr-3 font-medium">Proveedor</th>
              <th className="py-2 pr-3 font-medium">Fecha</th>
              <th className="py-2 pl-3 font-medium print:table-cell">✓ Destruido</th>
            </tr>
          </thead>
          <tbody>
            {aDestruir.map((e) => (
              <tr key={e.id} className="border-b">
                <td className="py-2 pr-3 font-mono text-xs">{e.numero}</td>
                <td className="py-2 pr-3 font-mono text-xs">{e.articuloCodigoInterno || "—"}</td>
                <td className="py-2 pr-3">{e.articuloDescripcion}</td>
                <td className="py-2 pr-3">{e.cantidad}</td>
                <td className="py-2 pr-3">{e.proveedorNombre}</td>
                <td className="py-2 pr-3">{formatoFecha.format(new Date(e.fechaCreacion))}</td>
                <td className="py-2 pl-3 print:table-cell">☐</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
