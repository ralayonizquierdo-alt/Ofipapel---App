
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "../nav";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import { Badge } from "../ui/badge";
import { marcarNotificacionesVistas } from "../datos";

const TABS_VALIDAS = ["peticion", "transporte", "falta", "sobra", "tareas"];

export function AlmacenTabs({
  tareasCount,
  peticionContent,
  transporteContent,
  faltaContent,
  sobraContent,
  tareasContent,
}: {
  tareasCount: number;
  peticionContent: React.ReactNode;
  transporteContent: React.ReactNode;
  faltaContent: React.ReactNode;
  sobraContent: React.ReactNode;
  tareasContent: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // La URL es la única fuente de verdad de qué pestaña está activa (así
  // funciona tanto pinchar una alerta de la Topbar como cambiar de pestaña
  // a mano, sin duplicar el estado en un useState aparte).
  const tabParam = searchParams.get("tab");
  const tab = tabParam && TABS_VALIDAS.includes(tabParam) ? tabParam : "peticion";

  function cambiarTab(nuevoTab: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nuevoTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  // Al ver "Mis tareas" se da por vista la alerta de órdenes de
  // destrucción, se haya resuelto o no el trabajo pendiente.
  React.useEffect(() => {
    if (tab === "tareas") marcarNotificacionesVistas("ALMACEN", "ORDEN_DESTRUCCION").catch(() => {});
  }, [tab]);

  return (
    <Tabs value={tab} onValueChange={cambiarTab}>
      <TabsList className="h-auto flex-wrap">
        <TabsTrigger value="peticion">Petición de Abono</TabsTrigger>
        <TabsTrigger value="transporte">Rotura de transporte</TabsTrigger>
        <TabsTrigger value="falta">Falta de artículos</TabsTrigger>
        <TabsTrigger value="sobra">Unidades de más</TabsTrigger>
        <TabsTrigger value="tareas" className="gap-1.5">
          Mis tareas
          {tareasCount > 0 && <Badge variant="secondary">{tareasCount}</Badge>}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="peticion">{peticionContent}</TabsContent>
      <TabsContent value="transporte" className="pt-2">
        {transporteContent}
      </TabsContent>
      <TabsContent value="falta" className="pt-2">
        {faltaContent}
      </TabsContent>
      <TabsContent value="sobra" className="pt-2">
        {sobraContent}
      </TabsContent>
      <TabsContent value="tareas" className="pt-2">
        {tareasContent}
      </TabsContent>
    </Tabs>
  );
}
