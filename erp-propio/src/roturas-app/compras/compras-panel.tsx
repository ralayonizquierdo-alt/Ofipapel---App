
import * as React from "react";
import Link, { RUTAS } from "../nav";
import { usePathname, useRouter, useSearchParams } from "../nav";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Check,
  ExternalLink,
  FileCheck2,
  Info,
  Loader2,
  Mail,
  Send,
  Truck,
  Upload,
  X,
  Download,
} from "lucide-react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Textarea } from "../ui/textarea";
import { ProveedorPicker } from "../proveedor-picker";
import { ESTADO_INFO } from "../dominio/estados";
import { cn } from "../lib/utils";
import {
  destinosPermitidos,
  type EstadoExpediente,
  type Expediente,
  type Proveedor,
  type RolUsuario,
} from "../dominio/tipos";
import {
  actualizarProveedorExpediente,
  descargarExcelCompraNegativa,
  esFalta,
  marcarLoteRegistrado,
  abrirFichero,
  cambiarEstadoExpediente,
  cambiarEstadoExpedientesEnBloque,
  confirmarDocumentoProveedor,
  enviarParteRoturaTransporte,
  enviarReclamacionProveedor,
  marcarNotificacionesVistas,
} from "../datos";
import {
  construirAsuntoReclamacion,
  construirAsuntoRoturaTransporte,
  construirCuerpoReclamacion,
  construirCuerpoRoturaTransporte,
  type DatosEntregaTransporte,
} from "../dominio/reclamacion-texto";

interface Props {
  pendientes: Expediente[];
  reclamar: Expediente[];
  pendientesAbono: Expediente[];
  lotesAbono: Expediente[];
  seguimiento: Expediente[];
  rol: RolUsuario;
  proveedores: Proveedor[];
}

