
import * as React from "react";
import { ChevronsUpDown } from "lucide-react";

import { Button } from "./ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { cn } from "./lib/utils";
import type { Proveedor } from "./dominio/tipos";

export function ProveedorPicker({
  proveedores,
  proveedorIdSeleccionado,
  onSeleccionar,
  className,
}: {
  proveedores: Proveedor[];
  proveedorIdSeleccionado: string;
  onSeleccionar: (id: string, nombre: string) => void;
  className?: string;
}) {
  const [abierto, setAbierto] = React.useState(false);
  const seleccionado = proveedores.find((p) => p.id === proveedorIdSeleccionado);

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={abierto}
          className={cn("h-12 justify-between text-base font-normal", className)}
        >
          {seleccionado ? (
            <span>{seleccionado.nombre}</span>
          ) : (
            <span className="text-muted-foreground">Buscar proveedor…</span>
          )}
          <ChevronsUpDown className="text-muted-foreground size-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Nombre del proveedor…" />
          <CommandList>
            <CommandEmpty>Sin resultados.</CommandEmpty>
            <CommandGroup>
              {proveedores.map((p) => (
                <CommandItem
                  key={p.id}
                  value={p.nombre}
                  onSelect={() => {
                    onSeleccionar(p.id, p.nombre);
                    setAbierto(false);
                  }}
                >
                  {p.nombre}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
