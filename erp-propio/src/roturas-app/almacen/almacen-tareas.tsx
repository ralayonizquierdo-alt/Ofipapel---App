
import * as React from "react";
import Link, { RUTAS } from "../nav";
import { useRouter } from "../nav";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Check,
  Flame,
  Handshake,
  Info,
  Loader2,
  PackageCheck,
  Printer,
  Tag,
} from "lucide-react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { ProveedorPicker } from "../proveedor-picker";
import { ESTADO_INFO } from "../dominio/estados";
import { cn } from "../lib/utils";
import type { Expediente, Proveedor, RolUsuario } from "../dominio/tipos";
import { actualizarProveedorExpediente, cambiarEstadoExpediente } from "../datos";

const formatoFecha = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

interface Props {
  expedientes: Expediente[];
  proveedores: Proveedor[];
  rol: RolUsuario;
}

export function AlmacenTareas({ expedientes, proveedores, rol }: Props) {
  // Tiene que coincidir con TRANSICIONES_VALIDAS (tipos.ts): mostrar el
  // botón a quien no puede pulsarlo de verdad solo da un error críptico.
  const puedeConfirmarDestruccion = rol === "almacen" || rol === "direccion" || rol === "admin";
  const aDestruir = expedientes.filter(
    (e) =>
      e.estadoActual === "OBSOLETO_DESTRUIR" ||
      e.estadoActual === "ABONADO_DESTRUIR" ||
      e.estadoActual === "COMPENSADO_DESTRUIR" ||
      e.estadoActual === "RECHAZADO"
  );
  const separadoProveedor = expedientes.filter((e) => e.estadoActual === "SEPARADO_PROVEEDOR");
  const enEspera = expedientes.filter((e) => e.estadoActual === "PENDIENTE");

  if (expedientes.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <InstruccionesTareas puedeConfirmarDestruccion={puedeConfirmarDestruccion} />
        <Card>
          <CardContent className="text-muted-foreground py-8 text-center text-sm">
            No hay mercancía pendiente de gestionar ahora mismo.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <InstruccionesTareas puedeConfirmarDestruccion={puedeConfirmarDestruccion} />
      <SeccionTareas
        titulo="A destruir"
        icono={Flame}
        descripcion={
          puedeConfirmarDestruccion
            ? "Compras no los reclamó, ya ha recibido el abono o género de compensación, o el proveedor ha rechazado la reclamación: hay que destruirlos y confirmarlo aquí."
            : "Compras no los reclamó, ya ha recibido el abono o género de compensación, o el proveedor ha rechazado la reclamación: Almacén debe destruirlos y confirmarlo."
        }
        expedientes={aDestruir}
        proveedores={proveedores}
        accionable={puedeConfirmarDestruccion}
        mostrarMotivo
        accionesExtra={
          aDestruir.length > 0 && (
            <Button variant="outline" size="sm" asChild>
              <Link href={RUTAS.destruir} target="_blank" rel="noopener">
                <Printer /> Imprimir listado
              </Link>
            </Button>
          )
        }
      />
      <SeccionTareas
        titulo="Separado para proveedor"
        icono={Handshake}
        descripcion="Compras ha decidido esperar a la visita del proveedor: separa estos artículos en una caja aparte."
        expedientes={separadoProveedor}
        proveedores={proveedores}
        accionesExtra={
          separadoProveedor.length > 0 && (
            <Button variant="outline" size="sm" asChild>
              <Link href={RUTAS.separados} target="_blank" rel="noopener">
                <Tag /> Imprimir etiquetas
              </Link>
            </Button>
          )
        }
      />
      <SeccionTareas
        titulo="En espera de revisión"
        icono={PackageCheck}
        descripcion="El proveedor está revisando la reclamación: sigue guardando estos artículos."
        expedientes={enEspera}
        proveedores={proveedores}
      />
    </div>
  );
}

function InstruccionesTareas({ puedeConfirmarDestruccion }: { puedeConfirmarDestruccion: boolean }) {
  return (
    <div className="border-primary/20 bg-primary/5 flex gap-2 rounded-lg border p-3 text-sm">
      <Info className="text-primary mt-0.5 size-4 shrink-0" />
      <p className="text-muted-foreground">
        {puedeConfirmarDestruccion ? (
          <>
            Aquí tienes la mercancía que debes gestionar físicamente, agrupada por lo que toca hacer con
            cada petición. Solo la sección <span className="text-foreground font-medium">A destruir</span>{" "}
            tiene acción: pulsa <span className="text-foreground font-medium">Confirmar destrucción</span>{" "}
            cuando el artículo ya esté destruido. El resto de secciones son de seguimiento: guarda esos
            artículos hasta que Compras avise de que el proveedor ha respondido.
          </>
        ) : (
          <>
            Aquí ves la mercancía física agrupada por lo que toca hacer con cada petición, a modo de
            seguimiento. La sección <span className="text-foreground font-medium">A destruir</span> solo la
            puede confirmar Almacén, que es quien destruye la mercancía físicamente.
          </>
        )}
      </p>
    </div>
  );
}

