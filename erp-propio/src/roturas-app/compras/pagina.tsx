import { listarExpedientesRecientes, listarProveedores, useCarga, usePerfil } from "../datos";
import { Cargando } from "../cargando";
import { ESTADO_INFO } from "../dominio/estados";
import type { EstadoExpediente } from "../dominio/tipos";
import { ComprasPanel } from "./compras-panel";

// Estados en los que ya se puede cuadrar la respuesta del proveedor contra
// su factura real (ver confirmarDocumentoProveedor en acciones-expedientes):
// incluye SEPARADO_PROVEEDOR porque el abono puede llegar después de que el
// proveedor ya se haya llevado físicamente el artículo.
const ESTADOS_PENDIENTES_DE_ABONO: EstadoExpediente[] = ["ABONO_PROVEEDOR", "PENDIENTE", "SEPARADO_PROVEEDOR"];

export default function ComprasPage() {
  const { perfil } = usePerfil();
  const carga = useCarga(() => Promise.all([listarExpedientesRecientes(), listarProveedores()]));
  if (!carga.datos || !perfil) return <Cargando error={carga.error} />;
  const [expedientes, proveedores] = carga.datos;
  const proveedoresActivos = proveedores.filter((p) => p.activo);

  const pendientes = expedientes.filter((e) => e.estadoActual === "PENDIENTE_COMPRAS");
  const reclamar = expedientes.filter((e) => e.estadoActual === "ABONO_PROVEEDOR");
  const pendientesAbono = expedientes.filter((e) => ESTADOS_PENDIENTES_DE_ABONO.includes(e.estadoActual));
  // Lotes con algún artículo de abono: solo esos generan un aviso (compra
  // negativa contra el Almacén 6). Un lote 100% compensación con género ya
  // quedó resuelto con el traspaso de almacén y no hay nada más que
  // registrar, así que no aparece aquí.
  const lotesConAbono = new Set(
    expedientes.filter((e) => e.loteAbonoId && e.tipoCuadre === "ABONO").map((e) => e.loteAbonoId!)
  );
  const lotesAbono = expedientes.filter((e) => e.loteAbonoId && lotesConAbono.has(e.loteAbonoId));
  const seguimiento = expedientes.filter(
    (e) =>
      e.estadoActual !== "PENDIENTE_COMPRAS" &&
      e.estadoActual !== "ABONO_PROVEEDOR" &&
      !ESTADO_INFO[e.estadoActual].terminal
  );

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Gestión de Roturas</h1>
      <ComprasPanel
        pendientes={pendientes}
        reclamar={reclamar}
        pendientesAbono={pendientesAbono}
        lotesAbono={lotesAbono}
        seguimiento={seguimiento}
        rol={perfil.rol}
        proveedores={proveedoresActivos}
      />
    </div>
  );
}
