
import * as React from "react";
import { useRouter } from "../nav";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Textarea } from "../ui/textarea";
import { eliminarExpediente } from "../datos";
import { RUTAS } from "../nav";

export function BotonEliminar({ expedienteId, numero }: { expedienteId: string; numero: string }) {
  const router = useRouter();
  const [abierto, setAbierto] = React.useState(false);
  const [eliminando, setEliminando] = React.useState(false);
  const [motivo, setMotivo] = React.useState("");

  async function confirmar() {
    setEliminando(true);
    try {
      await eliminarExpediente(expedienteId, motivo);
      toast.success(`Petición ${numero} anulada.`);
      router.push(RUTAS.compras);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo anular la petición.");
      setEliminando(false);
    }
  }

  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 /> Anular
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>¿Anular la petición {numero}?</DialogTitle>
          <DialogDescription>
            La petición deja de salir en todas las listas. No se borra: queda guardada con su historial
            y el motivo, por si hay que consultarla. No se puede anular una petición ya cuadrada o cerrada.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          rows={2}
          autoFocus
          placeholder="Motivo de la anulación (obligatorio)"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => setAbierto(false)} disabled={eliminando}>
            Cancelar
          </Button>
          <Button variant="destructive" onClick={confirmar} disabled={eliminando || motivo.trim().length < 3}>
            {eliminando ? <Loader2 className="animate-spin" /> : <Trash2 />}
            Anular petición
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