function SeccionTareas({
  titulo,
  icono: Icono,
  descripcion,
  expedientes,
  proveedores,
  accionable = false,
  mostrarMotivo = false,
  accionesExtra,
}: {
  titulo: string;
  icono: React.ElementType;
  descripcion: string;
  expedientes: Expediente[];
  proveedores: Proveedor[];
  accionable?: boolean;
  mostrarMotivo?: boolean;
  accionesExtra?: React.ReactNode;
}) {
  const [orden, setOrden] = React.useState<"asc" | "desc" | null>(null);

  if (expedientes.length === 0) return null;

  const filas =
    orden == null
      ? expedientes
      : [...expedientes].sort((a, b) => {
          const cmp = a.proveedorNombre.localeCompare(b.proveedorNombre, "es");
          return orden === "asc" ? cmp : -cmp;
        });

  function alternarOrden() {
    setOrden((actual) => (actual === "asc" ? "desc" : actual === "desc" ? null : "asc"));
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Icono className="size-4" />
            {titulo}
            <Badge variant="secondary">{expedientes.length}</Badge>
          </CardTitle>
          {accionesExtra}
        </div>
        <p className="text-muted-foreground text-sm">{descripcion}</p>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Fecha</TableHead>
              <TableHead>Artículo</TableHead>
              <TableHead>Cant.</TableHead>
              <TableHead>
                <button
                  type="button"
                  onClick={alternarOrden}
                  className="hover:text-foreground flex items-center gap-1"
                >
                  Proveedor
                  <ArrowUpDown className={cn("size-3.5", orden != null && "text-foreground")} />
                </button>
              </TableHead>
              {mostrarMotivo && <TableHead>Motivo</TableHead>}
              {accionable && <TableHead className="text-right">Acción</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((e) => (
              <FilaTarea
                key={e.id}
                expediente={e}
                proveedores={proveedores}
                accionable={accionable}
                mostrarMotivo={mostrarMotivo}
              />
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function FilaTarea({
  expediente,
  proveedores,
  accionable,
  mostrarMotivo,
}: {
  expediente: Expediente;
  proveedores: Proveedor[];
  accionable: boolean;
  mostrarMotivo: boolean;
}) {
  const router = useRouter();
  const [enviando, setEnviando] = React.useState(false);
  const [cambiandoProveedor, setCambiandoProveedor] = React.useState(false);

  async function confirmarDestruccion() {
    setEnviando(true);
    try {
      await cambiarEstadoExpediente({ expedienteId: expediente.id, estadoNuevo: "DESTRUIDO" });
      toast.success(`Petición ${expediente.numero} marcada como destruida`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo confirmar la destrucción.");
    } finally {
      setEnviando(false);
    }
  }

  async function cambiarProveedor(proveedorId: string) {
    setCambiandoProveedor(true);
    try {
      await actualizarProveedorExpediente({ expedienteId: expediente.id, proveedorId });
      toast.success(`Proveedor actualizado en la petición ${expediente.numero}`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo cambiar el proveedor.");
    } finally {
      setCambiandoProveedor(false);
    }
  }

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">
        <Link href={RUTAS.expediente(expediente.id)} className="hover:underline">
          {expediente.numero}
        </Link>
      </TableCell>
      <TableCell>{formatoFecha.format(new Date(expediente.fechaCreacion))}</TableCell>
      <TableCell>
        <div className="flex flex-col">
          <span className="font-medium">{expediente.articuloDescripcion}</span>
          <span className="text-muted-foreground font-mono text-xs">
            {expediente.articuloCodigoInterno || "—"} · {expediente.articuloReferencia}
          </span>
        </div>
      </TableCell>
      <TableCell>{expediente.cantidad}</TableCell>
      <TableCell>
        <ProveedorPicker
          proveedores={proveedores}
          proveedorIdSeleccionado={expediente.proveedorId}
          onSeleccionar={(id) => cambiarProveedor(id)}
          className={cn("h-8 min-w-40 text-sm", cambiandoProveedor && "pointer-events-none opacity-60")}
        />
      </TableCell>
      {mostrarMotivo && (
        <TableCell>
          <Badge
            variant="outline"
            style={{
              borderColor: `var(${ESTADO_INFO[expediente.estadoActual].colorVar})`,
              color: `var(${ESTADO_INFO[expediente.estadoActual].colorVar})`,
            }}
          >
            {ESTADO_INFO[expediente.estadoActual].label}
          </Badge>
        </TableCell>
      )}
      {accionable && (
        <TableCell className="text-right">
          <Button size="sm" disabled={enviando} onClick={confirmarDestruccion}>
            {enviando ? <Loader2 className="animate-spin" /> : <Check />}
            Confirmar destrucción
          </Button>
        </TableCell>
      )}
    </TableRow>
  );
}
