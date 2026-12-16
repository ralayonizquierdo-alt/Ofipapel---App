import { useParams } from "react-router-dom";

import { obtenerExpedienteDetalle, useCarga } from "../datos";
import { Cargando } from "../cargando";
import { ORIGEN_ROTURA_LABEL } from "../dominio/estados";
import { BotonImprimir } from "./boton-imprimir";

const formatoFecha = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-dashed py-1 text-sm">
      <span className="text-muted-foreground">{etiqueta}</span>
      <span className="text-right font-medium">{valor}</span>
    </div>
  );
}

export default function ResguardoExpedientePage() {
  const { id = "" } = useParams();
  const carga = useCarga(() => obtenerExpedienteDetalle(id));
  if (carga.cargando) return <Cargando error={carga.error} />;
  const detalle = carga.datos;
  if (!detalle) return <Cargando error="Ese expediente no existe." />;

  const { expediente: e } = detalle;

  return (
    <div className="mx-auto flex max-w-sm flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between print:hidden">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Resguardo {e.numero}</h1>
          <p className="text-muted-foreground text-sm">Para pegar en el producto o la caja.</p>
        </div>
        <BotonImprimir />
      </div>

      {/* Etiqueta: tamaño fijo pensado para recortar, no para llenar la página. */}
      <div className="border-foreground mx-auto w-[9cm] rounded-md border-2 border-dashed p-4 print:mx-0">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-bold">OFIPAPEL</span>
          <span className="text-muted-foreground text-xs">Devoluciones y Roturas</span>
        </div>
        <p className="mb-2 text-center font-mono text-2xl font-bold tracking-wide">{e.numero}</p>
        <div className="flex flex-col">
          <Fila etiqueta="Cód. interno" valor={e.articuloCodigoInterno || "—"} />
          <Fila etiqueta="Cantidad" valor={String(e.cantidad)} />
          <Fila etiqueta="Nº traspaso" valor={e.numeroTraspaso} />
          {e.fechaCompra && (
            <Fila
              etiqueta="Fecha compra"
              valor={formatoFecha.format(new Date(e.fechaCompra + "T00:00:00"))}
            />
          )}
          <Fila etiqueta="Origen" valor={ORIGEN_ROTURA_LABEL[e.origenRotura]} />
          <Fila etiqueta="Fecha" valor={formatoFecha.format(new Date(e.fechaCreacion))} />
        </div>
        <p className="mt-2 text-sm leading-snug font-medium">{e.articuloDescripcion}</p>
      </div>
    </div>
  );
}
