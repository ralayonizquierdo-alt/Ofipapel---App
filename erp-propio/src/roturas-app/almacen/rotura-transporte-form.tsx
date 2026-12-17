
import * as React from "react";
import Link, { RUTAS } from "../nav";
import { toast } from "sonner";
import {
  Camera,
  Check,
  ChevronRight,
  ImagePlus,
  Loader2,
  Minus,
  Plus,
  Search,
  Send,
  Tag,
  Trash2,
  TriangleAlert,
  Truck,
  X,
} from "lucide-react";

import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { ProveedorPicker } from "../proveedor-picker";
import { cn } from "../lib/utils";
import { comprimirImagen } from "../lib/comprimir-imagen";
import type { Articulo, Proveedor } from "../dominio/tipos";
import {
  buscarArticulos,
  crearRoturaTransporte,
  crearSobrante,
  enviarParteRoturaTransporte,
  subirDocumentoExpediente,
} from "../datos";

interface Props {
  /** Primeros artículos activos, para la vista inicial del buscador antes de escribir. */
  articulosIniciales: Articulo[];
  proveedores: Proveedor[];
  /** Parte de FALTA: artículos facturados que no han llegado. Sin traspaso al 06 y sin fotos obligatorias. */
  falta?: boolean;
  /** UNIDADES DE MÁS: han llegado más de las facturadas. No se reclama ni se traspasa: solo se avisa a Compras por correo. */
  sobra?: boolean;
}

/** El PDF de reclamación incrusta como mucho 3 fotos por artículo (ver MAX_FOTOS_POR_EXPEDIENTE). */
const MAX_FOTOS_POR_ARTICULO = 3;

const MOTIVOS_RAPIDOS = ["Caja aplastada", "Producto roto", "Mojado / manchado", "Embalaje abierto"];
const MOTIVOS_FALTA = ["No ha llegado", "Ha llegado menos cantidad", "Caja incompleta"];
const MOTIVO_SOBRA = "Ha venido de más";

interface FotoLinea {
  localId: string;
  archivo: File;
  previewUrl: string;
}

interface Linea {
  localId: string;
  articulo: Articulo;
  cantidadTexto: string;
  motivo: string;
  fotos: FotoLinea[];
}

interface Resultado {
  roturaTransporteId: string;
  proveedorNombre: string;
  numeros: string[];
  parteEnviado: boolean;
}

function cantidadDe(linea: Linea): number {
  return Math.max(1, parseInt(linea.cantidadTexto, 10) || 1);
}

/** "1.234,56" o "1234.56" → 1234.56; undefined si está vacío; NaN si no es un número. */
function parsearImporte(texto: string): number | undefined {
  const limpio = texto.trim().replace(/\s|€/g, "");
  if (!limpio) return undefined;
  const normalizado = limpio.includes(",") ? limpio.replace(/\./g, "").replace(",", ".") : limpio;
  return Number(normalizado);
}

/**
 * Parte de rotura de transporte: un pedido de proveedor ha llegado con
 * mercancía dañada por la agencia. Un único formulario para toda la
 * entrega (datos del pedido y la factura una sola vez, y debajo los
 * artículos dañados con su cantidad, motivo y fotos). Al enviarlo se crean
 * las peticiones directamente en reclamación y a Compras le llega el parte
 * por correo, listo para reenviar al proveedor.
 */