const formatoImporte = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
const formatoFecha = new Intl.DateTimeFormat("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });

const TABS_VALIDAS = ["bandeja", "reclamar", "cuadrar-abonos", "seguimiento"];

export function ComprasPanel({
  pendientes,
  reclamar,
  pendientesAbono,
  lotesAbono,
  seguimiento,
  rol,
  proveedores,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // La URL es la única fuente de verdad de qué pestaña está activa (así
  // funciona tanto pinchar una alerta de la Topbar como cambiar de pestaña
  // a mano, sin duplicar el estado en un useState aparte).
  const tabParam = searchParams.get("tab");
  const tab = tabParam && TABS_VALIDAS.includes(tabParam) ? tabParam : "bandeja";

  function cambiarTab(nuevoTab: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nuevoTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  // Al ver la pestaña correspondiente se da por vista la alerta, se haya
  // resuelto o no el trabajo pendiente (igual que un email al abrirlo).
  React.useEffect(() => {
    if (tab === "bandeja") marcarNotificacionesVistas("COMPRAS", "NUEVA_PETICION").catch(() => {});
    else if (tab === "reclamar") marcarNotificacionesVistas("COMPRAS", "PENDIENTE_RESPUESTA_PROVEEDOR").catch(() => {});
  }, [tab]);

  return (
    <Tabs value={tab} onValueChange={cambiarTab}>
      <TabsList>
        <TabsTrigger value="bandeja" className="gap-1.5">
          Bandeja de decisión
          {pendientes.length > 0 && <Badge variant="secondary">{pendientes.length}</Badge>}
        </TabsTrigger>
        <TabsTrigger value="reclamar" className="gap-1.5">
          Reclamar a proveedor
          {reclamar.length > 0 && <Badge variant="secondary">{reclamar.length}</Badge>}
        </TabsTrigger>
        <TabsTrigger value="cuadrar-abonos" className="gap-1.5">
          Cuadrar abonos
          {pendientesAbono.length > 0 && <Badge variant="secondary">{pendientesAbono.length}</Badge>}
        </TabsTrigger>
        <TabsTrigger value="seguimiento" className="gap-1.5">
          Seguimiento
          {seguimiento.length > 0 && <Badge variant="secondary">{seguimiento.length}</Badge>}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="bandeja">
        <BandejaDecision expedientes={pendientes} proveedores={proveedores} />
      </TabsContent>
      <TabsContent value="reclamar">
        <ReclamarProveedor expedientes={reclamar} proveedores={proveedores} />
      </TabsContent>
      <TabsContent value="cuadrar-abonos">
        <div className="flex flex-col gap-6">
          <CuadrarAbonos expedientes={pendientesAbono} />
          <LotesAbono expedientes={lotesAbono} />
        </div>
      </TabsContent>
      <TabsContent value="seguimiento">
        <Seguimiento expedientes={seguimiento} rol={rol} />
      </TabsContent>
    </Tabs>
  );
}

type CampoOrden = "proveedor" | "fecha";
type EstadoDecisionBloque = "ABONO_PROVEEDOR" | "SEPARADO_PROVEEDOR" | "OBSOLETO_DESTRUIR";

function BandejaDecision({
  expedientes,
  proveedores,
}: {
  expedientes: Expediente[];
  proveedores: Proveedor[];
}) {
  const router = useRouter();
  const [orden, setOrden] = React.useState<{ campo: CampoOrden; direccion: "asc" | "desc" } | null>(null);
  const [seleccionados, setSeleccionados] = React.useState<Set<string>>(new Set());

  if (expedientes.length === 0) {
    return <EstadoVacio texto="No hay peticiones pendientes de decisión." />;
  }

  const filas =
    orden == null
      ? expedientes
      : [...expedientes].sort((a, b) => {
          const cmp =
            orden.campo === "proveedor"
              ? a.proveedorNombre.localeCompare(b.proveedorNombre, "es")
              : new Date(a.fechaCreacion).getTime() - new Date(b.fechaCreacion).getTime();
          return orden.direccion === "asc" ? cmp : -cmp;
        });

  const idsVisibles = filas.map((e) => e.id);
  const todosSeleccionados = idsVisibles.every((id) => seleccionados.has(id));
  const algunoSeleccionado = seleccionados.size > 0;

  function alternarOrden(campo: CampoOrden) {
    setOrden((actual) => {
      if (actual?.campo !== campo) return { campo, direccion: "asc" };
      if (actual.direccion === "asc") return { campo, direccion: "desc" };
      return null;
    });
  }

  function alternarTodos() {
    setSeleccionados(todosSeleccionados ? new Set() : new Set(idsVisibles));
  }

  function alternarUno(id: string) {
    setSeleccionados((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {algunoSeleccionado && (
        <BarraAccionesBloque
          seleccionados={seleccionados}
          onTerminado={() => {
            setSeleccionados(new Set());
            router.refresh();
          }}
        />
      )}
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={todosSeleccionados}
                    onCheckedChange={alternarTodos}
                    aria-label="Seleccionar todas las peticiones"
                  />
                </TableHead>
                <TableHead>Nº</TableHead>
                <TableHead>
                  <button
                    type="button"
                    onClick={() => alternarOrden("fecha")}
                    className="hover:text-foreground flex items-center gap-1"
                  >
                    Fecha
                    <ArrowUpDown className={cn("size-3.5", orden?.campo === "fecha" && "text-foreground")} />
                  </button>
                </TableHead>
                <TableHead>Artículo</TableHead>
                <TableHead>
                  <button
                    type="button"
                    onClick={() => alternarOrden("proveedor")}
                    className="hover:text-foreground flex items-center gap-1"
                  >
                    Proveedor
                    <ArrowUpDown className={cn("size-3.5", orden?.campo === "proveedor" && "text-foreground")} />
                  </button>
                </TableHead>
                <TableHead>Cant.</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead>F. últ. compra</TableHead>
                <TableHead>Precio unitario</TableHead>
                <TableHead className="text-right">Acción</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((e) => (
                <FilaBandeja
                  key={e.id}
                  expediente={e}
                  proveedores={proveedores}
                  seleccionado={seleccionados.has(e.id)}
                  onAlternarSeleccion={() => alternarUno(e.id)}
                />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function FilaBandeja({
  expediente,
  proveedores,
  seleccionado,
  onAlternarSeleccion,
}: {
  expediente: Expediente;
  proveedores: Proveedor[];
  seleccionado: boolean;
  onAlternarSeleccion: () => void;
}) {
  const router = useRouter();
  const [cambiandoProveedor, setCambiandoProveedor] = React.useState(false);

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
    <TableRow data-state={seleccionado ? "selected" : undefined}>
      <TableCell>
        <Checkbox
          checked={seleccionado}
          onCheckedChange={onAlternarSeleccion}
          aria-label={`Seleccionar petición ${expediente.numero}`}
        />
      </TableCell>
      <TableCell className="font-mono text-xs">
        <Link href={RUTAS.expediente(expediente.id)} className="hover:underline">
          {expediente.numero}
        </Link>
        {expediente.numeroPeticion && (
          <span className="text-muted-foreground block">Petición: {expediente.numeroPeticion}</span>
        )}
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
      <TableCell>
        <ProveedorPicker
          proveedores={proveedores}
          proveedorIdSeleccionado={expediente.proveedorId}
          onSeleccionar={(id) => cambiarProveedor(id)}
          className={cn("h-8 min-w-40 text-sm", cambiandoProveedor && "pointer-events-none opacity-60")}
        />
      </TableCell>
      <TableCell>{expediente.cantidad}</TableCell>
      <TableCell className="max-w-[220px] truncate">{expediente.motivo}</TableCell>
      <TableCell>
        {expediente.fechaCompra ? formatoFecha.format(new Date(expediente.fechaCompra + "T00:00:00")) : "—"}
      </TableCell>
      <TableCell>
        {expediente.importeEstimado != null ? formatoImporte.format(expediente.importeEstimado) : "—"}
      </TableCell>
      <TableCell className="text-right">
        <DecisionDialog expediente={expediente} />
      </TableCell>
    </TableRow>
  );
}

function BarraAccionesBloque({
  seleccionados,
  onTerminado,
}: {
  seleccionados: Set<string>;
  onTerminado: () => void;
}) {
  const [observaciones, setObservaciones] = React.useState("");
  const [enviando, setEnviando] = React.useState<EstadoDecisionBloque | null>(null);

  async function decidirEnBloque(estadoNuevo: EstadoDecisionBloque) {
    setEnviando(estadoNuevo);
    try {
      const res = await cambiarEstadoExpedientesEnBloque({
        expedienteIds: Array.from(seleccionados),
        estadoNuevo,
        observaciones: observaciones || undefined,
      });
      if (res.fallidos.length === 0) {
        toast.success(`${res.ok} petición(es) actualizadas`);
      } else {
        toast.warning(`${res.ok} actualizadas, ${res.fallidos.length} con error`, {
          description: res.fallidos[0]?.error,
        });
      }
      setObservaciones("");
      onTerminado();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo aplicar la decisión en bloque.");
    } finally {
      setEnviando(null);
    }
  }

  return (
    <Card className="border-primary/40 bg-primary/5">
      <CardContent className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-sm">
          <Badge>{seleccionados.size}</Badge>
          <span className="font-medium">petición(es) seleccionada(s)</span>
        </div>
        <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <Textarea
            placeholder="Observaciones (opcional, se aplican a todas)"
            value={observaciones}
            onChange={(e) => setObservaciones(e.target.value)}
            rows={1}
            className="sm:max-w-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={enviando !== null}
              onClick={() => decidirEnBloque("ABONO_PROVEEDOR")}
            >
              {enviando === "ABONO_PROVEEDOR" && <Loader2 className="animate-spin" />}
              Reclamar (abono)
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={enviando !== null}
              onClick={() => decidirEnBloque("SEPARADO_PROVEEDOR")}
            >
              {enviando === "SEPARADO_PROVEEDOR" && <Loader2 className="animate-spin" />}
              Separar para visita
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={enviando !== null}
              onClick={() => decidirEnBloque("OBSOLETO_DESTRUIR")}
            >
              {enviando === "OBSOLETO_DESTRUIR" && <Loader2 className="animate-spin" />}
              Obsoleto · destruir
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function DecisionDialog({ expediente }: { expediente: Expediente }) {
  const router = useRouter();
  const [abierto, setAbierto] = React.useState(false);
  const [observaciones, setObservaciones] = React.useState("");
  const [enviando, setEnviando] = React.useState<
    "ABONO_PROVEEDOR" | "OBSOLETO_DESTRUIR" | "SEPARADO_PROVEEDOR" | null
  >(null);

  async function decidir(estadoNuevo: "ABONO_PROVEEDOR" | "OBSOLETO_DESTRUIR" | "SEPARADO_PROVEEDOR") {
    setEnviando(estadoNuevo);
    try {
      await cambiarEstadoExpediente({
        expedienteId: expediente.id,
        estadoNuevo,
        observaciones: observaciones || undefined,
      });
      toast.success(`Petición ${expediente.numero} actualizada`, {
        description:
          estadoNuevo === "ABONO_PROVEEDOR"
            ? "Pasa a reclamación al proveedor."
            : estadoNuevo === "SEPARADO_PROVEEDOR"
              ? "Pasa a Almacén para separarlo, a la espera de la visita del proveedor."
              : "Pasa a destrucción por Almacén.",
      });
      setAbierto(false);
      setObservaciones("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar la petición.");
    } finally {
      setEnviando(null);
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button size="sm">Decidir</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Petición {expediente.numero}</DialogTitle>
          <DialogDescription>
            {expediente.articuloDescripcion} · {expediente.cantidad} ud. · {expediente.motivo}
          </DialogDescription>
        </DialogHeader>
        <Textarea
          placeholder="Observaciones (opcional)"
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
          rows={3}
        />
        <DialogFooter className="sm:flex-col sm:gap-2">
          <Button className="w-full" disabled={enviando !== null} onClick={() => decidir("ABONO_PROVEEDOR")}>
            {enviando === "ABONO_PROVEEDOR" && <Loader2 className="animate-spin" />}
            Reclamar a proveedor (abono)
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={enviando !== null}
            onClick={() => decidir("SEPARADO_PROVEEDOR")}
          >
            {enviando === "SEPARADO_PROVEEDOR" && <Loader2 className="animate-spin" />}
            Separar para visita proveedor
          </Button>
          <Button
            variant="outline"
            className="w-full"
            disabled={enviando !== null}
            onClick={() => decidir("OBSOLETO_DESTRUIR")}
          >
            {enviando === "OBSOLETO_DESTRUIR" && <Loader2 className="animate-spin" />}
            Obsoleto · destruir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReclamarProveedor({
  expedientes,
  proveedores,
}: {
  expedientes: Expediente[];
  proveedores: Proveedor[];
}) {
  // Una tarjeta por proveedor, y aparte una por cada rotura de transporte
  // (una entrega dañada): esas se reclaman enteras y con sus propios datos
  // de pedido y factura, así que no se mezclan con el resto del proveedor.
  const grupos = React.useMemo(() => {
    const mapa = new Map<string, Expediente[]>();
    for (const e of expedientes) {
      const clave = `${e.proveedorNombre}\u0000${e.roturaTransporteId ?? ""}`;
      const lista = mapa.get(clave) ?? [];
      lista.push(e);
      mapa.set(clave, lista);
    }
    return Array.from(mapa.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [expedientes]);

  if (expedientes.length === 0) {
    return <EstadoVacio texto="No hay artículos pendientes de reclamar a proveedor." />;
  }

  return (
    <div className="flex flex-col gap-4">
      {grupos.map(([clave, items]) => (
        <GrupoProveedor
          key={clave}
          proveedorNombre={items[0].proveedorNombre}
          expedientes={items}
          proveedorEmail={proveedores.find((p) => p.id === items[0].proveedorId)?.email ?? null}
        />
      ))}
    </div>
  );
}

function GrupoProveedor({
  proveedorNombre,
  expedientes,
  proveedorEmail,
}: {
  proveedorNombre: string;
  expedientes: Expediente[];
  proveedorEmail: string | null;
}) {
  const router = useRouter();
  const [seleccionados, setSeleccionados] = React.useState<Set<string>>(new Set());
  const [previsualizarAbierto, setPrevisualizarAbierto] = React.useState(false);
  const [enviando, setEnviando] = React.useState(false);
  const [destinatariosTexto, setDestinatariosTexto] = React.useState(proveedorEmail ?? "");
  const [reenviandoParte, setReenviandoParte] = React.useState(false);

  // Rotura de transporte: todos los artículos de la tarjeta son de la misma
  // entrega (ver el agrupado de ReclamarProveedor).
  const roturaTransporteId = expedientes[0].roturaTransporteId ?? null;
  const entrega: DatosEntregaTransporte | null = roturaTransporteId
    ? {
        numeroPedidoGeminis: expedientes[0].numeroPedidoGeminis ?? "—",
        numeroFacturaProveedor: expedientes[0].numeroFacturaProveedor ?? "—",
        importeFacturaTotal: expedientes[0].importeFacturaTotal ?? null,
      }
    : null;

  async function reenviarParte() {
    if (!roturaTransporteId) return;
    setReenviandoParte(true);
    try {
      const res = await enviarParteRoturaTransporte(roturaTransporteId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.avisado ? "Parte enviado al correo de Compras" : "Parte guardado (sin correo de avisos configurado)", {
        description: "Con el PDF y las fotos, listo para reenviar al proveedor.",
      });
      router.refresh();
    } catch {
      toast.error("No se pudo enviar el parte. Inténtalo de nuevo.");
    } finally {
      setReenviandoParte(false);
    }
  }

  const todosSeleccionados = expedientes.every((e) => seleccionados.has(e.id));
  const algunoSeleccionado = expedientes.some((e) => seleccionados.has(e.id));
  const itemsSeleccionados = expedientes.filter((e) => seleccionados.has(e.id));
  const destinatarios = destinatariosTexto
    .split(/[,;]/)
    .map((d) => d.trim())
    .filter(Boolean);

  function alternarTodos() {
    setSeleccionados(todosSeleccionados ? new Set() : new Set(expedientes.map((e) => e.id)));
  }

  function alternar(id: string) {
    setSeleccionados((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  async function enviarReclamacion() {
    setEnviando(true);
    try {
      const res = await enviarReclamacionProveedor({
        expedienteIds: Array.from(seleccionados),
        destinatarios,
      });

      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success(`Reclamación enviada a ${res.proveedorNombre}`, {
        description: `PDF adjunto, ${res.numeroArticulos} artículo(s). También disponible luego en Seguimiento.`,
        duration: 10000,
        action: {
          label: "Ver PDF",
          onClick: () => void abrirFichero(res.pdfRuta),
        },
      });
      setSeleccionados(new Set());
      setPrevisualizarAbierto(false);
      router.refresh();
    } catch {
      toast.error("No se pudo enviar la reclamación. Inténtalo de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  const itemsPreview = itemsSeleccionados.map((e) => ({
    numero: e.numero,
    codigoInterno: e.articuloCodigoInterno || "",
    referencia: e.articuloReferencia,
    descripcion: e.articuloDescripcion,
    cantidad: e.cantidad,
    motivo: e.motivo,
  }));
  const fechaHoy = formatoFecha.format(new Date());
  const esParteDeFalta = expedientes.every(esFalta);
  // El servidor solo usa el texto de transporte si se reclama la entrega
  // completa o una parte de ella (todos los artículos comparten entrega).
  const asuntoPreview = entrega
    ? construirAsuntoRoturaTransporte(entrega, fechaHoy, esParteDeFalta)
    : construirAsuntoReclamacion(fechaHoy);
  const cuerpoPreview = entrega
    ? construirCuerpoRoturaTransporte(proveedorNombre, entrega, itemsPreview, esParteDeFalta)
    : construirCuerpoReclamacion(proveedorNombre, itemsPreview);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{proveedorNombre}</CardTitle>
          {entrega && (
            <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Badge variant="outline" className="gap-1">
                <Truck className="size-3" /> {esParteDeFalta ? "Falta de artículos (no ha llegado)" : "Rotura de transporte"}
              </Badge>
              <span>Pedido {entrega.numeroPedidoGeminis}</span>
              <span>Factura {entrega.numeroFacturaProveedor}</span>
              {entrega.importeFacturaTotal != null && (
                <span>{formatoImporte.format(entrega.importeFacturaTotal)}</span>
              )}
            </div>
          )}
        </div>
        <Badge variant="secondary">{expedientes.length}</Badge>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={todosSeleccionados}
                  onCheckedChange={alternarTodos}
                  aria-label={`Seleccionar todos los artículos de ${proveedorNombre}`}
                />
              </TableHead>
              <TableHead>Nº</TableHead>
              <TableHead>Artículo</TableHead>
              <TableHead>Cant.</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead>Importe est.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {expedientes.map((e) => (
              <TableRow
                key={e.id}
                className="cursor-pointer"
                onClick={() => alternar(e.id)}
                data-state={seleccionados.has(e.id) ? "selected" : undefined}
              >
                <TableCell onClick={(ev) => ev.stopPropagation()}>
                  <Checkbox
                    checked={seleccionados.has(e.id)}
                    onCheckedChange={() => alternar(e.id)}
                    aria-label={`Seleccionar petición ${e.numero}`}
                  />
                </TableCell>
                <TableCell className="font-mono text-xs">
                  <Link href={RUTAS.expediente(e.id)} className="hover:underline">
                    {e.numero}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">{e.articuloDescripcion}</span>
                    <span className="text-muted-foreground font-mono text-xs">
                      {e.articuloCodigoInterno || "—"} · {e.articuloReferencia}
                    </span>
                  </div>
                </TableCell>
                <TableCell>{e.cantidad}</TableCell>
                <TableCell className="max-w-[220px] truncate">{e.motivo}</TableCell>
                <TableCell>
                  {e.importeEstimado != null ? formatoImporte.format(e.importeEstimado) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        {roturaTransporteId && (
          <Button variant="outline" onClick={reenviarParte} disabled={reenviandoParte}>
            {reenviandoParte ? <Loader2 className="animate-spin" /> : <Send />}
            {expedientes[0].parteTransporteEnviadoAt ? "Reenviarme el parte" : "Enviarme el parte"}
          </Button>
        )}
        <Dialog open={previsualizarAbierto} onOpenChange={setPrevisualizarAbierto}>
          <DialogTrigger asChild>
            <Button disabled={!algunoSeleccionado}>
              <Mail /> Enviar reclamación por email ({seleccionados.size})
            </Button>
          </DialogTrigger>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Reclamación a {proveedorNombre}</DialogTitle>
              <DialogDescription>
                Se enviará directamente al proveedor, con el PDF de la reclamación adjunto (fotos de la
                mercancía dañada incluidas si las hay). Revisa bien los destinatarios antes de confirmar:
                no hay paso atrás una vez enviado.
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="destinatarios">Destinatarios</Label>
              <Input
                id="destinatarios"
                value={destinatariosTexto}
                onChange={(e) => setDestinatariosTexto(e.target.value)}
                placeholder="correo@proveedor.com, otro@proveedor.com"
              />
              {!proveedorEmail && (
                <p className="text-muted-foreground text-xs">
                  {proveedorNombre} no tiene email registrado en Administración → Proveedores: escríbelo
                  aquí para esta vez, o añádelo allí para que salga solo la próxima.
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">{asuntoPreview}</p>
              <pre className="bg-muted max-h-72 overflow-y-auto rounded-md p-3 text-xs whitespace-pre-wrap">
                {cuerpoPreview}
              </pre>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPrevisualizarAbierto(false)} disabled={enviando}>
                Cancelar
              </Button>
              <Button disabled={destinatarios.length === 0 || enviando} onClick={enviarReclamacion}>
                {enviando ? <Loader2 className="animate-spin" /> : <Mail />}
                Enviar reclamación
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardFooter>
    </Card>
  );
}

function CuadrarAbonos({ expedientes }: { expedientes: Expediente[] }) {
  const grupos = React.useMemo(() => {
    const mapa = new Map<string, Expediente[]>();
    for (const e of expedientes) {
      const lista = mapa.get(e.proveedorNombre) ?? [];
      lista.push(e);
      mapa.set(e.proveedorNombre, lista);
    }
    return Array.from(mapa.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [expedientes]);

  if (expedientes.length === 0) {
    return <EstadoVacio texto="No hay artículos a la espera de abono del proveedor." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="border-primary/20 bg-primary/5 flex gap-2 rounded-lg border p-3 text-sm">
        <Info className="text-primary mt-0.5 size-4 shrink-0" />
        <p className="text-muted-foreground">
          Estos artículos están a la espera de que el proveedor resuelva el abono: Almacén no los ve
          todavía en sus tareas. Cuando llegue el PDF de abono del proveedor, selecciona aquí los artículos
          que cubre, súbelo y confírmalo — solo entonces pasarán a &quot;A destruir&quot; en Almacén.
        </p>
      </div>
      {grupos.map(([proveedorNombre, items]) => (
        <GrupoAbonoProveedor key={proveedorNombre} proveedorNombre={proveedorNombre} expedientes={items} />
      ))}
    </div>
  );
}

/** URLs de objeto para previsualizar varios PDF elegidos en un <input type="file" multiple>, liberadas al cambiar la lista o desmontar. */
function usePreviewUrls(archivos: File[]): string[] {
  const [urls, setUrls] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (archivos.length === 0) {
      setUrls([]);
      return;
    }
    const objectUrls = archivos.map((a) => URL.createObjectURL(a));
    setUrls(objectUrls);
    return () => {
      for (const url of objectUrls) URL.revokeObjectURL(url);
    };
  }, [archivos]);

  return urls;
}

/** Zona para elegir PDF(s) haciendo clic o arrastrándolos directamente -- el navegador no filtra por tipo en un drop, así que se valida aquí. */
function ZonaArchivosPdf({ id, onAgregar }: { id: string; onAgregar: (archivos: FileList | null) => void }) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [arrastrando, setArrastrando] = React.useState(false);

  function manejarArchivos(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    const noPdf = Array.from(lista).find((a) => a.type && a.type !== "application/pdf");
    if (noPdf) {
      toast.error(`"${noPdf.name}" no es un PDF.`);
      return;
    }
    onAgregar(lista);
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setArrastrando(true);
      }}
      onDragLeave={() => setArrastrando(false)}
      onDrop={(e) => {
        e.preventDefault();
        setArrastrando(false);
        manejarArchivos(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      className={cn(
        "flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed px-4 py-6 text-center text-sm transition-colors",
        arrastrando ? "border-primary bg-primary/5" : "border-input hover:bg-accent/50"
      )}
    >
      <Upload className="text-muted-foreground size-5" />
      <span className="text-muted-foreground">
        <span className="text-primary font-medium">Elige un PDF</span> o arrástralo aquí
      </span>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          manejarArchivos(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/** Fila de "chips" para elegir cuál de varios documentos ya elegidos se previsualiza, con opción de quitarlo. */
function ChipsArchivos({
  archivos,
  indice,
  onSeleccionar,
  onQuitar,
}: {
  archivos: File[];
  indice: number;
  onSeleccionar: (i: number) => void;
  onQuitar: (i: number) => void;
}) {
  if (archivos.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {archivos.map((a, i) => (
        <span
          key={`${a.name}-${i}`}
          onClick={() => onSeleccionar(i)}
          className={cn(
            "flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs",
            i === indice ? "border-primary bg-primary/10" : "border-input"
          )}
        >
          {a.name}
          <button
            type="button"
            onClick={(ev) => {
              ev.stopPropagation();
              onQuitar(i);
            }}
            className="hover:text-destructive"
            aria-label={`Quitar ${a.name}`}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
    </div>
  );
}

type TipoCuadreArticulo = "ABONO" | "COMPENSACION_GENERO";

/**
 * Lista de artículos a cuadrar con, para cada uno, un selector de si viene
 * como abono (dinero) o compensación con género (mercancía sin cargo) --
 * aunque vengan en la misma factura: así se cuadra todo junto y sale un
 * único aviso con un único Excel (solo con las líneas de abono).
 */
function ListaArticulosSeleccionados({
  expedientes,
  tipoPorArticulo,
  onCambiarTipo,
}: {
  expedientes: Expediente[];
  tipoPorArticulo: Record<string, TipoCuadreArticulo>;
  onCambiarTipo: (id: string, tipo: TipoCuadreArticulo) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label>Artículos seleccionados ({expedientes.length})</Label>
      <div className="max-h-72 overflow-y-auto rounded-md border">
        {expedientes.map((e) => (
          <div
            key={e.id}
            className="flex items-center justify-between gap-2 border-b px-2 py-1.5 text-sm last:border-b-0"
          >
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{e.articuloDescripcion}</span>
              <span className="text-muted-foreground font-mono text-xs">
                {esFalta(e) ? "FALTA · " : ""}Cód. {e.articuloCodigoInterno || "—"} · Ref. {e.articuloReferencia} · x{e.cantidad}
              </span>
            </div>
            <Select
              value={tipoPorArticulo[e.id] ?? "ABONO"}
              onValueChange={(v) => onCambiarTipo(e.id, v as TipoCuadreArticulo)}
            >
              <SelectTrigger className="h-8 w-44 shrink-0 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ABONO">Abono</SelectItem>
                <SelectItem value="COMPENSACION_GENERO">{esFalta(e) ? "Ha enviado el género" : "Compensado con género"}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>
    </div>
  );
}

function GrupoAbonoProveedor({
  proveedorNombre,
  expedientes,
}: {
  proveedorNombre: string;
  expedientes: Expediente[];
}) {
  const router = useRouter();
  const [seleccionados, setSeleccionados] = React.useState<Set<string>>(new Set());
  const [dialogoAbierto, setDialogoAbierto] = React.useState(false);
  const [archivos, setArchivos] = React.useState<File[]>([]);
  const [indicePreview, setIndicePreview] = React.useState(0);
  const [observaciones, setObservaciones] = React.useState("");
  const [tipoPorArticulo, setTipoPorArticulo] = React.useState<Record<string, TipoCuadreArticulo>>({});
  const [traspasoAlmacen4, setTraspasoAlmacen4] = React.useState("");
  const [enviando, setEnviando] = React.useState(false);

  const todosSeleccionados = expedientes.every((e) => seleccionados.has(e.id));
  const algunoSeleccionado = expedientes.some((e) => seleccionados.has(e.id));
  const itemsSeleccionados = expedientes.filter((e) => seleccionados.has(e.id));
  const hayAbono = itemsSeleccionados.some((e) => (tipoPorArticulo[e.id] ?? "ABONO") === "ABONO");
  // Las faltas no pasaron por el Almacén 6: si el proveedor envía lo que faltaba no hay traspaso que anotar.
  const hayGenero = itemsSeleccionados.some((e) => tipoPorArticulo[e.id] === "COMPENSACION_GENERO" && !esFalta(e));
  const hayFaltas = itemsSeleccionados.some(esFalta);
  const previewUrls = usePreviewUrls(archivos);
  const preview = previewUrls[Math.min(indicePreview, previewUrls.length - 1)] ?? null;

  function agregarArchivos(nuevos: FileList | null) {
    if (!nuevos || nuevos.length === 0) return;
    setArchivos((actuales) => [...actuales, ...Array.from(nuevos)]);
  }

  function quitarArchivo(i: number) {
    setArchivos((actuales) => actuales.filter((_, idx) => idx !== i));
  }

  function alternarTodos() {
    setSeleccionados(todosSeleccionados ? new Set() : new Set(expedientes.map((e) => e.id)));
  }

  function alternar(id: string) {
    setSeleccionados((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  function cambiarTipo(id: string, tipo: TipoCuadreArticulo) {
    setTipoPorArticulo((prev) => ({ ...prev, [id]: tipo }));
  }

  async function confirmar() {
    if (hayAbono && archivos.length === 0) return;
    if (hayGenero && !traspasoAlmacen4.trim()) return;
    setEnviando(true);
    try {
      const formData = new FormData();
      for (const id of seleccionados) {
        const campo = (tipoPorArticulo[id] ?? "ABONO") === "ABONO" ? "expedienteIdsAbono" : "expedienteIdsCompensacion";
        formData.append(campo, id);
      }
      for (const a of archivos) formData.append("archivo", a);
      if (observaciones.trim()) formData.set("observaciones", observaciones.trim());
      if (hayGenero) formData.set("traspasoAlmacen4Numero", traspasoAlmacen4.trim());

      const res = await confirmarDocumentoProveedor(formData);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      toast.success(`Documento de ${res.proveedorNombre} cuadrado`, {
        description: `${res.numeroArticulos} artículo(s) resueltos.${res.gemma ? " Gemma tiene el encargo de meter la compra negativa en GeminisWin." : ""}`,
      });
      setSeleccionados(new Set());
      setArchivos([]);
      setIndicePreview(0);
      setObservaciones("");
      setTipoPorArticulo({});
      setTraspasoAlmacen4("");
      setDialogoAbierto(false);
      router.refresh();
    } catch {
      toast.error("No se pudo cuadrar el documento. Inténtalo de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle>{proveedorNombre}</CardTitle>
        <Badge variant="secondary">{expedientes.length}</Badge>
      </CardHeader>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={todosSeleccionados}
                  onCheckedChange={alternarTodos}
                  aria-label={`Seleccionar todos los artículos de ${proveedorNombre}`}
                />
              </TableHead>
              <TableHead>Nº</TableHead>
              <TableHead>Artículo</TableHead>
              <TableHead>Cant.</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead>Importe est.</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {expedientes.map((e) => (
              <TableRow
                key={e.id}
                className="cursor-pointer"
                onClick={() => alternar(e.id)}
                data-state={seleccionados.has(e.id) ? "selected" : undefined}
              >
                <TableCell onClick={(ev) => ev.stopPropagation()}>
                  <Checkbox
                    checked={seleccionados.has(e.id)}
                    onCheckedChange={() => alternar(e.id)}
                    aria-label={`Seleccionar petición ${e.numero}`}
                  />
                </TableCell>
                <TableCell className="font-mono text-xs">
                  <Link href={RUTAS.expediente(e.id)} className="hover:underline">
                    {e.numero}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">{e.articuloDescripcion}</span>
                    <span className="text-muted-foreground font-mono text-xs">
                      {e.articuloCodigoInterno || "—"} · {e.articuloReferencia}
                    </span>
                  </div>
                </TableCell>
                <TableCell>{e.cantidad}</TableCell>
                <TableCell>
                  <Badge
                    variant="outline"
                    style={{
                      borderColor: `var(${ESTADO_INFO[e.estadoActual].colorVar})`,
                      color: `var(${ESTADO_INFO[e.estadoActual].colorVar})`,
                    }}
                  >
                    {ESTADO_INFO[e.estadoActual].label}
                  </Badge>
                </TableCell>
                <TableCell>
                  {e.importeEstimado != null ? formatoImporte.format(e.importeEstimado) : "—"}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      <CardFooter className="justify-end gap-2">
        <Dialog open={dialogoAbierto} onOpenChange={setDialogoAbierto}>
          <DialogTrigger asChild>
            <Button disabled={!algunoSeleccionado}>
              <FileCheck2 /> Cuadrar documento de proveedor ({seleccionados.size})
            </Button>
          </DialogTrigger>
          <DialogContent className={preview ? "sm:max-w-3xl" : undefined}>
            <DialogHeader>
              <DialogTitle>Cuadrar documento de {proveedorNombre}</DialogTitle>
              <DialogDescription>
                Sube la factura del proveedor y, para cada artículo, indica si viene como abono (dinero) o
                compensación con género (mercancía sin cargo) -- aunque vengan mezclados en la misma
                factura. Revisa que cada artículo de abono tenga de verdad un importe abonado antes de
                confirmar: el proveedor a veces lista una referencia sin llegar a abonarla. Por los de abono
                te llega al correo de Compras un Excel para la compra negativa contra el Almacén 6; los de
                compensación con género se sacan del Almacén 6 con un traspaso a Almacén 04 que haces tú
                antes de confirmar. Al confirmar, pasan a destruir y Almacén recibe el aviso.
                {hayFaltas &&
                  " Las FALTAS (artículos que no llegaron) quedan cerradas al confirmar: no hay nada que destruir ni traspasar, y su abono va en un Excel aparte contra el Almacén 04."}
              </DialogDescription>
            </DialogHeader>
            <div className={preview ? "grid grid-cols-2 gap-4" : undefined}>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="documento-pdf">Documento(s) del proveedor{hayAbono ? "" : " (opcional)"}</Label>
                  <ZonaArchivosPdf id="documento-pdf" onAgregar={agregarArchivos} />
                  <ChipsArchivos
                    archivos={archivos}
                    indice={indicePreview}
                    onSeleccionar={setIndicePreview}
                    onQuitar={(i) => {
                      quitarArchivo(i);
                      setIndicePreview(0);
                    }}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="documento-observaciones">Observaciones (opcional)</Label>
                  <Textarea
                    id="documento-observaciones"
                    placeholder="Nº de albarán del proveedor, referencia, cantidad de artículos enviados sin cargo..."
                    value={observaciones}
                    onChange={(e) => setObservaciones(e.target.value)}
                    rows={2}
                  />
                </div>
                <ListaArticulosSeleccionados
                  expedientes={itemsSeleccionados}
                  tipoPorArticulo={tipoPorArticulo}
                  onCambiarTipo={cambiarTipo}
                />
                {hayGenero && (
                  <div className="border-destructive/40 bg-destructive/5 flex flex-col gap-2 rounded-lg border p-3">
                    <p className="text-sm">
                      Los artículos compensados con género no van en la compra negativa: hay que
                      sacarlos del Almacén 6 con un traspaso de almacén (6 → 04) hecho en Géminis. Hazlo
                      ahora e indica aquí el número de traspaso antes de confirmar.
                    </p>
                    <div className="flex flex-col gap-2">
                      <Label htmlFor="traspaso-almacen4">Nº de traspaso Almacén 6 → 04 *</Label>
                      <Input
                        id="traspaso-almacen4"
                        value={traspasoAlmacen4}
                        onChange={(e) => setTraspasoAlmacen4(e.target.value)}
                        placeholder="Nº de traspaso en Géminis"
                      />
                    </div>
                  </div>
                )}
              </div>
              {preview && (
                <iframe
                  src={preview}
                  title="Vista previa del documento del proveedor"
                  className="h-full min-h-96 w-full rounded-md border"
                />
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDialogoAbierto(false)} disabled={enviando}>
                Cancelar
              </Button>
              <Button
                disabled={(hayAbono && archivos.length === 0) || (hayGenero && !traspasoAlmacen4.trim()) || enviando}
                onClick={confirmar}
              >
                {enviando ? <Loader2 className="animate-spin" /> : <FileCheck2 />}
                Confirmar y destruir
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardFooter>
    </Card>
  );
}

interface LoteAbono {
  loteAbonoId: string;
  proveedorNombre: string;
  nombresArchivos: string;
  expedienteIds: string[];
  numeroArticulos: number;
  avisado: boolean;
  fecha: string;
}

function LotesAbono({ expedientes }: { expedientes: Expediente[] }) {
  const router = useRouter();
  const [enviandoId, setEnviandoId] = React.useState<string | null>(null);

  const lotes = React.useMemo<LoteAbono[]>(() => {
    const mapa = new Map<string, Expediente[]>();
    for (const e of expedientes) {
      if (!e.loteAbonoId) continue;
      const lista = mapa.get(e.loteAbonoId) ?? [];
      lista.push(e);
      mapa.set(e.loteAbonoId, lista);
    }
    return Array.from(mapa.entries())
      .map(([loteAbonoId, items]) => ({
        loteAbonoId,
        proveedorNombre: items[0].proveedorNombre,
        nombresArchivos:
          (items[0].abonoProveedorArchivos ?? []).map((a) => a.nombreArchivo).join(", ") || "sin documento",
        expedienteIds: items.map((i) => i.id),
        numeroArticulos: items.length,
        avisado: items.every((i) => i.gerenciaAvisadaAt != null),
        fecha: items.reduce((mas, i) => (i.updatedAt > mas ? i.updatedAt : mas), items[0].updatedAt),
      }))
      .sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
  }, [expedientes]);

  async function excel(lote: LoteAbono) {
    setEnviandoId(lote.loteAbonoId);
    try {
      const res = await descargarExcelCompraNegativa(expedientes.filter((e) => e.loteAbonoId === lote.loteAbonoId));
      toast.success(`Excel de ${lote.proveedorNombre} descargado`, {
        description:
          res.roturas && res.faltas
            ? "Son DOS ficheros: las roturas van como compra contra el almacén 06 y las faltas contra el 04."
            : res.faltas
              ? "Son faltas de artículos: impórtalo en GeminisWin como compra contra el almacén 04."
              : "Impórtalo en GeminisWin como compra contra el almacén 06.",
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo preparar el Excel.");
    } finally {
      setEnviandoId(null);
    }
  }

  async function marcar(lote: LoteAbono) {
    setEnviandoId(lote.loteAbonoId);
    try {
      await marcarLoteRegistrado(lote.loteAbonoId, !lote.avisado);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setEnviandoId(null);
    }
  }

  if (lotes.length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">Lotes cuadrados</h3>
        <p className="text-muted-foreground text-sm">
          Al cuadrar un abono, Gemma recibe el encargo de meter la compra negativa en GeminisWin, y el lote pasa a
          «Registrado» cuando lo confirma. El Excel queda aquí por si hay que hacerlo a mano.
        </p>
      </div>
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Proveedor</TableHead>
                <TableHead>Artículos</TableHead>
                <TableHead>Documento(s)</TableHead>
                <TableHead>GeminisWin</TableHead>
                <TableHead className="text-right">Acción</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lotes.map((lote) => (
                <TableRow key={lote.loteAbonoId}>
                  <TableCell className="font-medium">{lote.proveedorNombre}</TableCell>
                  <TableCell>{lote.numeroArticulos}</TableCell>
                  <TableCell className="text-muted-foreground text-xs">{lote.nombresArchivos}</TableCell>
                  <TableCell>
                    {lote.avisado ? (
                      <Badge variant="outline" className="text-muted-foreground">
                        Registrado
                      </Badge>
                    ) : (
                      <Badge>Pendiente</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="outline" disabled={enviandoId === lote.loteAbonoId} onClick={() => excel(lote)}>
                        {enviandoId === lote.loteAbonoId ? <Loader2 className="animate-spin" /> : <Download />}
                        Excel
                      </Button>
                      <Button
                        size="sm"
                        variant={lote.avisado ? "ghost" : "default"}
                        disabled={enviandoId === lote.loteAbonoId}
                        onClick={() => marcar(lote)}
                      >
                        {lote.avisado ? "Desmarcar" : "Ya está en GeminisWin"}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function VerPdfReclamacion({ ruta }: { ruta: string }) {
  return (
    <button
      type="button"
      onClick={() => void abrirFichero(ruta)}
      className="text-primary inline-flex items-center gap-1 text-xs hover:underline"
    >
      <ExternalLink className="size-3" />
      Ver PDF
    </button>
  );
}

function InstruccionesSeguimiento() {
  return (
    <div className="border-primary/20 bg-primary/5 mb-4 flex gap-2 rounded-lg border p-3 text-sm">
      <Info className="text-primary mt-0.5 size-4 shrink-0" />
      <p className="text-muted-foreground">
        Aquí tienes las peticiones ya reclamadas, a la espera de respuesta del proveedor. Cuando el
        proveedor conteste (retira el artículo, envía un recambio, confirma el abono o lo rechaza), elige
        el siguiente estado en el desplegable de la fila y confirma con{" "}
        <span className="text-foreground font-medium">✓</span>. Si no hay ninguna acción disponible, la
        petición ya está cerrada o solo puede moverla Almacén.
      </p>
    </div>
  );
}

function Seguimiento({ expedientes, rol }: { expedientes: Expediente[]; rol: RolUsuario }) {
  const [orden, setOrden] = React.useState<"asc" | "desc" | null>(null);

  if (expedientes.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <InstruccionesSeguimiento />
        <EstadoVacio texto="No hay expedientes en seguimiento activo." />
      </div>
    );
  }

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
    <div className="flex flex-col gap-4">
      <InstruccionesSeguimiento />
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nº</TableHead>
                <TableHead>Artículo</TableHead>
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
                <TableHead>Estado</TableHead>
                <TableHead>Importe est.</TableHead>
                <TableHead className="text-right">Avanzar</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filas.map((e) => (
                <SeguimientoFila key={e.id} expediente={e} rol={rol} />
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function SeguimientoFila({ expediente, rol }: { expediente: Expediente; rol: RolUsuario }) {
  const router = useRouter();
  const destinos = destinosPermitidos(expediente.estadoActual, rol);
  const [destino, setDestino] = React.useState<EstadoExpediente | "">("");
  const [enviando, setEnviando] = React.useState(false);

  async function avanzar() {
    if (!destino) return;
    setEnviando(true);
    try {
      await cambiarEstadoExpediente({ expedienteId: expediente.id, estadoNuevo: destino });
      toast.success(`Petición ${expediente.numero} → ${ESTADO_INFO[destino].label}`);
      setDestino("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar la petición.");
    } finally {
      setEnviando(false);
    }
  }

  const info = ESTADO_INFO[expediente.estadoActual];

  return (
    <TableRow>
      <TableCell className="font-mono text-xs">
        <Link href={RUTAS.expediente(expediente.id)} className="hover:underline">
          {expediente.numero}
        </Link>
      </TableCell>
      <TableCell>
        <div className="flex flex-col">
          <span className="font-medium">{expediente.articuloDescripcion}</span>
          <span className="text-muted-foreground font-mono text-xs">
            {expediente.articuloCodigoInterno || "—"} · {expediente.articuloReferencia}
          </span>
        </div>
      </TableCell>
      <TableCell>{expediente.proveedorNombre}</TableCell>
      <TableCell>
        <div className="flex flex-col gap-1">
          <Badge
            variant="outline"
            className="w-fit"
            style={{ borderColor: `var(${info.colorVar})`, color: `var(${info.colorVar})` }}
          >
            {info.label}
          </Badge>
          {expediente.reclamacionEnviadaAt && (
            <div className="text-muted-foreground flex items-center gap-2 text-xs">
              <span>Reclamado el {formatoFecha.format(new Date(expediente.reclamacionEnviadaAt))}</span>
              {expediente.reclamacionPdfPath && <VerPdfReclamacion ruta={expediente.reclamacionPdfPath} />}
            </div>
          )}
        </div>
      </TableCell>
      <TableCell>
        {expediente.importeEstimado != null ? formatoImporte.format(expediente.importeEstimado) : "—"}
      </TableCell>
      <TableCell className="text-right">
        {destinos.length === 0 ? (
          <span className="text-muted-foreground text-xs">Sin acciones</span>
        ) : (
          <div className="flex items-center justify-end gap-2">
            <Select value={destino} onValueChange={(v) => setDestino(v as EstadoExpediente)}>
              <SelectTrigger size="sm" className="w-[190px]">
                <SelectValue placeholder="Elegir siguiente estado" />
              </SelectTrigger>
              <SelectContent>
                {destinos.map((d) => (
                  <SelectItem key={d} value={d}>
                    {ESTADO_INFO[d].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" disabled={!destino || enviando} onClick={avanzar}>
              {enviando ? <Loader2 className="animate-spin" /> : <Check />}
            </Button>
          </div>
        )}
      </TableCell>
    </TableRow>
  );
}

function EstadoVacio({ texto }: { texto: string }) {
  return (
    <Card>
      <CardContent className="text-muted-foreground py-8 text-center text-sm">{texto}</CardContent>
    </Card>
  );
}
