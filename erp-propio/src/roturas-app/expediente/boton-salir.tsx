
import { useRouter } from "../nav";
import { ArrowLeft } from "lucide-react";

import { Button } from "../ui/button";

export function BotonSalir() {
  const router = useRouter();
  return (
    <Button variant="ghost" size="icon" onClick={() => router.back()} aria-label="Salir">
      <ArrowLeft />
    </Button>
  );
}
