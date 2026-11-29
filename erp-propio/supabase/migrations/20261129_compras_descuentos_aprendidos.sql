-- Descuentos REALES de cada proveedor aprendidos de sus facturas (Rober, 29/11/2026: «tienes que mirar un poco más atrás
-- en el histórico, no saques el balance de un solo mes o un solo pedido; al menos tres»). Los pedidos de GeminisWin
-- guardan el precio sin descuento, así que la fuente buena son las FACTURAS del proveedor, línea a línea (tarifa,
-- descuento, descuento adicional y neto). E-milio las guarda solas al leer cada factura; también se pueden meter a mano
-- (origen 'manual', como la factura 1743160 de APLI de junio).
--   · compra_factura_linea: una fila por línea de factura de proveedor.
--   · v_compra_descuento_aprendido: por proveedor y familia, el descuento habitual (mediana de las líneas, sin las de
--     descuento adicional, que son promociones) y si es FIABLE (3 facturas o más).

create table if not exists public.compra_factura_linea (
  id bigserial primary key,
  origen text not null check (origen in ('correo', 'manual')),
  documento_id bigint references public.correo_proveedor_documento(id) on delete set null,
  proveedor_codigo text not null,
  factura_numero text not null,
  fecha date,
  linea integer not null,
  referencia text,
  descripcion text,
  cantidad numeric,
  precio_tarifa numeric,
  descuento_pct numeric,
  descuento_adic_pct numeric,
  precio_neto numeric,
  importe numeric,
  articulo_codigo text,
  creado_en timestamptz not null default now(),
  unique (proveedor_codigo, factura_numero, linea)
);
comment on table public.compra_factura_linea is 'Líneas de las facturas de proveedor (tarifa, descuentos y neto): de ellas se aprenden los descuentos reales.';
alter table public.compra_factura_linea enable row level security;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_factura_linea_lee') then
    create policy compra_factura_linea_lee on public.compra_factura_linea for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
end $$;
revoke all on public.compra_factura_linea from anon;

-- Empareja la línea con nuestro artículo: referencia del proveedor (sin ceros a la izquierda) en articulo_proveedor,
-- primero con el mismo proveedor y, si no, con otro código del mismo proveedor (APLI 05520/05521, Cabero 05610/05612…).
create or replace function public.fn_compra_factura_linea_articulo()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  v_ref text := nullif(ltrim(btrim(coalesce(new.referencia, '')), '0'), '');
begin
  if new.articulo_codigo is not null or v_ref is null then
    return new;
  end if;
  select ap.articulo_codigo into new.articulo_codigo
    from articulo_proveedor ap
   where ltrim(btrim(ap.codigo_compra), '0') = v_ref
     and (ap.proveedor_codigo = new.proveedor_codigo
          or left(ap.proveedor_codigo, 4) = left(new.proveedor_codigo, 4))
   order by (ap.proveedor_codigo = new.proveedor_codigo) desc, ap.ultima_compra_fecha desc nulls last
   limit 1;
  return new;
end $$;
drop trigger if exists trg_compra_factura_linea_articulo on public.compra_factura_linea;
create trigger trg_compra_factura_linea_articulo before insert on public.compra_factura_linea
  for each row execute function public.fn_compra_factura_linea_articulo();

create or replace view public.v_compra_descuento_aprendido with (security_invoker = true) as
with l as (
  select f.proveedor_codigo, a.familia_codigo, f.factura_numero, f.fecha,
         coalesce(f.descuento_pct,
                  case when f.precio_tarifa > 0 and f.precio_neto is not null then round((1 - f.precio_neto / f.precio_tarifa) * 100, 1) end) dto
    from compra_factura_linea f
    left join articulo a on a.codigo_interno = f.articulo_codigo
   where coalesce(f.descuento_adic_pct, 0) = 0
)
select l.proveedor_codigo, p.nombre proveedor, l.familia_codigo, fa.descripcion familia,
       count(distinct l.factura_numero) facturas, count(*) lineas,
       percentile_cont(0.5) within group (order by l.dto) descuento_habitual,
       min(l.dto) descuento_min, max(l.dto) descuento_max,
       min(l.fecha) desde, max(l.fecha) hasta,
       count(distinct l.factura_numero) >= 3 fiable
  from l
  left join proveedor p on p.codigo = l.proveedor_codigo
  left join familia fa on fa.codigo = l.familia_codigo
 where l.dto is not null
 group by l.proveedor_codigo, p.nombre, l.familia_codigo, fa.descripcion;
comment on view public.v_compra_descuento_aprendido is 'Descuento habitual por proveedor y familia, aprendido de las facturas (sin promociones). Fiable con 3 facturas o más.';
grant select on public.v_compra_descuento_aprendido to authenticated;
