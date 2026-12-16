
import * as React from "react";
import Link, { RUTAS, direccion } from "../nav";
import { toast } from "sonner";
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Loader2,
  Minus,
  Package,
  Plus,
  Printer,
  Search,
  Store,
  Tag,
  Trash2,
  Truck,
  TriangleAlert,
  Warehouse,
} from "lucide-react";

import { Button } from "../ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Textarea } from "../ui/textarea";
import { Card, CardContent } from "../ui/card";
import { ProveedorPicker } from "../proveedor-picker";
import { cn } from "../lib/utils";
import { comprimirImagen } from "../lib/comprimir-imagen";
import { ORIGEN_ROTURA_LABEL } from "../dominio/estados";
import type { Articulo, Empleado, OrigenRotura, Proveedor, Ubicacion } from "../dominio/tipos";
import {
  buscarArticulos,
  buscarPosiblesDuplicados,
  crearExpediente,
  subirDocumentoExpediente,
  type PosibleDuplicado,
} from "../datos";

interface Props {
  /** Primeros artículos activos, para la vista inicial antes de buscar (el catálogo real tiene ~16k filas). */
  articulosIniciales: Articulo[];
  ubicacionId: string;
  ubicacionNombre: string;
  ubicacionesOrigen: Ubicacion[];
  empleados: Empleado[];
  /** Para poder cambiar el proveedor de la petición: el mismo artículo a veces se compra a varios. */
  proveedores: Proveedor[];
  nombreSolicitante: string;
  /**
   * Modo sin conexión (ver /almacen/sin-conexion): articulosIniciales trae
   * el catálogo completo cacheado en IndexedDB en vez de solo 50, la
   * búsqueda se hace en memoria en vez de contra el servidor, y "Confirmar"
   * guarda la petición en la cola local en vez de crearla ya mismo.
   */
  modoOffline?: boolean;
  onGuardarOffline?: (datos: DatosPeticionOffline) => Promise<void>;
}

export interface DatosPeticionOffline {
  articulo: Articulo;
  proveedorId: string;
  proveedorNombre: string;
  ubicacionId: string;
  cantidad: number;
  motivo: string;
  origenRotura: OrigenRotura;
  procedenciaId?: string;
  procedenciaNombre?: string;
  numeroEmpleadoEntrega: string;
  nombreEmpleadoEntrega: string;
  numeroTraspaso: string;
  fechaCompra?: string;
  descripcion?: string;
  observaciones?: string;
  importeEstimado?: number;
  fotos: File[];
}

/**
 * Un artículo ya añadido al lote que se está montando, a falta de los datos
 * finales (motivo, número de traspaso...) que se piden una sola vez para
 * todo el lote. Todos los artículos de un mismo lote van al mismo
 * proveedor -- por eso ese dato no vive aquí, sino en el estado general.
 */
interface LineaLote {
  localId: string;
  articulo: Articulo;
  cantidad: number;
  costeLiquido?: number;
}

/** Orígenes que no dependen de una ubicación concreta (a diferencia de "Tienda", que genera un botón por cada tienda dada de alta). */
const ORIGENES_FIJOS: { valor: OrigenRotura; icono: React.ElementType }[] = [
  { valor: "ALMACEN", icono: Warehouse },
  { valor: "REPARTO", icono: Truck },
  { valor: "PROVEEDOR", icono: Package },
];

const MOTIVOS_RAPIDOS = [
  "Caja aplastada",
  "Producto roto",
  "Producto derramado / manchado",
  "Mal estado de fábrica",
];

const formatoImporte = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

const TITULOS_PASO = [
  "¿Dónde se ha producido la rotura?",
  "¿Qué artículo es?",
  "¿Cuántas unidades?",
  "¿Cuál es el motivo?",
  "Últimos datos",
  "Confirmar petición",
];

