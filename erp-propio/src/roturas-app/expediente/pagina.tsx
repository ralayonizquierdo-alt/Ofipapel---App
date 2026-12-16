import { useParams } from "react-router-dom";
import Link, { RUTAS } from "../nav";
import { Tag } from "lucide-react";

import { obtenerExpedienteDetalle, useCarga, usePerfil } from "../datos";
import { Cargando } from "../cargando";
import { ESTADO_INFO, ORIGEN_ROTURA_LABEL } from "../dominio/estados";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { BotonEliminar } from "./boton-eliminar";
import { BotonImprimir } from "./boton-imprimir";
import { BotonSalir } from "./boton-salir";
import { CantidadEditor } from "./cantidad-editor";
import { CorregirEstado } from "./corregir-estado";
import { NumeroPeticionEditor } from "./numero-peticion-editor";

const formatoFecha = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const formatoSoloFecha = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const formatoImporte = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

const DEPARTAMENTO_LABEL: Record<string, string> = {
  ALMACEN: "Almacén",
  COMPRAS: "Compras",
  DIRECCION: "Dirección",
  ADMIN: "Administración",
};

function Fila({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  if (valor == null || valor === "") return null;
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-muted-foreground shrink-0">{etiqueta}</span>
      <span className="min-w-0 text-right font-medium break-words">{valor}</span>
    </div>
  );
}

