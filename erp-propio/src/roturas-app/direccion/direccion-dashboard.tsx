
import type { ElementType } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Boxes, Clock, Gift, PackageSearch, Wallet, WalletCards } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { ESTADO_INFO } from "../dominio/estados";
import type { EstadoExpediente } from "../dominio/tipos";

export interface DatosMes {
  clave: string;
  etiqueta: string;
  roturas: number;
}

export interface DatosProveedor {
  proveedor: string;
  roturas: number;
  importeEstimado: number;
}

interface Props {
  totalExpedientes: number;
  pendientesDecision: number;
  enSeguimiento: number;
  importeAbonado: number;
  /** Artículos de abono sin coste registrado en el catálogo, no sumados en importeAbonado. */
  abonadosSinCoste: number;
  importeCompensado: number;
  /** Artículos de compensación con género sin coste registrado, no sumados en importeCompensado. */
  compensadosSinCoste: number;
  importePendiente: number;
  porEstado: Record<EstadoExpediente, number>;
  rankingProveedores: DatosProveedor[];
  porMes: DatosMes[];
}

const formatoImporte = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });

export function DireccionDashboard({
  totalExpedientes,
  pendientesDecision,
  enSeguimiento,
  importeAbonado,
  abonadosSinCoste,
  importeCompensado,
  compensadosSinCoste,
  importePendiente,
  porEstado,
  rankingProveedores,
  porMes,
}: Props) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Kpi icono={Boxes} etiqueta="Total roturas" valor={String(totalExpedientes)} />
        <Kpi icono={Clock} etiqueta="Pendientes de decisión" valor={String(pendientesDecision)} />
        <Kpi icono={PackageSearch} etiqueta="En seguimiento" valor={String(enSeguimiento)} />
        <Kpi
          icono={Wallet}
          etiqueta="Importe abonado"
          valor={formatoImporte.format(importeAbonado)}
          nota={abonadosSinCoste > 0 ? `+${abonadosSinCoste} sin coste registrado` : undefined}
        />
        <Kpi
          icono={Gift}
          etiqueta="Importe compensado"
          valor={formatoImporte.format(importeCompensado)}
          nota={compensadosSinCoste > 0 ? `+${compensadosSinCoste} sin coste registrado` : undefined}
        />
        <Kpi
          icono={WalletCards}
          etiqueta="Importe pendiente est."
          valor={formatoImporte.format(importePendiente)}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Roturas por mes</CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porMes}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} className="stroke-border" />
                <XAxis dataKey="etiqueta" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} width={28} />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="roturas" name="Roturas" fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Desglose por estado</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {(Object.keys(ESTADO_INFO) as EstadoExpediente[]).map((estado) => (
              <div key={estado} className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: `var(${ESTADO_INFO[estado].colorVar})` }}
                  />
                  {ESTADO_INFO[estado].label}
                </span>
                <span className="font-medium tabular-nums">{porEstado[estado]}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Ranking de proveedores</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {rankingProveedores.length === 0 ? (
            <p className="text-muted-foreground px-6 pb-6 text-sm">Todavía no hay roturas registradas.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Proveedor</TableHead>
                  <TableHead className="text-right">Nº roturas</TableHead>
                  <TableHead className="text-right">Importe estimado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rankingProveedores.map((p) => (
                  <TableRow key={p.proveedor}>
                    <TableCell className="font-medium">{p.proveedor}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.roturas}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatoImporte.format(p.importeEstimado)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Kpi({
  icono: Icono,
  etiqueta,
  valor,
  nota,
}: {
  icono: ElementType;
  etiqueta: string;
  valor: string;
  nota?: string;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-1.5">
        <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <Icono className="size-3.5" />
          {etiqueta}
        </span>
        <span className="text-xl font-semibold tabular-nums">{valor}</span>
        {nota && <span className="text-muted-foreground text-xs">{nota}</span>}
      </CardContent>
    </Card>
  );
}