export function RoturaTransporteForm({ articulosIniciales, proveedores, falta: esFalta = false, sobra = false }: Props) {
  // Las unidades de más se rellenan como una falta (sin traspaso, sin fotos obligatorias); cambian los textos y el envío.
  const falta = esFalta || sobra;
  const motivosRapidos = falta ? MOTIVOS_FALTA : MOTIVOS_RAPIDOS;
  const [roturaTransporteId, setRoturaTransporteId] = React.useState(() => crypto.randomUUID());
  const [proveedorId, setProveedorId] = React.useState("");
  const [proveedorNombre, setProveedorNombre] = React.useState("");
  const [numeroPedido, setNumeroPedido] = React.useState("");
  const [numeroFactura, setNumeroFactura] = React.useState("");
  const [importeFacturaTexto, setImporteFacturaTexto] = React.useState("");
  const [numeroTraspaso, setNumeroTraspaso] = React.useState("");
  const [observaciones, setObservaciones] = React.useState("");
  const [lineas, setLineas] = React.useState<Linea[]>([]);
  const [buscadorAbierto, setBuscadorAbierto] = React.useState(false);
  const [intentado, setIntentado] = React.useState(false);
  const [progreso, setProgreso] = React.useState<string | null>(null);
  const [resultado, setResultado] = React.useState<Resultado | null>(null);
  const [reenviandoParte, setReenviandoParte] = React.useState(false);

  // Fotos ya subidas en un intento anterior de este mismo parte: si la red
  // falla a mitad y se vuelve a pulsar "Enviar", no se suben dos veces.
  const fotosSubidas = React.useRef(new Set<string>());
  // Para liberar las vistas previas al desmontar sin depender del estado.
  const lineasRef = React.useRef<Linea[]>([]);
  React.useEffect(() => {
    lineasRef.current = lineas;
  }, [lineas]);
  React.useEffect(
    () => () => {
      for (const linea of lineasRef.current) {
        for (const foto of linea.fotos) URL.revokeObjectURL(foto.previewUrl);
      }
    },
    []
  );

  const enviando = progreso !== null;
  const importeFactura = parsearImporte(importeFacturaTexto);
  const importeInvalido = importeFactura !== undefined && (!Number.isFinite(importeFactura) || importeFactura < 0);

  const faltaCabecera =
    !proveedorId || !numeroPedido.trim() || !numeroFactura.trim() || (!falta && !numeroTraspaso.trim()) || importeInvalido;
  const lineasIncompletas = lineas.filter((l) => !l.motivo.trim() || (!falta && l.fotos.length === 0));
  const listo = !faltaCabecera && lineas.length > 0 && lineasIncompletas.length === 0;

  function actualizarLinea(localId: string, cambios: Partial<Linea>) {
    setLineas((prev) => prev.map((l) => (l.localId === localId ? { ...l, ...cambios } : l)));
  }

  function anadirArticulo(articulo: Articulo) {
    if (lineas.some((l) => l.articulo.id === articulo.id)) {
      toast.info("Ese artículo ya está en la lista: súbele la cantidad ahí.");
      return;
    }
    if (!proveedorId) {
      setProveedorId(articulo.proveedorId);
      setProveedorNombre(articulo.proveedorNombre);
    }
    setLineas((prev) => [
      ...prev,
      { localId: crypto.randomUUID(), articulo, cantidadTexto: "1", motivo: sobra ? MOTIVO_SOBRA : falta ? MOTIVOS_FALTA[0] : "", fotos: [] },
    ]);
    setBuscadorAbierto(false);
  }

  function quitarLinea(localId: string) {
    setLineas((prev) => {
      const linea = prev.find((l) => l.localId === localId);
      linea?.fotos.forEach((f) => URL.revokeObjectURL(f.previewUrl));
      return prev.filter((l) => l.localId !== localId);
    });
  }

  async function anadirFotos(localId: string, archivos: FileList | null) {
    const seleccionados = Array.from(archivos ?? []).filter((a) => a.type.startsWith("image/"));
    if (seleccionados.length === 0) return;
    const linea = lineas.find((l) => l.localId === localId);
    if (!linea) return;

    const hueco = MAX_FOTOS_POR_ARTICULO - linea.fotos.length;
    if (seleccionados.length > hueco) {
      toast.info(`Máximo ${MAX_FOTOS_POR_ARTICULO} fotos por artículo.`);
    }
    const comprimidas = await Promise.all(seleccionados.slice(0, hueco).map((f) => comprimirImagen(f)));
    const nuevas: FotoLinea[] = comprimidas.map((archivo) => ({
      localId: crypto.randomUUID(),
      archivo,
      previewUrl: URL.createObjectURL(archivo),
    }));
    setLineas((prev) =>
      prev.map((l) =>
        l.localId === localId ? { ...l, fotos: [...l.fotos, ...nuevas].slice(0, MAX_FOTOS_POR_ARTICULO) } : l
      )
    );
  }

  function quitarFoto(localId: string, fotoId: string) {
    setLineas((prev) =>
      prev.map((l) => {
        if (l.localId !== localId) return l;
        l.fotos.filter((f) => f.localId === fotoId).forEach((f) => URL.revokeObjectURL(f.previewUrl));
        return { ...l, fotos: l.fotos.filter((f) => f.localId !== fotoId) };
      })
    );
  }

  function reiniciar() {
    for (const linea of lineas) for (const foto of linea.fotos) URL.revokeObjectURL(foto.previewUrl);
    fotosSubidas.current = new Set();
    setRoturaTransporteId(crypto.randomUUID());
    setProveedorId("");
    setProveedorNombre("");
    setNumeroPedido("");
    setNumeroFactura("");
    setImporteFacturaTexto("");
    setNumeroTraspaso("");
    setObservaciones("");
    setLineas([]);
    setIntentado(false);
    setResultado(null);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function enviar() {
    setIntentado(true);
    if (!listo) {
      toast.error(
        lineas.length === 0
          ? sobra
            ? "Añade al menos un artículo que ha venido de más."
            : falta
            ? "Añade al menos un artículo que no ha llegado."
            : "Añade al menos un artículo dañado."
          : faltaCabecera
            ? "Faltan datos de la entrega."
            : falta
              ? "Cada artículo necesita un motivo."
              : "Cada artículo necesita motivo y al menos una foto."
      );
      return;
    }

    try {
      if (sobra) {
        setProgreso("Avisando a Compras…");
        const r = await crearSobrante({
          parte: roturaTransporteId,
          proveedorId,
          numeroPedidoGeminis: numeroPedido.trim(),
          numeroFacturaProveedor: numeroFactura.trim(),
          observaciones: observaciones.trim() || undefined,
          lineas: lineas.map((l) => ({ articuloId: l.articulo.id, cantidad: cantidadDe(l) })),
        });
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        setResultado({ roturaTransporteId, proveedorNombre, numeros: lineas.map((l) => l.articulo.id), parteEnviado: r.enviado });
        if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setProgreso(falta ? "Registrando la falta…" : "Registrando la rotura…");
      const res = await crearRoturaTransporte({
        roturaTransporteId,
        proveedorId,
        numeroPedidoGeminis: numeroPedido.trim(),
        numeroFacturaProveedor: numeroFactura.trim(),
        importeFacturaTotal: importeFactura,
        numeroTraspaso: falta ? "" : numeroTraspaso.trim(),
        tipo: falta ? "FALTA" : undefined,
        observaciones: observaciones.trim() || undefined,
        lineas: lineas.map((l) => ({
          articuloId: l.articulo.id,
          cantidad: cantidadDe(l),
          motivo: l.motivo.trim(),
        })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }

      const expedientePorArticulo = new Map(res.expedientes.map((e) => [e.articuloId, e.id]));
      const totalFotos = lineas.reduce((suma, l) => suma + l.fotos.length, 0);
      let hechas = 0;
      let fotosFallidas = 0;

      for (const linea of lineas) {
        const expedienteId = expedientePorArticulo.get(linea.articulo.id);
        for (const foto of linea.fotos) {
          hechas += 1;
          setProgreso(`Subiendo fotos (${hechas} de ${totalFotos})…`);
          if (!expedienteId) {
            fotosFallidas += 1;
            continue;
          }
          if (fotosSubidas.current.has(foto.localId)) continue;
          try {
            const fd = new FormData();
            fd.set("expedienteId", expedienteId);
            fd.set("tipo", "FOTO");
            fd.set("archivo", foto.archivo);
            await subirDocumentoExpediente(fd);
            fotosSubidas.current.add(foto.localId);
          } catch {
            fotosFallidas += 1;
          }
        }
      }

      // Si se ha quedado alguna foto por el camino se para aquí, antes de
      // mandar el parte: el PDF que recibe el proveedor debe llevarlas
      // todas. Volver a pulsar "Enviar" solo sube las que faltan.
      if (fotosFallidas > 0) {
        toast.error(
          `No se ${fotosFallidas === 1 ? "pudo subir 1 foto" : `pudieron subir ${fotosFallidas} fotos`}. ` +
            "Comprueba la conexión y pulsa Enviar otra vez: no se duplica nada."
        );
        return;
      }

      setProgreso("Enviando el parte a Compras…");
      const parte = await enviarParteRoturaTransporte(roturaTransporteId);
      if (!parte.ok) toast.warning(parte.error);

      setResultado({
        roturaTransporteId,
        proveedorNombre,
        numeros: res.expedientes.map((e) => e.numero).sort(),
        parteEnviado: parte.ok,
      });
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      toast.error("No se pudo enviar. Comprueba la conexión y pulsa Enviar otra vez: no se duplica nada.");
    } finally {
      setProgreso(null);
    }
  }

  async function reenviarParte() {
    if (!resultado) return;
    setReenviandoParte(true);
    try {
      if (sobra) {
        const r = await crearSobrante({ parte: resultado.roturaTransporteId, proveedorId, numeroPedidoGeminis: numeroPedido.trim(), numeroFacturaProveedor: numeroFactura.trim(), lineas: [] });
        if (!r.ok || !r.enviado) {
          toast.error(r.ok ? "El correo sigue sin salir: falta poner el correo de avisos de Compras en Administración." : r.error);
          return;
        }
        setResultado({ ...resultado, parteEnviado: true });
        toast.success("Aviso enviado al correo de Compras.");
        return;
      }
      const parte = await enviarParteRoturaTransporte(resultado.roturaTransporteId);
      if (!parte.ok) {
        toast.error(parte.error);
        return;
      }
      setResultado({ ...resultado, parteEnviado: true });
      toast.success(parte.avisado ? "Parte enviado al correo de Compras." : "Parte guardado: Compras lo ve en Gestión de Roturas.");
    } catch {
      toast.error("No se pudo enviar el parte. Inténtalo de nuevo.");
    } finally {
      setReenviandoParte(false);
    }
  }

  if (resultado) {
    return (
      <Card className="mx-auto w-full max-w-lg">
        <CardContent className="flex flex-col items-center gap-5 py-8 text-center">
          <div
            className={cn(
              "flex size-16 items-center justify-center rounded-full",
              resultado.parteEnviado ? "bg-primary/10 text-primary" : "bg-amber-100 text-amber-700"
            )}
          >
            {resultado.parteEnviado ? <Check className="size-8" /> : <TriangleAlert className="size-8" />}
          </div>
          <div>
            <h2 className="text-lg font-semibold">
              {sobra
                ? resultado.parteEnviado
                  ? "Unidades de más avisadas a Compras"
                  : "Unidades de más apuntadas"
                : falta
                ? resultado.parteEnviado
                  ? "Falta de artículos enviada a Compras"
                  : "Falta registrada"
                : resultado.parteEnviado
                  ? "Rotura de transporte enviada a Compras"
                  : "Rotura registrada"}
            </h2>
            <p className="text-muted-foreground text-sm">
              {resultado.proveedorNombre} · {resultado.numeros.length} artículo
              {resultado.numeros.length > 1 ? "s" : ""}
              {!sobra && ` (${resultado.numeros[0]}${resultado.numeros.length > 1 ? ` a ${resultado.numeros[resultado.numeros.length - 1]}` : ""})`}
            </p>
            <p className="text-muted-foreground mt-1 text-sm">
              {sobra
                ? resultado.parteEnviado
                  ? "Compras ha recibido el correo para ponerlas como bonificación en la liquidación. No hay que reclamar ni traspasar nada."
                  : "Están apuntadas, pero el correo a Compras no ha salido: avisa a Compras."
                : resultado.parteEnviado
                ? falta
                  ? "Compras ya tiene el parte para reclamar al proveedor lo que no ha llegado. No hace falta hacer nada más."
                  : "Compras ya tiene el parte con las fotos para reclamar al proveedor. No hace falta hacer nada más."
                : "Las peticiones están creadas y Compras ya las ve, pero el correo con el parte no ha salido."}
            </p>
          </div>

          <div className="flex w-full flex-col gap-2">
            {!resultado.parteEnviado && (
              <Button size="lg" className="w-full" onClick={reenviarParte} disabled={reenviandoParte}>
                {reenviandoParte ? <Loader2 className="animate-spin" /> : <Send />} Reintentar el envío del parte
              </Button>
            )}
            {!falta && (
              <Button size="lg" variant={resultado.parteEnviado ? "default" : "outline"} className="w-full" asChild>
                <Link href={`${RUTAS.etiquetas}?transporte=${resultado.roturaTransporteId}`} target="_blank" rel="noopener">
                  <Tag /> Imprimir etiquetas de estos artículos
                </Link>
              </Button>
            )}
            <Button size="lg" variant="outline" className="w-full" onClick={reiniciar}>
              <Plus /> {sobra ? "Apuntar otras unidades de más" : falta ? "Registrar otra falta de artículos" : "Registrar otra rotura de transporte"}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div className="border-primary/20 bg-primary/5 flex gap-3 rounded-lg border p-3 text-sm">
        <Truck className="text-primary mt-0.5 size-5 shrink-0" />
        {sobra ? (
          <p className="text-muted-foreground">
            Para artículos de los que han llegado <span className="text-foreground font-medium">más unidades de las que vienen en la factura</span>.
            Apunta aquí las que sobran: a Compras le llega un correo para ponerlas como bonificación en la liquidación.
            No hay que reclamar nada, ni hacer traspaso, ni etiquetas.
          </p>
        ) : falta ? (
          <p className="text-muted-foreground">
            Para artículos que <span className="text-foreground font-medium">vienen en la factura del proveedor pero no han llegado</span>{" "}
            (o han llegado menos unidades). Rellena este parte con lo que falta: le llega a Compras para reclamarlo.
            No hay que hacer traspaso ni etiquetas; la foto del albarán es opcional.
          </p>
        ) : (
          <p className="text-muted-foreground">
            Para pedidos de proveedor que llegan <span className="text-foreground font-medium">dañados por el transporte</span>.
            Recepciona el pedido entero en Géminis, haz <span className="text-foreground font-medium">un solo traspaso al Almacén 6</span>{" "}
            con todo lo dañado y rellena este parte: le llega a Compras con las fotos para reclamarlo.
          </p>
        )}
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <h2 className="font-semibold">1. Datos de la entrega</h2>

          <div className="flex flex-col gap-1.5">
            <Label>Proveedor *</Label>
            {lineas.length > 0 && proveedorId ? (
              <div className="border-input bg-muted/40 flex min-h-10 items-center rounded-md border px-3 text-sm font-medium">
                {proveedorNombre}
              </div>
            ) : (
              <ProveedorPicker
                proveedores={proveedores}
                proveedorIdSeleccionado={proveedorId}
                onSeleccionar={(id, nombre) => {
                  setProveedorId(id);
                  setProveedorNombre(nombre);
                }}
                className="w-full"
              />
            )}
            {intentado && !proveedorId && <p className="text-destructive text-xs">Elige el proveedor.</p>}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo
              id="rt-pedido"
              etiqueta="Nº de pedido de Géminis *"
              valor={numeroPedido}
              onCambiar={setNumeroPedido}
              error={intentado && !numeroPedido.trim()}
              inputMode="numeric"
            />
            <Campo
              id="rt-factura"
              etiqueta="Nº de factura del proveedor *"
              valor={numeroFactura}
              onCambiar={setNumeroFactura}
              error={intentado && !numeroFactura.trim()}
            />
            <Campo
              id="rt-importe"
              etiqueta="Importe total de la factura (€)"
              valor={importeFacturaTexto}
              onCambiar={setImporteFacturaTexto}
              error={importeInvalido}
              inputMode="decimal"
              placeholder="0,00"
            />
            {!falta && <Campo
              id="rt-traspaso"
              etiqueta="Nº de traspaso al Almacén 6 *"
              valor={numeroTraspaso}
              onCambiar={setNumeroTraspaso}
              error={intentado && !numeroTraspaso.trim()}
              inputMode="numeric"
            />}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">2. {sobra ? "Artículos que han venido de más" : falta ? "Artículos que faltan" : "Artículos dañados"}{lineas.length > 0 ? ` (${lineas.length})` : ""}</h2>
          </div>

          {lineas.length === 0 && (
            <p className="text-muted-foreground text-sm">
              {sobra
                ? "Añade cada artículo con las unidades que han llegado de más."
                : falta
                ? "Añade cada artículo que falta con las unidades que no han llegado."
                : "Añade cada artículo dañado con su cantidad, el motivo y al menos una foto."}
            </p>
          )}

          {lineas.map((linea, indice) => {
            const sinMotivo = intentado && !linea.motivo.trim();
            const sinFoto = !falta && intentado && linea.fotos.length === 0;
            return (
              <div key={linea.localId} className="border-input flex flex-col gap-3 rounded-lg border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-muted-foreground font-mono text-xs">
                      {indice + 1}. Ref. {linea.articulo.referencia} · Cód. {linea.articulo.codigoInterno || "—"}
                    </span>
                    <span className="font-semibold">{linea.articulo.descripcion}</span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive size-9 shrink-0"
                    onClick={() => quitarLinea(linea.localId)}
                    disabled={enviando}
                    aria-label={`Quitar ${linea.articulo.descripcion}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>

                <div className="flex items-center gap-3">
                  <Label htmlFor={`rt-cantidad-${linea.localId}`} className="w-20 shrink-0">
                    Cantidad
                  </Label>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-10"
                      onClick={() =>
                        actualizarLinea(linea.localId, { cantidadTexto: String(Math.max(1, cantidadDe(linea) - 1)) })
                      }
                      aria-label="Una unidad menos"
                    >
                      <Minus className="size-4" />
                    </Button>
                    <Input
                      id={`rt-cantidad-${linea.localId}`}
                      inputMode="numeric"
                      value={linea.cantidadTexto}
                      onChange={(e) =>
                        actualizarLinea(linea.localId, { cantidadTexto: e.target.value.replace(/\D/g, "") })
                      }
                      onBlur={() => actualizarLinea(linea.localId, { cantidadTexto: String(cantidadDe(linea)) })}
                      className="h-10 w-20 text-center text-base font-semibold"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="size-10"
                      onClick={() => actualizarLinea(linea.localId, { cantidadTexto: String(cantidadDe(linea) + 1) })}
                      aria-label="Una unidad más"
                    >
                      <Plus className="size-4" />
                    </Button>
                  </div>
                </div>

                {!sobra && <div className="flex flex-col gap-2">
                  <Label htmlFor={`rt-motivo-${linea.localId}`}>Motivo *</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {motivosRapidos.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => actualizarLinea(linea.localId, { motivo: m })}
                        className={cn(
                          "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                          linea.motivo === m
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input hover:bg-accent"
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <Input
                    id={`rt-motivo-${linea.localId}`}
                    value={linea.motivo}
                    onChange={(e) => actualizarLinea(linea.localId, { motivo: e.target.value })}
                    placeholder="O escribe el motivo"
                    aria-invalid={sinMotivo}
                    className="h-10"
                  />
                  {sinMotivo && <p className="text-destructive text-xs">Indica el motivo.</p>}
                </div>}

                {!sobra && <div className="flex flex-col gap-2">
                  <Label>
                    {falta ? "Fotos (opcional)" : "Fotos *"} <span className="text-muted-foreground font-normal">(hasta {MAX_FOTOS_POR_ARTICULO})</span>
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    {linea.fotos.map((foto) => (
                      <div key={foto.localId} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:) de una foto aún sin subir. */}
                        <img
                          src={foto.previewUrl}
                          alt="Foto de la mercancía dañada"
                          className="border-input size-20 rounded-md border object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => quitarFoto(linea.localId, foto.localId)}
                          disabled={enviando}
                          className="bg-background text-foreground absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full border shadow-sm"
                          aria-label="Quitar foto"
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                    {linea.fotos.length < MAX_FOTOS_POR_ARTICULO && (
                      <>
                        <label
                          className={cn(
                            "hover:bg-accent flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-xs font-medium",
                            sinFoto ? "border-destructive text-destructive" : "border-input"
                          )}
                        >
                          <Camera className="size-5" />
                          Cámara
                          <input
                            type="file"
                            accept="image/*"
                            capture="environment"
                            className="sr-only"
                            onChange={(e) => {
                              void anadirFotos(linea.localId, e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                        <label className="border-input hover:bg-accent text-muted-foreground flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed text-xs font-medium">
                          <ImagePlus className="size-5" />
                          Galería
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="sr-only"
                            onChange={(e) => {
                              void anadirFotos(linea.localId, e.target.files);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </>
                    )}
                  </div>
                  {sinFoto && <p className="text-destructive text-xs">Haz al menos una foto de este artículo.</p>}
                </div>}
              </div>
            );
          })}

          <Button
            type="button"
            variant={lineas.length === 0 ? "default" : "outline"}
            size="lg"
            className="w-full"
            onClick={() => setBuscadorAbierto(true)}
            disabled={enviando}
          >
            <Plus /> {lineas.length === 0 ? (sobra ? "Añadir artículo que ha venido de más" : falta ? "Añadir artículo que falta" : "Añadir artículo dañado") : "Añadir otro artículo"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="rt-observaciones">Observaciones (opcional)</Label>
            <Textarea
              id="rt-observaciones"
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              placeholder={
                sobra
                  ? "Lo que ayude a Compras: si venía en otra caja, si el albarán lo indicaba…"
                  : falta
                  ? "Nº de bultos recibidos, si el albarán lo marcaba como entregado, si el proveedor avisó de que iba en otro envío…"
                  : "Agencia de transporte, nº de bultos, si se anotó la incidencia en el albarán del transportista…"
              }
              rows={3}
            />
          </div>
          <Button size="lg" className="w-full" onClick={enviar} disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : <Send />}
            {progreso ?? "Enviar a Compras"}
          </Button>
        </CardContent>
      </Card>

      <BuscadorArticulos
        abierto={buscadorAbierto}
        onCerrar={() => setBuscadorAbierto(false)}
        articulosIniciales={articulosIniciales}
        proveedorId={proveedorId}
        proveedorNombre={proveedorNombre}
        onElegir={anadirArticulo}
      />
    </div>
  );
}

function Campo({
  id,
  etiqueta,
  valor,
  onCambiar,
  error,
  inputMode,
  placeholder,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  onCambiar: (valor: string) => void;
  error?: boolean;
  inputMode?: "numeric" | "decimal";
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      <Input
        id={id}
        value={valor}
        onChange={(e) => onCambiar(e.target.value)}
        inputMode={inputMode}
        placeholder={placeholder}
        aria-invalid={error || undefined}
        autoComplete="off"
        className="h-11 text-base"
      />
    </div>
  );
}

/**
 * Buscador de artículos en un diálogo. Mismo criterio que la Petición de
 * Abono: el catálogo (~16k filas) nunca baja entero al cliente; sin texto
 * se enseña la primera página y al escribir se busca en el servidor con
 * debounce. Los artículos del proveedor ya elegido salen primero.
 */
function BuscadorArticulos({
  abierto,
  onCerrar,
  articulosIniciales,
  proveedorId,
  proveedorNombre,
  onElegir,
}: {
  abierto: boolean;
  onCerrar: () => void;
  articulosIniciales: Articulo[];
  proveedorId: string;
  proveedorNombre: string;
  onElegir: (articulo: Articulo) => void;
}) {
  const [busqueda, setBusqueda] = React.useState("");
  const [encontrados, setEncontrados] = React.useState<Articulo[] | null>(null);
  const [buscando, setBuscando] = React.useState(false);
  const busquedaValida = busqueda.trim().length >= 2;

  React.useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) return;
    let cancelado = false;
    const temporizador = setTimeout(() => {
      setBuscando(true);
      buscarArticulos(q)
        .then((res) => {
          if (!cancelado) setEncontrados(res);
        })
        .catch(() => {
          if (!cancelado) setEncontrados([]);
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, 350);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [busqueda]);

  const base = busquedaValida ? (encontrados ?? []) : articulosIniciales;
  const resultados = proveedorId
    ? [...base].sort((a, b) => Number(b.proveedorId === proveedorId) - Number(a.proveedorId === proveedorId))
    : base;
  const cargando = busquedaValida && (buscando || encontrados === null);

  return (
    <Dialog
      open={abierto}
      onOpenChange={(v) => {
        if (!v) {
          onCerrar();
          setBusqueda("");
          setEncontrados(null);
        }
      }}
    >
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Añadir artículo dañado</DialogTitle>
          <DialogDescription>
            Busca por referencia, código interno, descripción o marca
            {proveedorNombre ? `. Los de ${proveedorNombre} salen primero.` : "."}
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <Input
            autoFocus
            placeholder="Referencia, código, descripción…"
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setEncontrados(null);
            }}
            className="h-12 pl-9 text-base"
          />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {cargando && (
            <p className="text-muted-foreground flex items-center justify-center gap-2 py-6 text-sm">
              <Loader2 className="size-4 animate-spin" /> Buscando…
            </p>
          )}
          {!cargando && resultados.length === 0 && (
            <p className="text-muted-foreground py-6 text-center text-sm">
              Sin resultados. Si el artículo es nuevo y aún no está en el catálogo, pide a Compras que lo dé de alta.
            </p>
          )}
          {!cargando &&
            resultados.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => {
                  onElegir(a);
                  setBusqueda("");
                  setEncontrados(null);
                }}
                className="border-input hover:border-primary/50 hover:bg-accent flex items-center justify-between gap-2 rounded-lg border p-3 text-left transition-colors"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-muted-foreground font-mono text-xs">
                    Ref. {a.referencia} · Cód. {a.codigoInterno || "—"}
                  </span>
                  <span className="font-semibold">{a.descripcion}</span>
                  <span className="text-muted-foreground text-xs">{a.proveedorNombre}</span>
                </div>
                <ChevronRight className="text-muted-foreground size-5 shrink-0" />
              </button>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
