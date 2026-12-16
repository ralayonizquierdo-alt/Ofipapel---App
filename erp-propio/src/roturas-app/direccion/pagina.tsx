import * as React from "react";
import { listarExpedientesRecientes, useCarga } from "../datos";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { Cargando } from "../cargando";
import { ESTADO_INFO } from "../dominio/estados";
import type { EstadoExpediente } from "../dominio/tipos";
import { DireccionDashboard, type DatosMes, type DatosProveedor } from "./direccion-dashboard";

const MESES_HISTORIAL = 6;

/**
 * importeEstimado es el precio por unidad (ver el "€/ud" en la Petición de
 * Abono), no el total de la línea -- hay que multiplicarlo por la cantidad.
 */
function importeTotal(e: { cantidad: number; importeEstimado?: number | null }): number {
  return e.importeEstimado != null ? e.cantidad * e.importeEstimado : 0;
}

export default function DireccionPage() {
  const carga = useCarga(listarExpedientesRecientes);
  // Roturas (hay género dañado) y faltas (género que no llegó) se miran por separado: son problemas distintos.
  const [ver, setVer] = React.useState<"roturas" | "faltas" | "todo">("roturas");
  if (!carga.datos) return <Cargando error={carga.error} />;
  const numFaltas = carga.datos.filter((e) => e.origenRotura === "FALTA").length;
  const expedientes = carga.datos.filter((e) =>
    ver === "todo" ? true : ver === "faltas" ? e.origenRotura === "FALTA" : e.origenRotura !== "FALTA"
  );

  const totalExpedientes = expedientes.length;
  const pendientesDecision = expedientes.filter((e) => e.estadoActual === "PENDIENTE_COMPRAS").length;
  const enSeguimiento = expedientes.filter(
    (e) => e.estadoActual !== "PENDIENTE_COMPRAS" && !ESTADO_INFO[e.estadoActual].terminal
  ).length;
  // Abonado = todo lo que se cuadró con un abono del proveedor, esté donde esté
  // ahora (Abonado·Destruir, Abonado, o ya Destruido después). Antes solo
  // contaba el estado ABONADO, que casi no se usa, y salía siempre 0 €.
  const expedientesAbonados = expedientes.filter(
    (e) =>
      e.tipoCuadre === "ABONO" ||
      e.estadoActual === "ABONADO" ||
      e.estadoActual === "ABONADO_DESTRUIR"
  );
  const importeAbonado = expedientesAbonados.reduce((acc, e) => acc + importeTotal(e), 0);
  // El importe depende de que el artículo tenga coste registrado en el
  // catálogo (ver confirmarAbonoYDestruir/costeUltimo): si no lo tiene, su
  // importeEstimado queda null y la suma de arriba lo cuenta como 0 €, no
  // porque de verdad no valiera nada. Se avisa aparte en vez de ocultarlo.
  const abonadosSinCoste = expedientesAbonados.filter((e) => e.importeEstimado == null).length;
  // Valor de lo compensado con género (mercancía de reemplazo sin cargo):
  // no es dinero recuperado como el abono, pero sí valor de roturas resuelto.
  const expedientesCompensados = expedientes.filter(
    (e) => e.tipoCuadre === "COMPENSACION_GENERO" || e.estadoActual === "COMPENSADO_DESTRUIR"
  );
  const importeCompensado = expedientesCompensados.reduce((acc, e) => acc + importeTotal(e), 0);
  const compensadosSinCoste = expedientesCompensados.filter((e) => e.importeEstimado == null).length;
  const importePendiente = expedientes
    .filter((e) => !ESTADO_INFO[e.estadoActual].terminal)
    .reduce((acc, e) => acc + importeTotal(e), 0);

  const porEstado: Record<EstadoExpediente, number> = Object.fromEntries(
    (Object.keys(ESTADO_INFO) as EstadoExpediente[]).map((estado) => [estado, 0])
  ) as Record<EstadoExpediente, number>;
  for (const e of expedientes) porEstado[e.estadoActual]++;

  const proveedoresMap = new Map<string, DatosProveedor>();
  for (const e of expedientes) {
    const actual = proveedoresMap.get(e.proveedorNombre) ?? {
      proveedor: e.proveedorNombre,
      roturas: 0,
      importeEstimado: 0,
    };
    actual.roturas += 1;
    actual.importeEstimado += importeTotal(e);
    proveedoresMap.set(e.proveedorNombre, actual);
  }
  const rankingProveedores = Array.from(proveedoresMap.values())
    .sort((a, b) => b.roturas - a.roturas)
    .slice(0, 10);

  const ahora = new Date();
  const formatoMes = new Intl.DateTimeFormat("es-ES", { month: "short", year: "2-digit" });
  const porMes: DatosMes[] = [];
  for (let i = MESES_HISTORIAL - 1; i >= 0; i--) {
    const fecha = new Date(ahora.getFullYear(), ahora.getMonth() - i, 1);
    const clave = `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, "0")}`;
    const roturas = expedientes.filter((e) => {
      const f = new Date(e.fechaCreacion);
      return f.getFullYear() === fecha.getFullYear() && f.getMonth() === fecha.getMonth();
    }).length;
    porMes.push({ clave, etiqueta: formatoMes.format(fecha), roturas });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Control y Análisis</h1>
        <Tabs value={ver} onValueChange={(v) => setVer(v as typeof ver)}>
          <TabsList>
            <TabsTrigger value="roturas">Roturas</TabsTrigger>
            <TabsTrigger value="faltas">Faltas de artículos ({numFaltas})</TabsTrigger>
            <TabsTrigger value="todo">Todo junto</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <DireccionDashboard
        totalExpedientes={totalExpedientes}
        pendientesDecision={pendientesDecision}
        enSeguimiento={enSeguimiento}
        importeAbonado={importeAbonado}
        abonadosSinCoste={abonadosSinCoste}
        importeCompensado={importeCompensado}
        compensadosSinCoste={compensadosSinCoste}
        importePendiente={importePendiente}
        porEstado={porEstado}
        rankingProveedores={rankingProveedores}
        porMes={porMes}
      />
    </div>
  );
}