export default function ExpedienteDetallePage() {
  const { id = "" } = useParams();
  const { perfil } = usePerfil();
  const carga = useCarga(() => obtenerExpedienteDetalle(id));
  if (carga.cargando || !perfil) return <Cargando error={carga.error} />;
  const detalle = carga.datos;
  if (!detalle) return <Cargando error="Ese expediente no existe." />;

  const { expediente: e, historial, documentos } = detalle;
  const info = ESTADO_INFO[e.estadoActual];
  const fotos = documentos.filter((d) => d.tipo === "FOTO");
  const otrosDocumentos = documentos.filter((d) => d.tipo !== "FOTO");

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 print:max-w-none">
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-2">
          <BotonSalir />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Expediente {e.numero}</h1>
            <p className="text-muted-foreground text-sm">
              Creado el {formatoFecha.format(new Date(e.fechaCreacion))}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(perfil.rol === "compras" || perfil.rol === "direccion" || perfil.rol === "admin") && (
            <BotonEliminar expedienteId={e.id} numero={e.numero} />
          )}
          <Button variant="outline" asChild>
            <Link href={RUTAS.resguardo(e.id)} target="_blank" rel="noopener">
              <Tag /> Imprimir etiqueta
            </Link>
          </Button>
          <BotonImprimir />
        </div>
      </div>

      <div className="hidden print:mb-2 print:block">
        <h1 className="text-xl font-bold">Devoluciones y Roturas · Ofipapel</h1>
        <p className="text-sm">
          Expediente {e.numero} — Creado el {formatoFecha.format(new Date(e.fechaCreacion))}
        </p>
      </div>

      <Card className="print:border-0 print:shadow-none">
        <CardContent className="flex flex-col gap-1 print:p-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Datos de la petición</h2>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className="print:shrink print:whitespace-normal"
                style={{ borderColor: `var(${info.colorVar})`, color: `var(${info.colorVar})` }}
              >
                {info.label}
              </Badge>
              {(perfil.rol === "compras" || perfil.rol === "direccion" || perfil.rol === "admin") && (
                <span className="print:hidden">
                  <CorregirEstado expedienteId={e.id} numero={e.numero} estadoActual={e.estadoActual} />
                </span>
              )}
            </div>
          </div>
          <Fila etiqueta="Código interno" valor={e.articuloCodigoInterno || "—"} />
          <Fila etiqueta="Referencia de compra" valor={e.articuloReferencia} />
          <Fila etiqueta="Descripción" valor={e.articuloDescripcion} />
          <Fila etiqueta="Proveedor" valor={e.proveedorNombre} />
          <Fila etiqueta="Ubicación" valor={e.ubicacionNombre} />
          {perfil.rol === "almacen" ||
          perfil.rol === "compras" ||
          perfil.rol === "direccion" ||
          perfil.rol === "admin" ? (
            <CantidadEditor expedienteId={e.id} valorInicial={e.cantidad} />
          ) : (
            <Fila etiqueta="Cantidad" valor={String(e.cantidad)} />
          )}
          <Fila etiqueta="Origen de la rotura" valor={ORIGEN_ROTURA_LABEL[e.origenRotura]} />
          {e.procedenciaNombre && <Fila etiqueta="Procedencia" valor={e.procedenciaNombre} />}
          <Fila etiqueta="Motivo" valor={e.motivo} />
          <Fila etiqueta="Detalle del desperfecto" valor={e.descripcion} />
          <Fila etiqueta="Solicitante" valor={e.empleadoSolicitanteNombre} />
          <Fila
            etiqueta="Empleado que entrega"
            valor={`${e.numeroEmpleadoEntrega} · ${e.nombreEmpleadoEntrega}`}
          />
          <Fila etiqueta="Número de traspaso" valor={e.numeroTraspaso} />
          {e.roturaTransporteId && (
            <>
              <Fila etiqueta="Nº de pedido de Géminis" valor={e.numeroPedidoGeminis} />
              <Fila etiqueta="Nº de factura del proveedor" valor={e.numeroFacturaProveedor} />
              <Fila
                etiqueta="Importe total de la factura"
                valor={e.importeFacturaTotal != null ? formatoImporte.format(e.importeFacturaTotal) : null}
              />
            </>
          )}
          <Fila
            etiqueta="Fecha de compra"
            valor={e.fechaCompra ? formatoSoloFecha.format(new Date(e.fechaCompra + "T00:00:00")) : null}
          />
          {perfil.rol === "admin" || perfil.rol === "direccion" ? (
            <NumeroPeticionEditor expedienteId={e.id} valorInicial={e.numeroPeticion ?? ""} />
          ) : (
            <Fila etiqueta="Número de petición" valor={e.numeroPeticion} />
          )}
          <Fila
            etiqueta="Importe estimado"
            valor={e.importeEstimado != null ? formatoImporte.format(e.importeEstimado) : null}
          />
          <Fila etiqueta="Observaciones" valor={e.observaciones} />
          {e.anuladoAt && (
            <Fila
              etiqueta="Anulado"
              valor={`${formatoFecha.format(new Date(e.anuladoAt))}${e.anuladoMotivo ? ` · ${e.anuladoMotivo}` : ""}`}
            />
          )}
        </CardContent>
      </Card>

      <Card className={fotos.length > 0 ? "print:border-0 print:shadow-none" : "print:hidden"}>
        <CardContent className="print:p-0">
          <h2 className="mb-2 font-semibold">Fotografías</h2>
          {fotos.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3">
              {fotos.map((doc) => (
                <img
                  key={doc.id}
                  src={doc.url ?? ""}
                  alt={doc.nombreOriginal ?? "Foto de la mercancía rota"}
                  className="aspect-square w-full rounded-md border object-cover"
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Sin fotografías.</p>
          )}
        </CardContent>
      </Card>

      {otrosDocumentos.length > 0 && (
        <Card className="print:hidden">
          <CardContent>
            <h2 className="mb-2 font-semibold">Documentos</h2>
            <ul className="flex flex-col gap-1.5">
              {otrosDocumentos.map((doc) => (
                <li key={doc.id} className="text-sm">
                  <a
                    href={doc.url ?? "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    {doc.nombreOriginal ?? doc.tipo}
                  </a>{" "}
                  <span className="text-muted-foreground">
                    · {formatoFecha.format(new Date(doc.fecha))}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card className="print:border-0 print:shadow-none">
        <CardContent className="print:p-0">
          <h2 className="mb-2 font-semibold">Historial</h2>
          <div className="flex flex-col gap-3">
            {historial.map((h) => (
              <div key={h.id} className="border-border flex gap-3 border-l-2 pl-3">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">
                    {h.estadoAnterior ? `${ESTADO_INFO[h.estadoAnterior]?.label ?? h.estadoAnterior} → ` : ""}
                    {ESTADO_INFO[h.estadoNuevo]?.label ?? h.estadoNuevo}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {formatoFecha.format(new Date(h.fecha))} · {h.usuarioNombre} ·{" "}
                    {DEPARTAMENTO_LABEL[h.departamento] ?? h.departamento}
                  </span>
                  {h.observaciones && <span className="text-sm break-words">{h.observaciones}</span>}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
