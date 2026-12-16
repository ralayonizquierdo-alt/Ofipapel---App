// «Modo sin conexión» de la Petición de Abono: el mismo asistente, pero con el catálogo guardado en
// el dispositivo y dejando las peticiones en una cola que se envía sola al volver la red.

import * as React from "react";
import { toast } from "sonner";
import { CloudOff, Loader2, RefreshCw, WifiOff } from "lucide-react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { UBICACIONES_ORIGEN, UBICACION_ALMACEN, emitirRefresco, usePerfil } from "../datos";
import Link, { RUTAS } from "../nav";
import {
  colaAnadir,
  colaListar,
  leerCatalogo,
  refrescarCatalogoSiHaceFalta,
  sincronizarPendientes,
  type CatalogoLocal,
  type PeticionPendiente,
} from "../offline/bd";
import { PeticionAbonoForm, type DatosPeticionOffline } from "./peticion-abono-form";

/**
 * Sin pantalla propia: al entrar en Petición de Abono con conexión, pone al día el catálogo guardado
 * para el modo sin conexión y envía lo que hubiera quedado pendiente de otra vez.
 */
export function SincronizadorFondo() {
  React.useEffect(() => {
    if (!navigator.onLine) return;
    void refrescarCatalogoSiHaceFalta();
    sincronizarPendientes()
      .then((res) => {
        if (res.sincronizadas > 0) {
          toast.success(
            res.sincronizadas === 1
              ? "1 petición guardada sin conexión se ha enviado"
              : `${res.sincronizadas} peticiones guardadas sin conexión se han enviado`
          );
          emitirRefresco();
        }
        if (res.fallidas > 0) toast.error("Hay peticiones guardadas sin conexión que no se han podido enviar. Míralas en «Modo sin conexión».");
      })
      .catch(() => {});
  }, []);
  return null;
}

