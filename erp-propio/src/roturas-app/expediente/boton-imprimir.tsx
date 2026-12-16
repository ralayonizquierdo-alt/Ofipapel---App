
import { Printer } from "lucide-react";

import { Button } from "../ui/button";

export function BotonImprimir() {
  return (
    <Button variant="outline" onClick={() => window.print()}>
      <Printer /> Imprimir
    </Button>
  );
}
