-- Condiciones de las PLANTILLAS de los proveedores de Dos Office (Rober, 3/12/2026: «se descargaron las plantillas de los
-- proveedores para sacar los descuentos»). Gemma bajó de Corenet la plantilla más reciente de cada proveedor (71 PDF) y
-- sacó sus condiciones (nota 251). Aquí quedan tal cual las dice la plantilla, una fila por proveedor y plantilla.
--
-- Cómo se usan los descuentos (de más a menos fiable):
--   1. Lo que de verdad pagamos (compras y facturas) manda para calcular el neto: la plantilla dice lo pactado, pero hay
--      artículos con descuento especial (Arge: plantilla 50+5 %, y en las compras sale un 55 % especial).
--   2. Si las compras no bastan para saberlo, manda la plantilla (descuento sobre tarifa o «precios netos»), siempre que
--      cuadre con lo poco que se haya comprado.
--   3. Si la plantilla promete MÁS descuento del que nos aplican, es un aviso: nos están cobrando de más.
-- Los datos (nombres, descuentos) NO van en este fichero: el repositorio es público. Se cargan aparte en la base de datos.

create table if not exists public.compra_proveedor_plantilla (
  id bigint generated always as identity primary key,
  proveedor_codigo text references public.proveedor(codigo),  -- null: proveedor de Dos Office que no está en nuestro ERP
  plantilla text not null,                 -- nombre del proveedor tal como sale en la plantilla
  anio text,                               -- «2026», «2025-2026»…
  descuento_pct numeric check (descuento_pct is null or (descuento_pct >= 0 and descuento_pct < 100)),
  descuento_tramos jsonb,                  -- [{"clave": "Contabilidad" | ">=6000" | "A", "pct": 40}], tal cual la plantilla
  tramos_texto text,
  precios_netos boolean not null default false,  -- la plantilla dice que la tarifa ya va a precio neto
  portes_gratis_peninsula numeric,
  portes_gratis_canarias numeric,
  pedido_minimo numeric,
  plazo_pago_dias integer,
  rappel text,
  otras_condiciones text,
  revisar text,                            -- por qué hay que mirarla a mano (null = no hace falta)
  origen text not null default 'plantilla Dos Office (Gemma)',
  cargada_en timestamptz not null default now(),
  unique (proveedor_codigo, plantilla)
);
comment on table public.compra_proveedor_plantilla is
  'Condiciones de la plantilla de cada proveedor (Dos Office): descuento sobre tarifa, tramos, precios netos, portes, pago. Lo pactado; el neto real sale de las compras.';
alter table public.compra_proveedor_plantilla enable row level security;
revoke all on public.compra_proveedor_plantilla from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_proveedor_plantilla_lee' and polrelid = 'public.compra_proveedor_plantilla'::regclass) then
    create policy compra_proveedor_plantilla_lee on public.compra_proveedor_plantilla for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_proveedor_plantilla') then
    create trigger trg_auditoria_compra_proveedor_plantilla after insert or update or delete on public.compra_proveedor_plantilla
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;
alter table public.compra_proveedor_plantilla alter column proveedor_codigo drop not null;
create index if not exists compra_proveedor_plantilla_prov on public.compra_proveedor_plantilla (proveedor_codigo);
