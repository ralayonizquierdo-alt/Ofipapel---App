
import * as React from "react";
import { toast } from "sonner";
import { Check, Loader2, Pencil } from "lucide-react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { actualizarNumeroPeticion } from "../datos";

export function NumeroPeticionEditor({
  expedienteId,
  valorInicial,
}: {
  expedienteId: string;
  valorInicial: string;
}) {
  const [editando, setEditando] = React.useState(false);
  const [valor, setValor] = React.useState(valorInicial);
  const [guardando, setGuardando] = React.useState(false);

  async function guardar() {
    setGuardando(true);
    try {
      await actualizarNumeroPeticion({ expedienteId, numeroPeticion: valor });
      toast.success("Número de petición actualizado.");
      setEditando(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  if (!editando) {
    return (
      <div className="flex justify-between gap-4 py-1.5 text-sm">
        <span className="text-muted-foreground shrink-0">Número de petición</span>
        <button
          type="button"
          onClick={() => setEditando(true)}
          className="hover:text-primary flex min-w-0 items-center gap-1.5 text-right font-medium print:pointer-events-none"
        >
          <span className="break-words">
            {valorInicial || <span className="text-muted-foreground italic">Sin asignar</span>}
          </span>
          <Pencil className="size-3.5 shrink-0 print:hidden" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 py-1 text-sm">
      <span className="text-muted-foreground shrink-0">Número de petición</span>
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && guardar()}
          className="h-8 w-36 text-sm"
        />
        <Button size="icon" variant="ghost" className="size-8" disabled={guardando} onClick={guardar}>
          {guardando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        </Button>
      </div>
    </div>
  );
}
