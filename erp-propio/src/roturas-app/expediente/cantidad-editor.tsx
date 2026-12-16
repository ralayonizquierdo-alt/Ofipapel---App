
import * as React from "react";
import { toast } from "sonner";
import { Check, Loader2, Pencil } from "lucide-react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { actualizarCantidadExpediente } from "../datos";

export function CantidadEditor({
  expedienteId,
  valorInicial,
}: {
  expedienteId: string;
  valorInicial: number;
}) {
  const [editando, setEditando] = React.useState(false);
  const [valor, setValor] = React.useState(String(valorInicial));
  const [guardando, setGuardando] = React.useState(false);

  async function guardar() {
    const cantidad = parseInt(valor, 10);
    if (!Number.isInteger(cantidad) || cantidad < 1) {
      toast.error("La cantidad debe ser un número entero de al menos 1.");
      return;
    }
    setGuardando(true);
    try {
      await actualizarCantidadExpediente({ expedienteId, cantidad });
      toast.success("Cantidad actualizada.");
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
        <span className="text-muted-foreground shrink-0">Cantidad</span>
        <button
          type="button"
          onClick={() => {
            setValor(String(valorInicial));
            setEditando(true);
          }}
          className="hover:text-primary flex items-center gap-1.5 text-right font-medium print:pointer-events-none"
        >
          {valorInicial}
          <Pencil className="size-3.5 print:hidden" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-between gap-2 py-1 text-sm">
      <span className="text-muted-foreground shrink-0">Cantidad</span>
      <div className="flex items-center gap-1.5">
        <Input
          autoFocus
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && guardar()}
          className="h-8 w-20 text-sm"
        />
        <Button size="icon" variant="ghost" className="size-8" disabled={guardando} onClick={guardar}>
          {guardando ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        </Button>
      </div>
    </div>
  );
}
