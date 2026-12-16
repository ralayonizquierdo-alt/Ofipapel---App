// Administración del gestor. En la app original aquí se daban de alta usuarios, ubicaciones,
// proveedores, artículos y empleados. En el ERP esos datos ya tienen su sitio (y los artículos y
// proveedores vienen de GeminisWin), así que aquí se CONSULTAN y se dice dónde se cambia cada cosa:
// tenerlos en dos sitios es como se descuadran.

import * as React from "react";
import { toast } from "sonner";
import { Check, Loader2, Minus, Search } from "lucide-react";

import { usePermisos } from "../../lib/PermisosContext";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Cargando } from "../cargando";
import {
  buscarArticulos,
  correoAvisosCompras,
  guardarCorreoAvisosCompras,
  listarEmpleadosActivos,
  listarProveedores,
  listarUsuariosGestor,
  UBICACIONES_ORIGEN,
  UBICACION_ALMACEN,
  useCarga,
} from "../datos";
import type { Articulo } from "../dominio/tipos";

function Nota({ children }: { children: React.ReactNode }) {
  return <p className="text-muted-foreground bg-muted/50 rounded-md border px-3 py-2 text-xs">{children}</p>;
}

const Marca = ({ si }: { si: boolean }) =>
  si ? <Check className="text-primary mx-auto size-4" aria-label="Sí" /> : <Minus className="text-muted-foreground/50 mx-auto size-4" aria-label="No" />;

export default function AdminPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Administración</h1>
      <AvisosCompras />
      <Tabs defaultValue="usuarios">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="usuarios">Usuarios</TabsTrigger>
          <TabsTrigger value="ubicaciones">Ubicaciones</TabsTrigger>
          <TabsTrigger value="proveedores">Proveedores</TabsTrigger>
          <TabsTrigger value="articulos">Artículos</TabsTrigger>
          <TabsTrigger value="empleados">Empleados</TabsTrigger>
        </TabsList>
        <TabsContent value="usuarios">
          <UsuariosTab />
        </TabsContent>
        <TabsContent value="ubicaciones">
          <UbicacionesTab />
        </TabsContent>
        <TabsContent value="proveedores">
          <ProveedoresTab />
        </TabsContent>
        <TabsContent value="articulos">
          <ArticulosTab />
        </TabsContent>
        <TabsContent value="empleados">
          <EmpleadosTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ------------------------------------------------------------------ Correo de avisos a Compras