export default function AlmacenSinConexionPage() {
  const { perfil } = usePerfil();
  const [catalogo, setCatalogo] = React.useState<CatalogoLocal | "cargando" | "vacio">("cargando");
  const [pendientes, setPendientes] = React.useState<PeticionPendiente[]>([]);
  const [sincronizando, setSincronizando] = React.useState(false);
  const [enLinea, setEnLinea] = React.useState(navigator.onLine);

  const cargarCatalogo = React.useCallback(async () => {
    try {
      const c = await leerCatalogo();
      setCatalogo(c && c.articulos.length ? c : "vacio");
    } catch {
      setCatalogo("vacio");
    }
  }, []);

  const cargarPendientes = React.useCallback(async () => {
    try {
      setPendientes((await colaListar()).reverse());
    } catch {
      setPendientes([]);
    }
  }, []);

  const sincronizar = React.useCallback(async () => {
    setSincronizando(true);
    try {
      const res = await sincronizarPendientes();
      if (res.sincronizadas > 0) {
        toast.success(res.sincronizadas === 1 ? "1 petición enviada" : `${res.sincronizadas} peticiones enviadas`);
        emitirRefresco();
      }
      if (res.fallidas > 0) {
        toast.error(res.fallidas === 1 ? "1 petición no se ha podido enviar: mira el error en la lista" : `${res.fallidas} peticiones no se han podido enviar: mira el error en la lista`);
      }
    } catch {
      toast.error("No se pudo sincronizar. Se reintentará más tarde.");
    } finally {
      setSincronizando(false);
      void cargarPendientes();
    }
  }, [cargarPendientes]);

  React.useEffect(() => {
    void (async () => {
      await refrescarCatalogoSiHaceFalta();
      await cargarCatalogo();
      await cargarPendientes();
      if (navigator.onLine) await sincronizar();
    })();

    async function alRecuperarConexion() {
      setEnLinea(true);
      await refrescarCatalogoSiHaceFalta();
      await cargarCatalogo();
      await sincronizar();
    }
    function alPerderConexion() {
      setEnLinea(false);
    }
    window.addEventListener("online", alRecuperarConexion);
    window.addEventListener("offline", alPerderConexion);
    return () => {
      window.removeEventListener("online", alRecuperarConexion);
      window.removeEventListener("offline", alPerderConexion);
    };
  }, [cargarCatalogo, cargarPendientes, sincronizar]);

  async function guardarOffline(datos: DatosPeticionOffline) {
    await colaAnadir({
      datos: {
        // Una sola clave por petición: si un envío se corta a medias, el reintento manda la misma y
        // el servidor no crea el expediente dos veces.
        claveIdempotencia: crypto.randomUUID(),
        articuloId: datos.articulo.id,
        proveedorId: datos.proveedorId,
        ubicacionId: datos.ubicacionId,
        cantidad: datos.cantidad,
        motivo: datos.motivo,
        origenRotura: datos.origenRotura,
        procedenciaId: datos.procedenciaId,
        numeroEmpleadoEntrega: datos.numeroEmpleadoEntrega,
        nombreEmpleadoEntrega: datos.nombreEmpleadoEntrega,
        numeroTraspaso: datos.numeroTraspaso,
        fechaCompra: datos.fechaCompra,
        descripcion: datos.descripcion,
        observaciones: datos.observaciones,
        importeEstimado: datos.importeEstimado,
      },
      articuloDescripcion: datos.articulo.descripcion,
      articuloCodigoInterno: datos.articulo.codigoInterno,
      proveedorNombre: datos.proveedorNombre,
      fotos: datos.fotos,
      creadoLocalEn: new Date().toISOString(),
      estado: "pendiente",
    });
    await cargarPendientes();
    // Si en realidad hay red, que no se quede esperando.
    if (navigator.onLine) void sincronizar();
  }

  const cabecera = (
    <div className="flex items-center justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Petición de Abono · Sin conexión</h1>
        <p className="text-muted-foreground text-sm">Se guarda en este dispositivo y se envía sola al volver la red.</p>
      </div>
      <Link href={RUTAS.almacen} className="text-primary text-sm hover:underline">
        Volver
      </Link>
    </div>
  );

  if (catalogo === "cargando") {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="animate-spin" />
      </div>
    );
  }

  if (catalogo === "vacio") {
    return (
      <div className="mx-auto flex max-w-lg flex-col gap-4">
        {cabecera}
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
            <CloudOff className="text-muted-foreground size-10" />
            <h2 className="text-lg font-semibold">Aún no hay nada guardado para trabajar sin conexión</h2>
            <p className="text-muted-foreground text-sm">
              Abre «Petición de Abono» con conexión al menos una vez en este dispositivo: así se guarda todo lo necesario
              (artículos, proveedores…) para poder usarlo luego sin red.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      {cabecera}
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {!enLinea && (
            <Badge variant="outline" className="border-amber-500 text-amber-600">
              <WifiOff className="size-3" /> Sin conexión
            </Badge>
          )}
          {pendientes.length > 0 && <Badge variant="secondary">{pendientes.length} pendiente(s) de enviar</Badge>}
        </div>
        {pendientes.length > 0 && (
          <Button size="sm" variant="outline" disabled={!enLinea || sincronizando} onClick={sincronizar}>
            {sincronizando ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Sincronizar ahora
          </Button>
        )}
      </div>

      <PeticionAbonoForm
        modoOffline
        onGuardarOffline={guardarOffline}
        articulosIniciales={catalogo.articulos}
        ubicacionId={UBICACION_ALMACEN.id}
        ubicacionNombre={UBICACION_ALMACEN.nombre}
        ubicacionesOrigen={UBICACIONES_ORIGEN}
        empleados={catalogo.empleados}
        proveedores={catalogo.proveedores}
        nombreSolicitante={perfil?.nombre ?? ""}
      />

      {pendientes.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-2 py-4">
            <h3 className="text-sm font-semibold">Pendientes de enviar</h3>
            {pendientes.map((p) => (
              <div key={p.localId} className="flex items-center justify-between gap-2 text-sm">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{p.articuloDescripcion}</span>
                  <span className="text-muted-foreground text-xs">
                    {p.articuloCodigoInterno || "—"} · {p.proveedorNombre}
                  </span>
                  {p.estado === "error" && <span className="text-destructive text-xs">{p.errorMensaje}</span>}
                </div>
                {p.estado === "error" ? (
                  <Badge variant="destructive">Error</Badge>
                ) : p.estado === "sincronizando" && sincronizando ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Badge variant="outline">Pendiente</Badge>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