export function PeticionAbonoForm({
  articulosIniciales,
  ubicacionId,
  ubicacionNombre,
  ubicacionesOrigen,
  empleados,
  proveedores,
  nombreSolicitante,
  modoOffline = false,
  onGuardarOffline,
}: Props) {
  const [paso, setPaso] = React.useState(0);
  const [origenRotura, setOrigenRotura] = React.useState<OrigenRotura | "">("");
  const [procedenciaId, setProcedenciaId] = React.useState<string>("");
  const [articulo, setArticulo] = React.useState<Articulo | null>(null);
  const [proveedorId, setProveedorId] = React.useState<string>("");
  const [proveedorNombre, setProveedorNombre] = React.useState<string>("");
  const [busqueda, setBusqueda] = React.useState("");
  const [resultadosBusqueda, setResultadosBusqueda] = React.useState<Articulo[] | null>(null);
  const [buscando, setBuscando] = React.useState(false);
  const [cantidadTexto, setCantidadTexto] = React.useState("1");
  const cantidad = Math.max(1, parseInt(cantidadTexto, 10) || 1);
  const [costeLiquidoTexto, setCosteLiquidoTexto] = React.useState("");
  const costeLiquidoNumero = Number(costeLiquidoTexto);
  const costeLiquido =
    costeLiquidoTexto.trim() === "" || Number.isNaN(costeLiquidoNumero) ? undefined : costeLiquidoNumero;
  // Artículos ya añadidos al lote, a falta de motivo y datos finales
  // (compartidos por todo el lote, se piden una sola vez al terminar de
  // añadir artículos). Un lote de un solo artículo es simplemente el caso
  // normal de siempre.
  const [lote, setLote] = React.useState<LineaLote[]>([]);
  const [motivo, setMotivo] = React.useState("");
  const [motivoLibre, setMotivoLibre] = React.useState("");
  const [descripcionMotivo, setDescripcionMotivo] = React.useState("");
  const [numeroEmpleadoEntrega, setNumeroEmpleadoEntrega] = React.useState("");
  const [nombreEmpleadoEntrega, setNombreEmpleadoEntrega] = React.useState("");
  const [numeroTraspaso, setNumeroTraspaso] = React.useState("");
  const [fechaCompra, setFechaCompra] = React.useState("");
  const [observaciones, setObservaciones] = React.useState("");
  const [fotos, setFotos] = React.useState<File[]>([]);
  const [comprimiendoFotos, setComprimiendoFotos] = React.useState(false);
  const [duplicados, setDuplicados] = React.useState<PosibleDuplicado[]>([]);
  const [enviando, setEnviando] = React.useState(false);
  const [resultado, setResultado] = React.useState<{
    creados: { numero: string; id: string; descripcion: string }[];
    fallidos: { descripcion: string; error: string }[];
  } | null>(null);
  const [guardadaSinConexion, setGuardadaSinConexion] = React.useState(false);

  const motivoFinal = motivo === "Otro" ? motivoLibre : motivo;
  const procedencia = ubicacionesOrigen.find((u) => u.id === procedenciaId);
  // Fijo desde el primer artículo del lote: todos van al mismo proveedor.
  const proveedorFijado = lote.length > 0;

  // Con ~16k artículos reales, el catálogo entero nunca llega al cliente:
  // sin texto se muestra la primera página (articulosIniciales) y al
  // escribir se busca en el servidor, con debounce para no lanzar una
  // consulta por cada pulsación.
  const busquedaValida = busqueda.trim().length >= 2;

  React.useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) return;

    // Sin conexión no hay servidor al que preguntar: se filtra en memoria
    // sobre el catálogo completo ya cacheado (articulosIniciales trae todo
    // el catálogo en modoOffline, no solo la primera página).
    if (modoOffline) {
      const terminos = q.toLowerCase().split(/\s+/).filter(Boolean);
      const encontrados = articulosIniciales
        .filter((a) => {
          const texto =
            `${a.codigoInterno} ${a.referencia} ${a.descripcion} ${a.marca ?? ""}`.toLowerCase();
          return terminos.every((t) => texto.includes(t));
        })
        .slice(0, 30);
      setResultadosBusqueda(encontrados);
      return;
    }

    let cancelado = false;
    const temporizador = setTimeout(() => {
      setBuscando(true);
      buscarArticulos(q)
        .then((res) => {
          if (!cancelado) setResultadosBusqueda(res);
        })
        .catch(() => {
          if (!cancelado) setResultadosBusqueda([]);
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, 350);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [busqueda, modoOffline, articulosIniciales]);

  const resultados = busquedaValida ? (resultadosBusqueda ?? []) : articulosIniciales.slice(0, 30);
  const cargandoResultados = busquedaValida && (buscando || resultadosBusqueda === null);

  React.useEffect(() => {
    // Sin conexión no se puede consultar si ya hay una petición parecida
    // reciente -- es solo un aviso, no bloquea nada, así que se omite.
    if (!articulo || modoOffline) return;
    let cancelado = false;
    buscarPosiblesDuplicados(articulo.id)
      .then((res) => {
        if (!cancelado) setDuplicados(res);
      })
      .catch(() => {
        if (!cancelado) setDuplicados([]);
      });
    return () => {
      cancelado = true;
    };
  }, [articulo, ubicacionId, modoOffline]);

  function limpiarFormulario() {
    setPaso(0);
    setOrigenRotura("");
    setProcedenciaId("");
    setArticulo(null);
    setProveedorId("");
    setProveedorNombre("");
    setBusqueda("");
    setResultadosBusqueda(null);
    setCantidadTexto("1");
    setCosteLiquidoTexto("");
    setLote([]);
    setMotivo("");
    setMotivoLibre("");
    setDescripcionMotivo("");
    setNumeroEmpleadoEntrega("");
    setNombreEmpleadoEntrega("");
    setNumeroTraspaso("");
    setFechaCompra("");
    setObservaciones("");
    setFotos([]);
    setDuplicados([]);
    setResultado(null);
    setGuardadaSinConexion(false);
  }

  /** Añade el artículo que se está configurando (paso 2) al lote y vuelve a la búsqueda para seguir añadiendo. */
  function anadirALote() {
    if (!articulo || !proveedorId) return;
    setLote((prev) => [...prev, { localId: crypto.randomUUID(), articulo, cantidad, costeLiquido }]);
    if (duplicados.length > 0) {
      toast.warning(
        `Posible petición duplicada: ya hay ${duplicados.length} petición(es) de "${articulo.descripcion}" en esta ubicación en las últimas 72h.`
      );
    }
    setArticulo(null);
    setCantidadTexto("1");
    setCosteLiquidoTexto("");
    setDuplicados([]);
    setBusqueda("");
    setResultadosBusqueda(null);
    irA(1);
  }

  function quitarDeLote(localId: string) {
    setLote((prev) => prev.filter((l) => l.localId !== localId));
  }

  function irA(siguientePaso: number) {
    setPaso(siguientePaso);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function confirmar() {
    if (
      lote.length === 0 ||
      !proveedorId ||
      !origenRotura ||
      !motivoFinal ||
      !numeroEmpleadoEntrega ||
      !nombreEmpleadoEntrega ||
      !numeroTraspaso ||
      (origenRotura === "TIENDA" && !procedenciaId)
    ) {
      toast.error("Faltan datos por completar.");
      return;
    }

    setEnviando(true);
    try {
      if (modoOffline) {
        if (!onGuardarOffline) throw new Error("Falta onGuardarOffline en modo sin conexión.");
        for (const linea of lote) {
          await onGuardarOffline({
            articulo: linea.articulo,
            proveedorId,
            proveedorNombre,
            ubicacionId,
            cantidad: linea.cantidad,
            motivo: motivoFinal,
            origenRotura,
            procedenciaId: origenRotura === "TIENDA" ? procedenciaId : undefined,
            procedenciaNombre: origenRotura === "TIENDA" ? procedencia?.nombre : undefined,
            numeroEmpleadoEntrega,
            nombreEmpleadoEntrega,
            numeroTraspaso,
            fechaCompra: fechaCompra || undefined,
            importeEstimado: linea.costeLiquido,
            descripcion: descripcionMotivo || undefined,
            observaciones: observaciones || undefined,
            fotos,
          });
        }

        toast.success(
          lote.length === 1
            ? "Petición guardada en este dispositivo"
            : `${lote.length} peticiones guardadas en este dispositivo`,
          { description: "Se enviarán solas en cuanto haya conexión." }
        );
        setGuardadaSinConexion(true);
        setResultado({ creados: [], fallidos: [] });
        return;
      }

      const creados: { numero: string; id: string; descripcion: string }[] = [];
      const fallidos: { descripcion: string; error: string }[] = [];
      let fotosFallidas = 0;

      // Uno detrás de otro, no en paralelo: si uno falla, el resto del lote
      // se sigue intentando igualmente, en vez de perderlo todo por un
      // artículo con un dato incorrecto.
      for (const linea of lote) {
        try {
          const { numero, id } = await crearExpediente({
            articuloId: linea.articulo.id,
            proveedorId,
            ubicacionId,
            cantidad: linea.cantidad,
            motivo: motivoFinal,
            origenRotura,
            procedenciaId: origenRotura === "TIENDA" ? procedenciaId : undefined,
            numeroEmpleadoEntrega,
            nombreEmpleadoEntrega,
            numeroTraspaso,
            fechaCompra: fechaCompra || undefined,
            importeEstimado: linea.costeLiquido,
            descripcion: descripcionMotivo || undefined,
            observaciones: observaciones || undefined,
          });
          creados.push({ numero, id, descripcion: linea.articulo.descripcion });

          // La petición ya está creada en este punto: si falla la subida de
          // alguna foto, se avisa aparte en vez de dar la sensación de que
          // la petición entera ha fallado (no ha fallado, solo la foto).
          for (const foto of fotos) {
            try {
              const fd = new FormData();
              fd.set("expedienteId", id);
              fd.set("tipo", "FOTO");
              fd.set("archivo", foto);
              await subirDocumentoExpediente(fd);
            } catch {
              fotosFallidas += 1;
            }
          }
        } catch (err) {
          fallidos.push({
            descripcion: linea.articulo.descripcion,
            error: err instanceof Error ? err.message : "No se pudo guardar.",
          });
        }
      }

      if (creados.length > 0) {
        toast.success(
          creados.length === 1 ? `Petición ${creados[0].numero} creada` : `${creados.length} peticiones creadas`,
          { description: "Pasa(n) a Pendiente de Compras." }
        );
      }
      if (fallidos.length > 0) {
        toast.error(
          fallidos.length === 1
            ? `No se pudo crear la petición de "${fallidos[0].descripcion}": ${fallidos[0].error}`
            : `${fallidos.length} peticiones no se pudieron crear.`
        );
      }
      if (fotosFallidas > 0) {
        toast.warning(
          fotosFallidas === 1
            ? "No se pudo subir 1 foto, pero la(s) petición(es) se creó(aron) correctamente."
            : `No se pudieron subir ${fotosFallidas} fotos, pero la(s) petición(es) se creó(aron) correctamente.`
        );
      }
      setResultado({ creados, fallidos });
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo guardar la petición. Inténtalo de nuevo."
      );
    } finally {
      setEnviando(false);
    }
  }

  if (resultado) {
    const { creados, fallidos } = resultado;
    const esLote = lote.length > 1;
    return (
      <Card className="mx-auto w-full max-w-lg">
        <CardContent className="flex flex-col items-center gap-5 py-8 text-center">
          <div
            className={cn(
              "flex size-16 items-center justify-center rounded-full",
              fallidos.length > 0 ? "bg-amber-100 text-amber-700" : "bg-primary/10 text-primary"
            )}
          >
            <Check className="size-8" />
          </div>
          <div>
            <h2 className="text-lg font-semibold">
              {guardadaSinConexion
                ? esLote
                  ? `${lote.length} peticiones guardadas en este dispositivo`
                  : "Petición guardada en este dispositivo"
                : esLote
                  ? `${creados.length} de ${lote.length} peticiones creadas`
                  : creados.length === 1
                    ? `Petición ${creados[0].numero} creada`
                    : "No se pudo crear la petición"}
            </h2>
            <p className="text-muted-foreground text-sm">
              {guardadaSinConexion
                ? "Se enviará(n) sola(s) en cuanto haya conexión. No hace falta hacer nada más."
                : "Pasa(n) a Pendiente de Compras."}
            </p>
          </div>

          {!guardadaSinConexion && fallidos.length > 0 && (
            <div className="w-full rounded-md border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
              <p className="font-medium">No se pudieron crear:</p>
              <ul className="mt-1 list-inside list-disc">
                {fallidos.map((f, i) => (
                  <li key={i}>
                    {f.descripcion} — {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex w-full flex-col gap-2">
            {!guardadaSinConexion && creados.length === 1 && (
              <Button
                size="lg"
                className="w-full"
                onClick={() => window.open(direccion(RUTAS.resguardo(creados[0].id)), "_blank", "noopener")}
              >
                <Printer /> Imprimir resguardo
              </Button>
            )}
            <Button size="lg" variant="outline" className="w-full" onClick={limpiarFormulario}>
              <Plus /> Añadir otra petición
            </Button>
            {!guardadaSinConexion && creados.length > 0 && (
              <Button size="lg" variant="ghost" className="w-full" asChild>
                <Link href={RUTAS.etiquetas} target="_blank" rel="noopener">
                  <Tag /> Terminar e imprimir etiquetas por proveedor
                </Link>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mx-auto w-full max-w-lg">
      <CardContent className="flex flex-col gap-5">
        {/* Progreso */}
        <div className="flex items-center gap-1.5">
          {TITULOS_PASO.map((_, i) => (
            <div
              key={i}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                i <= paso ? "bg-primary" : "bg-muted"
              )}
            />
          ))}
        </div>

        <div className="flex items-center gap-2">
          {paso > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => irA(paso - 1)}
              aria-label="Atrás"
            >
              <ArrowLeft />
            </Button>
          )}
          <h2 className="text-lg font-semibold">{TITULOS_PASO[paso]}</h2>
        </div>

        {/* Paso 0: origen, en un único paso -- un botón por cada tienda dada de alta más los orígenes fijos. */}
        {paso === 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {ORIGENES_FIJOS.map(({ valor, icono: Icono }) => (
              <button
                key={valor}
                type="button"
                onClick={() => {
                  setOrigenRotura(valor);
                  setProcedenciaId("");
                  irA(1);
                }}
                className="border-input hover:border-primary/50 hover:bg-accent flex flex-col items-center gap-3 rounded-xl border-2 p-6 text-center transition-colors"
              >
                <Icono className="size-9" strokeWidth={1.5} />
                <span className="text-base font-semibold">{ORIGEN_ROTURA_LABEL[valor]}</span>
              </button>
            ))}
            {ubicacionesOrigen.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setOrigenRotura("TIENDA");
                  setProcedenciaId(u.id);
                  irA(1);
                }}
                className="border-input hover:border-primary/50 hover:bg-accent flex flex-col items-center gap-3 rounded-xl border-2 p-6 text-center transition-colors"
              >
                <Store className="size-9" strokeWidth={1.5} />
                <span className="text-base font-semibold">{u.nombre}</span>
              </button>
            ))}
          </div>
        )}

        {/* Paso 1: artículo(s) */}
        {paso === 1 && (
          <div className="flex flex-col gap-3">
            {lote.length > 0 && (
              <div className="border-input flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">
                    Lista ({lote.length} artículo{lote.length > 1 ? "s" : ""}) · {proveedorNombre}
                  </p>
                </div>
                <div className="flex flex-col divide-y">
                  {lote.map((linea) => (
                    <div key={linea.localId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <div className="flex flex-col">
                        <span className="font-medium">{linea.articulo.descripcion}</span>
                        <span className="text-muted-foreground text-xs">
                          Cantidad: {linea.cantidad}
                          {linea.costeLiquido != null && ` · ${formatoImporte.format(linea.costeLiquido)}/ud`}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-destructive size-8 shrink-0"
                        onClick={() => quitarDeLote(linea.localId)}
                        aria-label="Quitar de la lista"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button size="lg" className="w-full" onClick={() => irA(3)}>
                  Continuar con {lote.length} artículo{lote.length > 1 ? "s" : ""}
                </Button>
              </div>
            )}

            <div className="relative">
              <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
              <Input
                autoFocus
                placeholder="Código interno, referencia, descripción, marca…"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="h-12 pl-9 text-base"
              />
            </div>
            {lote.length > 0 && (
              <p className="text-muted-foreground -mt-1 text-xs">
                Busca y añade otro artículo del mismo proveedor ({proveedorNombre}), o pulsa Continuar
                arriba si ya está todo.
              </p>
            )}
            <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
              {cargandoResultados && (
                <p className="text-muted-foreground flex items-center justify-center gap-2 py-6 text-center text-sm">
                  <Loader2 className="size-4 animate-spin" /> Buscando…
                </p>
              )}
              {!cargandoResultados && resultados.length === 0 && (
                <p className="text-muted-foreground py-6 text-center text-sm">
                  {articulosIniciales.length === 0
                    ? "No hay artículos dados de alta todavía. Pide a Compras que los añada."
                    : "Sin resultados."}
                </p>
              )}
              {!cargandoResultados &&
                resultados.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => {
                      setArticulo(a);
                      if (!proveedorFijado) {
                        setProveedorId(a.proveedorId);
                        setProveedorNombre(a.proveedorNombre);
                      }
                      setCosteLiquidoTexto(a.costeUltimo != null ? String(a.costeUltimo) : "");
                      setDuplicados([]);
                      irA(2);
                    }}
                    className="border-input hover:border-primary/50 hover:bg-accent flex items-center justify-between rounded-lg border p-4 text-left transition-colors"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="text-muted-foreground flex flex-wrap gap-x-3 font-mono text-xs">
                        <span>Cód. interno: {a.codigoInterno || "—"}</span>
                        <span>Ref. compra: {a.referencia}</span>
                      </div>
                      <span className="font-semibold">{a.descripcion}</span>
                      <div className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
                        {a.marca && <span>Marca: {a.marca}</span>}
                        <span>{a.proveedorNombre}</span>
                      </div>
                    </div>
                    <ChevronRight className="text-muted-foreground size-5 shrink-0" />
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Paso 2: cantidad */}
        {paso === 2 && articulo && (
          <div className="flex flex-col items-center gap-6 py-4">
            <div className="text-center">
              <p className="text-muted-foreground font-mono text-xs">
                Cód. interno: {articulo.codigoInterno || "—"} · Ref. compra: {articulo.referencia}
              </p>
              <p className="font-semibold">{articulo.descripcion}</p>
              {articulo.marca && (
                <p className="text-muted-foreground text-xs">Marca: {articulo.marca}</p>
              )}
            </div>
            <div className="flex w-full flex-col gap-1.5">
              <Label>Proveedor</Label>
              {proveedorFijado ? (
                <>
                  <div className="border-input bg-muted/40 flex h-10 items-center rounded-md border px-3 text-sm font-medium">
                    {proveedorNombre}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    Fijado por el resto de artículos de esta lista: todos van al mismo proveedor. Si este
                    artículo es de otro proveedor, termina esta lista y da de alta una petición aparte.
                  </p>
                </>
              ) : (
                <>
                  <ProveedorPicker
                    proveedores={proveedores}
                    proveedorIdSeleccionado={proveedorId}
                    onSeleccionar={(id, nombre) => {
                      setProveedorId(id);
                      setProveedorNombre(nombre);
                    }}
                  />
                  <p className="text-muted-foreground text-xs">
                    Por defecto el proveedor habitual del artículo. Cámbialo si esta unidad se compró a
                    otro. Si vas a añadir más artículos a esta misma lista, irán todos a este proveedor.
                  </p>
                </>
              )}
            </div>
            <div className="flex items-center gap-4">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-14 shrink-0 rounded-full"
                onClick={() => setCantidadTexto(String(cantidad - 1))}
              >
                <Minus className="size-6" />
              </Button>
              <Input
                value={cantidadTexto}
                onChange={(e) => setCantidadTexto(e.target.value.replace(/[^0-9]/g, ""))}
                onFocus={(e) => e.target.select()}
                onBlur={() => setCantidadTexto(String(cantidad))}
                inputMode="numeric"
                pattern="[0-9]*"
                aria-label="Cantidad"
                className="h-20 w-32 border-2 text-center text-5xl font-bold tabular-nums"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-14 shrink-0 rounded-full"
                onClick={() => setCantidadTexto(String(cantidad + 1))}
              >
                <Plus className="size-6" />
              </Button>
            </div>
            <div className="flex w-full flex-col gap-1.5">
              <Label htmlFor="costeLiquido">Coste líquido (opcional)</Label>
              <Input
                id="costeLiquido"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={costeLiquidoTexto}
                onChange={(e) => setCosteLiquidoTexto(e.target.value)}
                className="h-12 text-base"
              />
            </div>
            {duplicados.length > 0 && (
              <div className="flex w-full items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">Posible petición duplicada</p>
                  <p className="text-xs">
                    Ya hay {duplicados.length} petición(es) de este artículo en esta ubicación en
                    las últimas 72h (ej. {duplicados[0].numero}). Puedes continuar si es correcto.
                  </p>
                </div>
              </div>
            )}
            <Button size="lg" className="w-full" onClick={anadirALote}>
              <Plus /> Añadir a la lista
            </Button>
          </div>
        )}

        {/* Paso 3: motivo */}
        {paso === 3 && (
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[...MOTIVOS_RAPIDOS, "Otro"].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMotivo(m)}
                  className={cn(
                    "rounded-lg border-2 p-4 text-left text-sm font-medium transition-colors",
                    motivo === m
                      ? "border-primary bg-accent"
                      : "border-input hover:border-primary/50 hover:bg-accent"
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
            {motivo === "Otro" && (
              <div className="flex flex-col gap-2">
                <Input
                  autoFocus
                  placeholder="Describe el motivo…"
                  value={motivoLibre}
                  onChange={(e) => setMotivoLibre(e.target.value)}
                  className="h-12 text-base"
                />
                <Button size="lg" disabled={!motivoLibre} onClick={() => irA(4)}>
                  Continuar
                </Button>
              </div>
            )}
            {motivo && motivo !== "Otro" && (
              <div className="flex flex-col gap-2">
                <Label htmlFor="descripcionMotivo">Describe el desperfecto (opcional)</Label>
                <Textarea
                  id="descripcionMotivo"
                  autoFocus
                  rows={3}
                  placeholder="Detalles adicionales: qué parte, cómo se ve, etc."
                  value={descripcionMotivo}
                  onChange={(e) => setDescripcionMotivo(e.target.value)}
                />
                <Button size="lg" onClick={() => irA(4)}>
                  Continuar
                </Button>
              </div>
            )}
          </div>
        )}

        {/* Paso 4: detalles finales */}
        {paso === 4 && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="numeroTraspaso">Número de traspaso *</Label>
              <Input
                id="numeroTraspaso"
                autoFocus
                value={numeroTraspaso}
                onChange={(e) => setNumeroTraspaso(e.target.value)}
                className="h-12 text-base"
              />
            </div>
            <p className="text-muted-foreground -mt-2 text-xs">
              Número del traspaso de almacén asociado a esta devolución. Imprescindible para completar
              el proceso.
            </p>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fechaCompra">Fecha de compra (opcional)</Label>
              <Input
                id="fechaCompra"
                type="date"
                value={fechaCompra}
                onChange={(e) => setFechaCompra(e.target.value)}
                max={new Date().toISOString().slice(0, 10)}
                className="h-12 text-base"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label>Empleado que entrega *</Label>
              <EmpleadoPicker
                empleados={empleados}
                numeroSeleccionado={numeroEmpleadoEntrega}
                onSeleccionar={(numero, nombre) => {
                  setNumeroEmpleadoEntrega(numero);
                  setNombreEmpleadoEntrega(nombre);
                }}
              />
            </div>
            <p className="text-muted-foreground -mt-2 text-xs">
              Empleado que entrega físicamente la mercancía rota. Si no aparece en la lista, pide a
              Administración que lo dé de alta.
            </p>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fotos">Fotografías (opcional)</Label>
              <label
                htmlFor="fotos"
                className={cn(
                  "border-input hover:bg-accent flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed p-5 text-sm",
                  comprimiendoFotos && "pointer-events-none opacity-60"
                )}
              >
                {comprimiendoFotos ? (
                  <Loader2 className="size-5 animate-spin" />
                ) : (
                  <Camera className="size-5" />
                )}
                {comprimiendoFotos
                  ? "Procesando foto(s)…"
                  : fotos.length > 0
                    ? `${fotos.length} foto(s) seleccionadas`
                    : "Hacer foto o adjuntar"}
              </label>
              <input
                id="fotos"
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                disabled={comprimiendoFotos}
                className="hidden"
                onChange={async (e) => {
                  const seleccionadas = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  if (seleccionadas.length === 0) return;
                  setComprimiendoFotos(true);
                  try {
                    const comprimidas = await Promise.all(seleccionadas.map((f) => comprimirImagen(f)));
                    setFotos((prev) => [...prev, ...comprimidas]);
                  } finally {
                    setComprimiendoFotos(false);
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="observaciones">Observaciones (opcional)</Label>
              <Textarea
                id="observaciones"
                rows={2}
                value={observaciones}
                onChange={(e) => setObservaciones(e.target.value)}
              />
            </div>

            <Button
              size="lg"
              disabled={!numeroEmpleadoEntrega || !nombreEmpleadoEntrega || !numeroTraspaso}
              onClick={() => irA(5)}
            >
              Revisar y confirmar
            </Button>
          </div>
        )}

        {/* Paso 5: confirmar */}
        {paso === 5 && lote.length > 0 && origenRotura && (
          <div className="flex flex-col gap-4">
            <div className="divide-border bg-muted/40 flex flex-col divide-y rounded-lg border text-sm">
              <Fila etiqueta="Ubicación" valor={ubicacionNombre} />
              <Fila etiqueta="Solicitante" valor={nombreSolicitante} />
              <Fila etiqueta="Origen" valor={ORIGEN_ROTURA_LABEL[origenRotura]} />
              {procedencia && <Fila etiqueta="Procedencia" valor={procedencia.nombre} />}
              <Fila etiqueta="Proveedor" valor={proveedorNombre} />
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">
                {lote.length} artículo{lote.length > 1 ? "s" : ""}
              </p>
              <div className="divide-border bg-muted/40 flex flex-col divide-y rounded-lg border text-sm">
                {lote.map((linea) => (
                  <div key={linea.localId} className="flex items-center justify-between gap-4 px-4 py-2.5">
                    <div className="flex flex-col">
                      <span className="font-medium">{linea.articulo.descripcion}</span>
                      <span className="text-muted-foreground font-mono text-xs">
                        Cód. interno: {linea.articulo.codigoInterno || "—"} · Ref.:{" "}
                        {linea.articulo.referencia}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-medium">×{linea.cantidad}</span>
                      {linea.costeLiquido != null && (
                        <p className="text-muted-foreground text-xs">
                          {formatoImporte.format(linea.costeLiquido)}/ud
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="divide-border bg-muted/40 flex flex-col divide-y rounded-lg border text-sm">
              <Fila etiqueta="Motivo" valor={motivoFinal} />
              {descripcionMotivo && (
                <Fila etiqueta="Detalle del desperfecto" valor={descripcionMotivo} />
              )}
              <Fila
                etiqueta="Empleado que entrega"
                valor={`${numeroEmpleadoEntrega} · ${nombreEmpleadoEntrega}`}
              />
              <Fila etiqueta="Número de traspaso" valor={numeroTraspaso} />
              {fechaCompra && (
                <Fila
                  etiqueta="Fecha de compra"
                  valor={new Date(fechaCompra + "T00:00:00").toLocaleDateString("es-ES")}
                />
              )}
              {fotos.length > 0 && <Fila etiqueta="Fotos" valor={`${fotos.length} adjunta(s)`} />}
            </div>

            <Button size="lg" className="w-full" disabled={enviando} onClick={confirmar}>
              {enviando ? <Loader2 className="animate-spin" /> : <Check />}
              {lote.length > 1 ? `Confirmar ${lote.length} peticiones de abono` : "Confirmar petición de abono"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EmpleadoPicker({
  empleados,
  numeroSeleccionado,
  onSeleccionar,
}: {
  empleados: Empleado[];
  numeroSeleccionado: string;
  onSeleccionar: (numero: string, nombre: string) => void;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const seleccionado = empleados.find((e) => e.numeroEmpleado === numeroSeleccionado);

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={abierto}
          className="h-12 justify-between text-base font-normal"
        >
          {seleccionado ? (
            <span>
              {seleccionado.numeroEmpleado} · {seleccionado.nombre}
            </span>
          ) : (
            <span className="text-muted-foreground">Buscar empleado…</span>
          )}
          <ChevronsUpDown className="text-muted-foreground size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Número o nombre del empleado…" />
          <CommandList>
            <CommandEmpty>
              {empleados.length === 0
                ? "No hay empleados dados de alta. Pide a Administración que los añada."
                : "Sin resultados."}
            </CommandEmpty>
            <CommandGroup>
              {empleados.map((e) => (
                <CommandItem
                  key={e.id}
                  value={`${e.numeroEmpleado} ${e.nombre}`}
                  onSelect={() => {
                    onSeleccionar(e.numeroEmpleado, e.nombre);
                    setAbierto(false);
                  }}
                >
                  <span className="text-muted-foreground font-mono text-xs">{e.numeroEmpleado}</span>
                  <span>{e.nombre}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}


function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5">
      <span className="text-muted-foreground">{etiqueta}</span>
      <span className="font-medium">{valor}</span>
    </div>
  );
}
