
import * as React from "react";

import { Checkbox } from "../ui/checkbox";
import { cn } from "../lib/utils";
import type { Expediente } from "../dominio/tipos";

const formatoFecha = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

export function EtiquetasSelector({ grupos }: { grupos: [string, Expediente[]][] }) {
  const [seleccionados, setSeleccionados] = React.useState<Set<string>>(
    () => new Set(grupos.map(([proveedorNombre]) => proveedorNombre))
  );

  function alternar(proveedorNombre: string) {
    setSeleccionados((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(proveedorNombre)) siguiente.delete(proveedorNombre);
      else siguiente.add(proveedorNombre);
      return siguiente;
    });
  }

  const todosSeleccionados = seleccionados.size === grupos.length;

  return (
    <div className="flex flex-col gap-4">
      <div className="print:hidden">
        <button
          type="button"
          className="text-primary text-sm hover:underline"
          onClick={() =>
            setSeleccionados(
              todosSeleccionados ? new Set() : new Set(grupos.map(([proveedorNombre]) => proveedorNombre))
            )
          }
        >
          {todosSeleccionados ? "Deseleccionar todos" : "Seleccionar todos"}
        </button>
        <div className="mt-2 flex flex-col gap-1.5 rounded-md border p-3">
          {grupos.map(([proveedorNombre, items]) => (
            <label key={proveedorNombre} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={seleccionados.has(proveedorNombre)}
                onCheckedChange={() => alternar(proveedorNombre)}
              />
              {proveedorNombre}
              <span className="text-muted-foreground">({items.length})</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-8 print:gap-0">
        {grupos.map(([proveedorNombre, items], i) => (
          <EtiquetaCaja
            key={proveedorNombre}
            proveedorNombre={proveedorNombre}
            items={items}
            ultima={i === grupos.length - 1}
            seleccionado={seleccionados.has(proveedorNombre)}
          />
        ))}
      </div>
    </div>
  );
}

function EtiquetaCaja({
  proveedorNombre,
  items,
  ultima,
  seleccionado,
}: {
  proveedorNombre: string;
  items: Expediente[];
  ultima: boolean;
  seleccionado: boolean;
}) {
  const totalUnidades = items.reduce((acc, e) => acc + e.cantidad, 0);

  return (
    <div
      className={cn(
        "border-foreground mx-auto w-full max-w-[14cm] rounded-md border-2 p-5 print:mx-0 print:max-w-none print:rounded-none",
        !ultima && "print:break-after-page",
        !seleccionado && "print:hidden"
      )}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-sm font-bold">OFIPAPEL</span>
        <span className="text-muted-foreground text-xs">Devoluciones y Roturas</span>
      </div>

      <div className="border-foreground mb-3 rounded-md border-2 border-dashed p-4 text-center">
        <p className="text-3xl leading-tight font-extrabold break-words">{proveedorNombre}</p>
      </div>

      <div className="mb-3 flex justify-between text-sm">
        <span className="text-muted-foreground">Pendiente de decisión de Compras</span>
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
