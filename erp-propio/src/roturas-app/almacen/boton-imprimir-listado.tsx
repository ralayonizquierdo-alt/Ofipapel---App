
import { Printer } from "lucide-react";

import { Button } from "../ui/button";

export function BotonImprimirListado() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Imprimir listado
    </Button>
  );
}
