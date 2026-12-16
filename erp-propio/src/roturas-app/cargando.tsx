import { Loader2 } from "lucide-react";

/** Lo que se ve mientras llegan los datos, o si no han podido llegar. */
export function Cargando({ error }: { error?: string | null }) {
  if (error) {
    return (
      <p className="border-destructive/40 bg-destructive/5 text-destructive mx-auto my-8 max-w-lg rounded-md border p-4 text-sm">
        No se han podido cargar los datos: {error}
      </p>
    );
  }
  return (
    <p className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
      <Loader2 className="size-4 animate-spin" /> Cargando…
    </p>
  );
}
