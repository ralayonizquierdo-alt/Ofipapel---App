// Barra de arriba del gestor, como en la app original: menú (en el móvil), buscador (Ctrl+K), salir,
// campanas de avisos y quién está dentro.

import * as React from "react";
import { createPortal } from "react-dom";
import { Bell, FileText, Loader2, LogOut, Menu, Search, X } from "lucide-react";

import { useAuth } from "../../lib/AuthContext";
import { usePermisos } from "../../lib/PermisosContext";
import { modoDevoluciones, salirDeDevoluciones, soloTieneDevoluciones } from "../../components/shell/DevolucionesShell";
import { Button } from "../ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import {
  buscarExpedientesGlobal,
  obtenerConteosNotificaciones,
  type ConteosNotificaciones,
  type PerfilRoturas,
  type ResultadoBusquedaExpediente,
} from "../datos";
import { ESTADO_INFO } from "../dominio/estados";
import { ROL_LABEL, type ModuloNav } from "../dominio/roles";
import { cn } from "../lib/utils";
import Link, { RUTAS, alRefrescar, useRouter } from "../nav";

const INTERVALO_SONDEO_MS = 45_000;

export function Topbar({ perfil, modulos }: { perfil: PerfilRoturas; modulos: ModuloNav[] }) {
  const permisos = usePermisos();
  const [menuAbierto, setMenuAbierto] = React.useState(false);

  return (
    <header className="bg-background/80 relative z-10 flex h-14 shrink-0 items-center gap-2 border-b px-3 backdrop-blur print:hidden">
      <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir el menú" onClick={() => setMenuAbierto(true)}>
        <Menu />
      </Button>
      {/* En el body: dentro de la barra (que difumina el fondo) una capa «fixed» se queda encerrada en ella. */}
      {menuAbierto && createPortal(
        <div className="rax fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-label="Menú">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuAbierto(false)} />
          <div className="bg-sidebar text-sidebar-foreground absolute inset-y-0 left-0 flex w-64 flex-col shadow-xl">
            <div className="border-sidebar-border flex h-14 items-center justify-between border-b px-4">
              <img src={`${import.meta.env.BASE_URL}marca/logo-devoluciones.png`} alt="Ofipapel" className="h-9 w-auto" />
              <Button variant="ghost" size="icon" aria-label="Cerrar el menú" onClick={() => setMenuAbierto(false)}>
                <X />
              </Button>
            </div>
            <nav className="flex flex-col gap-1 p-2">
              {modulos.map((m) => (
                <Link
                  key={m.href}
                  href={m.href}
                  onClick={() => setMenuAbierto(false)}
                  className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground flex items-center gap-2 rounded-md px-3 py-3 text-sm font-medium"
                >
                  <m.icon className="size-4" />
                  {m.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>,
        document.body,
      )}

      <div className="min-w-0 flex-1">
        <Buscador modulos={modulos} />
      </div>

      {/* Quien solo tiene Devoluciones no tiene ERP al que salir; quien entró por /devoluciones sale quitando el modo. */}
      {soloTieneDevoluciones(permisos) ? null : modoDevoluciones() ? (
        <Button variant="ghost" size="sm" onClick={salirDeDevoluciones} title="Ver el ERP completo">
          <LogOut />
          <span className="hidden sm:inline">Salir al ERP</span>
        </Button>
      ) : (
        <Button variant="ghost" size="sm" asChild>
          <Link href="/" title="Volver al ERP">
            <LogOut />
            <span className="hidden sm:inline">Salir al ERP</span>
          </Link>
        </Button>
      )}
      <Campanas perfil={perfil} />
      <MenuUsuario perfil={perfil} />
    </header>
  );
}

// ------------------------------------------------------------------ Buscador (Ctrl+K)

function Buscador({ modulos }: { modulos: ModuloNav[] }) {
  const [open, setOpen] = React.useState(false);
  const [busqueda, setBusqueda] = React.useState("");
  const [expedientes, setExpedientes] = React.useState<ResultadoBusquedaExpediente[]>([]);
  const [buscando, setBuscando] = React.useState(false);
  const router = useRouter();

  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    const q = busqueda.trim();
    if (q.length < 2) return;
    let cancelado = false;
    const temporizador = setTimeout(() => {
      setBuscando(true);
      buscarExpedientesGlobal(q)
        .then((res) => {
          if (!cancelado) setExpedientes(res);
        })
        .catch(() => {
          if (!cancelado) setExpedientes([]);
        })
        .finally(() => {
          if (!cancelado) setBuscando(false);
        });
    }, 300);
    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [busqueda]);

  function ir(href: string) {
    setOpen(false);
    setBusqueda("");
    router.push(href);
  }

  const q = busqueda.trim().toLowerCase();
  const modulosFiltrados = q ? modulos.filter((m) => m.label.toLowerCase().includes(q)) : modulos;
  const expedientesVisibles = q.length >= 2 ? expedientes : [];

  return (
    <>
      <Button variant="outline" size="sm" className="text-muted-foreground w-full justify-start gap-2 sm:w-64" onClick={() => setOpen(true)}>
        <Search className="size-4 shrink-0" />
        <span className="truncate">Buscar o ejecutar acción…</span>
        <CommandShortcut className="ml-auto hidden sm:inline">Ctrl K</CommandShortcut>
      </Button>

      <CommandDialog open={open} onOpenChange={setOpen} shouldFilter={false}>
        <CommandInput placeholder="Buscar expediente, artículo, proveedor… o una pantalla" value={busqueda} onValueChange={setBusqueda} />
        <CommandList>
          {!buscando && modulosFiltrados.length === 0 && expedientesVisibles.length === 0 && <CommandEmpty>Sin resultados.</CommandEmpty>}

          {expedientesVisibles.length > 0 && (
            <CommandGroup heading="Expedientes">
              {expedientesVisibles.map((e) => (
                <CommandItem key={e.id} value={`exp-${e.id}`} onSelect={() => ir(RUTAS.expediente(e.id))}>
                  <FileText />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate font-medium">
                      {e.numero} · {e.articuloDescripcion}
                    </span>
                    <span className="text-muted-foreground truncate text-xs">
                      {e.proveedorNombre} · {e.ubicacionNombre} · {ESTADO_INFO[e.estadoActual]?.label ?? e.estadoActual}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {buscando && (
            <div className="text-muted-foreground flex items-center justify-center gap-2 py-4 text-sm">
              <Loader2 className="size-4 animate-spin" /> Buscando expedientes…
            </div>
          )}

          {modulosFiltrados.length > 0 && (
            <CommandGroup heading="Ir a">
              {modulosFiltrados.map((m) => (
                <CommandItem key={m.href} value={`ir-${m.href}`} onSelect={() => ir(m.href)}>
                  <m.icon />
                  {m.label}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}

// ------------------------------------------------------------------ Campanas

/**
 * Rojo: peticiones nuevas para Compras. Naranja: reclamadas, esperando al proveedor. Gris: órdenes de
 * destrucción para Almacén. Salen del estado real de los expedientes y se vuelven a contar cada 45 s
 * y cada vez que se cambia algo en pantalla.
 */
function Campanas({ perfil }: { perfil: PerfilRoturas }) {
  const [conteos, setConteos] = React.useState<ConteosNotificaciones>({ nuevaPeticion: 0, respuestaProveedor: 0, ordenDestruccion: 0 });

  React.useEffect(() => {
    let vivo = true;
    const contar = () => {
      if (!navigator.onLine) return;
      obtenerConteosNotificaciones()
        .then((c) => vivo && setConteos(c))
        .catch(() => {
          /* un fallo puntual no debe molestar */
        });
    };
    contar();
    const intervalo = setInterval(contar, INTERVALO_SONDEO_MS);
    const quitar = alRefrescar(contar);
    return () => {
      vivo = false;
      clearInterval(intervalo);
      quitar();
    };
  }, []);

  const globos: { key: string; href: string; label: string; color: string; count: number }[] = [];
  if (perfil.compras) {
    globos.push({ key: "nueva", href: `${RUTAS.compras}?tab=bandeja`, label: "Nuevas peticiones", color: "bg-red-500", count: conteos.nuevaPeticion });
    globos.push({ key: "respuesta", href: `${RUTAS.compras}?tab=cuadrar-abonos`, label: "Pendientes de respuesta del proveedor", color: "bg-orange-500", count: conteos.respuestaProveedor });
  }
  if (perfil.destruye || perfil.rol === "almacen") {
    globos.push({ key: "destruir", href: `${RUTAS.almacen}?tab=tareas`, label: "Órdenes de destrucción", color: "bg-slate-500", count: conteos.ordenDestruccion });
  }
  if (globos.length === 0) return null;

  return (
    <div className="flex items-center gap-1">
      {globos.map((g) => (
        <Link
          key={g.key}
          href={g.href}
          title={g.label}
          aria-label={`${g.label}: ${g.count}`}
          className="hover:bg-accent relative flex size-9 items-center justify-center rounded-md"
        >
          <Bell className="size-4" />
          {g.count > 0 && (
            <span className={cn("absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white", g.color)}>
              {g.count > 99 ? "99+" : g.count}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ Usuario

function iniciales(nombre: string) {
  return nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

function MenuUsuario({ perfil }: { perfil: PerfilRoturas }) {
  const { signOut } = useAuth();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" className="gap-2 px-2" aria-label="Tu usuario">
          <span className="bg-muted flex size-7 items-center justify-center rounded-full text-xs font-medium">{iniciales(perfil.nombre) || "?"}</span>
          <span className="hidden max-w-40 truncate text-sm font-medium lg:inline">{perfil.nombre}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-52 p-2">
        <div className="px-2 py-1.5">
          <p className="text-sm font-medium">{perfil.nombre}</p>
          <p className="text-muted-foreground text-xs">{ROL_LABEL[perfil.rol]}</p>
        </div>
        <div className="bg-border my-1 h-px" />
        <button
          type="button"
          onClick={() => void signOut()}
          className="text-destructive hover:bg-destructive/10 flex w-full items-center gap-2 rounded-md px-2 py-2 text-sm"
        >
          <LogOut className="size-4" />
          Cerrar sesión
        </button>
      </PopoverContent>
    </Popover>
  );
}
