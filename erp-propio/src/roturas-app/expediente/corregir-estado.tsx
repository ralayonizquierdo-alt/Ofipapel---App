
import * as React from "react";
import { useRouter } from "../nav";
import { toast } from "sonner";
import { Loader2, Wrench } from "lucide-react";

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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { ESTADO_INFO } from "../dominio/estados";
import type { EstadoExpediente } from "../dominio/tipos";
import { corregirEstadoManualmente } from "../datos";

const TODOS_LOS_ESTADOS = Object.keys(ESTADO_INFO) as EstadoExpediente[];

export function CorregirEstado({
  expedienteId,
  numero,
  estadoActual,
}: {
  expedienteId: string;
  numero: string;
  estadoActual: EstadoExpediente;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = React.useState(false);
  const [estadoNuevo, setEstadoNuevo] = React.useState<EstadoExpediente | "">("");
  const [motivo, setMotivo] = React.useState("");
  const [enviando, setEnviando] = React.useState(false);

  async function confirmar() {
    if (!estadoNuevo || !motivo.trim()) return;
    setEnviando(true);
    try {
      await corregirEstadoManualmente({ expedienteId, estadoNuevo, motivo });
      toast.success(`Petición ${numero} corregida a "${ESTADO_INFO[estadoNuevo].label}"`);
      setAbierto(false);
      setEstadoNuevo("");
      setMotivo("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo corregir el estado.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog
      open={abierto}
      onOpenChange={(v) => {
        setAbierto(v);
        if (!v) {
          setEstadoNuevo("");
          setMotivo("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Wrench /> Corregir estado
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Corregir estado de la petición {numero}</DialogTitle>
          <DialogDescription>
            Para casos excepcionales en los que un fallo (p. ej. un correo que no llegó a enviarse) deja
            el expediente en un estado del que no se puede avanzar con el flujo normal. Salta las
            comprobaciones habituales, así que el motivo queda registrado en el historial.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="text-muted-foreground text-sm">
            Estado actual: <span className="text-foreground font-medium">{ESTADO_INFO[estadoActual].label}</span>
          </div>
          <Select value={estadoNuevo} onValueChange={(v) => setEstadoNuevo(v as EstadoExpediente)}>
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Elegir el estado correcto" />
            </SelectTrigger>
            <SelectContent>
              {TODOS_LOS_ESTADOS.map((estado) => (
                <SelectItem key={estado} value={estado}>
                  {ESTADO_INFO[estado].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Textarea
            placeholder="Motivo de la corrección (obligatorio)"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAbierto(false)} disabled={enviando}>
            Cancelar
          </Button>
          <Button onClick={confirmar} disabled={enviando || !estadoNuevo || !motivo.trim()}>
            {enviando ? <Loader2 className="animate-spin" /> : <Wrench />}
            Confirmar corrección
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