function AvisosCompras() {
  const { realAdmin } = usePermisos();
  const [valor, setValor] = React.useState<string | null>(null);
  const [guardando, setGuardando] = React.useState(false);

  React.useEffect(() => {
    correoAvisosCompras()
      .then(setValor)
      .catch(() => setValor(""));
  }, []);

  async function guardar() {
    const limpio = (valor ?? "").trim();
    const mal = limpio
      .split(/[;,]/)
      .map((c) => c.trim())
      .filter(Boolean)
      .find((c) => !/^[^@\s;,]+@[^@\s;,]+\.[^@\s;,]+$/.test(c));
    if (mal) {
      toast.error(`«${mal}» no es un correo válido.`);
      return;
    }
    setGuardando(true);
    try {
      await guardarCorreoAvisosCompras(limpio);
      toast.success(limpio ? "Guardado. Los avisos llegarán a ese correo." : "Guardado. No se enviarán avisos por correo.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se ha podido guardar.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-2 py-4">
        <Label htmlFor="correo-avisos">Correo que recibe los avisos de Compras</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="correo-avisos"
            type="text"
            inputMode="email"
            autoComplete="off"
            placeholder={valor === null ? "Cargando…" : "Sin correo: no se envían avisos"}
            value={valor ?? ""}
            disabled={valor === null || !realAdmin}
            onChange={(e) => setValor(e.target.value)}
          />
          {realAdmin && (
            <Button onClick={guardar} disabled={guardando || valor === null}>
              {guardando && <Loader2 className="animate-spin" />}
              Guardar
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          Llega un correo cuando Almacén registra una rotura de transporte (con el parte y las fotos) y cuando se cuadra un documento de
          proveedor con abonos (para acordarse de registrarlo en GeminisWin). Varios correos, separados por punto y coma. Sale del buzón de
          Compras del ERP. {realAdmin ? "" : "Solo un administrador puede cambiarlo."}
        </p>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ Pestañas

function UsuariosTab() {
  const carga = useCarga(listarUsuariosGestor);
  if (!carga.datos) return <Cargando error={carga.error} />;
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Nota>
        Entra al gestor quien tiene marcado alguno de sus tres permisos en su grupo de acceso. Se cambia en el ERP: Archivo → Empleados
        (para el grupo de cada persona) y Archivo → Grupos de acceso (para lo que puede hacer cada grupo). Quien tiene «Gestiona» y
        «Destruye» a la vez entra como Gerencia y lo ve todo.
      </Nota>
      <div className="bg-card overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Grupo de acceso</TableHead>
              <TableHead className="text-center">Pide abonos</TableHead>
              <TableHead className="text-center">Gestiona (Compras)</TableHead>
              <TableHead className="text-center">Destruye</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {carga.datos.map((u) => (
              <TableRow key={u.codigo}>
                <TableCell className="tabular-nums">{u.codigo}</TableCell>
                <TableCell className="font-medium">
                  {u.nombre} {u.administrador && <Badge variant="secondary">Administrador</Badge>}
                </TableCell>
                <TableCell>{u.grupo ?? "—"}</TableCell>
                <TableCell>
                  <Marca si={u.pide} />
                </TableCell>
                <TableCell>
                  <Marca si={u.gestiona} />
                </TableCell>
                <TableCell>
                  <Marca si={u.destruye} />
                </TableCell>
              </TableRow>
            ))}
            {carga.datos.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground py-6 text-center">
                  Nadie tiene acceso todavía.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function UbicacionesTab() {
  const filas = [UBICACION_ALMACEN, ...UBICACIONES_ORIGEN];
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Nota>
        Todas las roturas se tramitan en el almacén de Ofipapel (04), vengan de donde vengan. Las tiendas son las de siempre; si se abre
        o se cierra alguna hay que pedirlo a Informática, porque también cambia en GeminisWin.
      </Nota>
      <div className="bg-card overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Tipo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.nombre}</TableCell>
                <TableCell>{u.tipo === "ALMACEN" ? "Almacén (tramita las roturas)" : "Tienda (origen de la rotura)"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function ProveedoresTab() {
  const carga = useCarga(listarProveedores);
  const [texto, setTexto] = React.useState("");
  if (!carga.datos) return <Cargando error={carga.error} />;
  const q = texto.trim().toLowerCase();
  const filtrados = carga.datos.filter((p) => !q || p.nombre.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
  const visibles = filtrados.slice(0, 100);
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Nota>
        Los proveedores vienen de GeminisWin. El correo al que se envían las reclamaciones se pone en el ERP: ficha del proveedor →
        Correos → uso «devoluciones» (si no hay, se usa el correo general de la ficha).
      </Nota>
      <div className="relative max-w-sm">
        <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
        <Input className="pl-8" placeholder="Buscar por nombre o código" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar proveedor" />
      </div>
      <div className="bg-card overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Código</TableHead>
              <TableHead>Nombre</TableHead>
              <TableHead>Correo general</TableHead>
              <TableHead>Estado</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibles.map((p) => (
              <TableRow key={p.id}>
                <TableCell className="tabular-nums">{p.id}</TableCell>
                <TableCell className="font-medium">{p.nombre}</TableCell>
                <TableCell>{p.email || "—"}</TableCell>
                <TableCell>{p.activo ? <Badge variant="outline">Activo</Badge> : <Badge variant="secondary">De baja</Badge>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">
        {filtrados.length > visibles.length ? `Se ven ${visibles.length} de ${filtrados.length}: escribe para afinar.` : `${filtrados.length} proveedor(es).`}
      </p>
    </div>
  );
}

function ArticulosTab() {
  const [texto, setTexto] = React.useState("");
  const [resultados, setResultados] = React.useState<Articulo[] | null>(null);
  const [buscando, setBuscando] = React.useState(false);

  React.useEffect(() => {
    const q = texto.trim();
    if (q.length < 2) {
      setResultados(null);
      return;
    }
    let cancelado = false;
    const t = setTimeout(() => {
      setBuscando(true);
      buscarArticulos(q)
        .then((r) => !cancelado && setResultados(r))
        .catch(() => !cancelado && setResultados([]))
        .finally(() => !cancelado && setBuscando(false));
    }, 350);
    return () => {
      cancelado = true;
      clearTimeout(t);
    };
  }, [texto]);

  return (
    <div className="flex flex-col gap-3 pt-2">
      <Nota>
        Los artículos son los del ERP, que vienen de GeminisWin: no hay que importarlos aquí. Un artículo nuevo se da de alta en GeminisWin
        y aparece solo. Busca por código, código de barras, referencia del proveedor o descripción.
      </Nota>
      <div className="relative max-w-sm">
        <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
        <Input className="pl-8" placeholder="Buscar artículo (mínimo 2 letras)" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar artículo" />
      </div>
      {buscando && (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" /> Buscando…
        </p>
      )}
      {resultados && !buscando && (
        <div className="bg-card overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Código</TableHead>
                <TableHead>Referencia</TableHead>
                <TableHead>Descripción</TableHead>
                <TableHead>Proveedor habitual</TableHead>
                <TableHead className="text-right">Coste</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {resultados.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="tabular-nums">{a.codigoInterno}</TableCell>
                  <TableCell>{a.referencia || "—"}</TableCell>
                  <TableCell className="font-medium">{a.descripcion}</TableCell>
                  <TableCell>{a.proveedorNombre}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.costeUltimo != null ? `${a.costeUltimo.toFixed(2)} €` : "—"}</TableCell>
                </TableRow>
              ))}
              {resultados.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="text-muted-foreground py-6 text-center">
                    Sin resultados.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

function EmpleadosTab() {
  const carga = useCarga(listarEmpleadosActivos);
  if (!carga.datos) return <Cargando error={carga.error} />;
  return (
    <div className="flex flex-col gap-3 pt-2">
      <Nota>
        Son los empleados activos del ERP: los que se pueden elegir como «quien entrega» en una Petición de Abono. Se dan de alta y de baja
        en Archivo → Empleados.
      </Nota>
      <div className="bg-card overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nº</TableHead>
              <TableHead>Nombre</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {carga.datos.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="tabular-nums">{e.numeroEmpleado}</TableCell>
                <TableCell className="font-medium">{e.nombre}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="text-muted-foreground text-xs">{carga.datos.length} empleado(s) activos.</p>
    </div>
  );
}
