-- Gestor 2.0 → «Raros por decidir» (Rober, 19/12/2026): fuera de la lista
--   · los sobrepedidos de clientes (artículos cuyo código empieza por 00003): se piden solo cuando un cliente los encarga;
--   · los proveedores que gerencia no quiere decidir aquí: Joumma Bags (01235), Apli Venta Librerías (05521), Miquelrius (05570),
--     Paperblanks (05560), Penguin Random House (50586), Juan Francisco García Velázquez (50758) y Rocada (05020).
-- Los proveedores van en una tabla para poder añadir o quitar sin tocar funciones.
create table if not exists public.compra_raro_proveedor_fuera (
  proveedor_codigo text primary key references public.proveedor (codigo),
  motivo text,
  creado_en timestamptz not null default now()
);
alter table public.compra_raro_proveedor_fuera enable row level security;
revoke all on public.compra_raro_proveedor_fuera from anon;
grant select, insert, delete on public.compra_raro_proveedor_fuera to authenticated;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'compra_raro_proveedor_fuera_todo') then
    create policy compra_raro_proveedor_fuera_todo on public.compra_raro_proveedor_fuera for all to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor'))) with check ((select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_raro_proveedor_fuera') then
    create trigger trg_auditoria_compra_raro_proveedor_fuera after insert or update or delete on public.compra_raro_proveedor_fuera
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;
insert into public.compra_raro_proveedor_fuera (proveedor_codigo, motivo) values
  ('01235', 'Joumma Bags: no se decide en Raros'),
  ('05521', 'Apli (Venta Librerías): no se decide en Raros'),
  ('05570', 'Miquelrius: no se decide en Raros'),
  ('05560', 'Paperblanks: no se decide en Raros'),
  ('50586', 'Penguin Random House: no se decide en Raros'),
  ('50758', 'Juan Francisco García Velázquez: no se decide en Raros'),
  ('05020', 'Rocada: no se decide en Raros')
on conflict do nothing;

create or replace function public.fn_compras_raro_fuera(p_articulo text, p_proveedor text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_articulo like '00003%' or exists (select 1 from compra_raro_proveedor_fuera f where f.proveedor_codigo = p_proveedor)
$$;
revoke all on function public.fn_compras_raro_fuera(text, text) from public, anon;
grant execute on function public.fn_compras_raro_fuera(text, text) to authenticated;

create or replace function public.fn_compras_raros(p_proveedor text default null, p_todos boolean default false, p_grupo text default null)
 returns table(articulo_codigo text, descripcion text, proveedor_codigo text, proveedor_nombre text, meses_con_venta integer, venta_12m numeric, coste numeric, stock_actual numeric, valor_stock numeric, minimo numeric, maximo numeric, decision text, motivo text, peticiones_abiertas numeric, ultima_compra_fecha date, ultima_venta_fecha date, grupo text)
 language sql stable set search_path to 'public'
as $function$
  select po.articulo_codigo, ar.descripcion, ar.proveedor_habitual_codigo, pr.nombre, po.meses_con_venta, po.venta_12m,
         coalesce(nullif(ar.coste_neto, 0), 0), coalesce(st.uds, 0), round(coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0), 2),
         po.minimo, po.maximo, d.decision, d.motivo,
         (select sum(greatest(0, coalesce(pt.cantidad, 0) - coalesce(pt.cantidad_tramitada, 0))) from peticion pt
           where pt.articulo_codigo = po.articulo_codigo and pt.estado in ('pendiente', 'atendida')),
         greatest(po.ultima_compra_fecha, ar.ultima_compra_fecha), ar.ultima_venta_fecha,
         fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha)
    from compra_articulo_politica po
    join articulo ar on ar.codigo_interno = po.articulo_codigo
    left join proveedor pr on pr.codigo = ar.proveedor_habitual_codigo
    left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
    left join (select s.articulo_codigo, sum(s.cantidad_actual) uds from articulo_almacen_stock s where s.almacen_codigo = '04' group by 1) st on st.articulo_codigo = po.articulo_codigo
   where po.tipo = 'raro' and (p_todos or d.decision is null)
     and not fn_compras_raro_fuera(po.articulo_codigo, ar.proveedor_habitual_codigo)
     and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)
     and (p_grupo is null or fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha) = p_grupo)
   order by ar.ultima_venta_fecha desc nulls last, coalesce(st.uds, 0) * coalesce(ar.coste_neto, 0) desc, po.venta_12m desc
   limit 1000
$function$;

create or replace function public.fn_compras_raros_grupos(p_proveedor text default null)
 returns jsonb language sql stable set search_path to 'public'
as $function$
  select coalesce(jsonb_object_agg(g, n), '{}'::jsonb) from (
    select fn_compras_raro_grupo(st.uds, ar.ultima_venta_fecha) g, count(*) n
      from compra_articulo_politica po
      join articulo ar on ar.codigo_interno = po.articulo_codigo
      left join compra_articulo_decision d on d.articulo_codigo = po.articulo_codigo
      left join (select s.articulo_codigo, sum(s.cantidad_actual) uds from articulo_almacen_stock s where s.almacen_codigo = '04' group by 1) st on st.articulo_codigo = po.articulo_codigo
     where po.tipo = 'raro' and d.decision is null
       and not fn_compras_raro_fuera(po.articulo_codigo, ar.proveedor_habitual_codigo)
       and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)
     group by 1) x
$function$;

create or replace function public.fn_compras_politica_estado()
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'calculado_en', max(p.calculado_en),
    'con_minimo', count(*) filter (where p.minimo > 0),
    'regulares', count(*) filter (where p.tipo = 'regular'),
    'intermitentes', count(*) filter (where p.tipo = 'intermitente'),
    'raros', count(*) filter (where p.tipo = 'raro'),
    'raros_por_decidir', count(*) filter (where p.tipo = 'raro' and d.decision is null and not fn_compras_raro_fuera(p.articulo_codigo, a.proveedor_habitual_codigo)),
    'bajo_pedido', (select count(*) from compra_articulo_decision where decision = 'bajo_pedido'),
    'solo_campana', (select count(*) from compra_articulo_decision where decision = 'campana'))
    from compra_articulo_politica p
    left join compra_articulo_decision d on d.articulo_codigo = p.articulo_codigo
    left join articulo a on a.codigo_interno = p.articulo_codigo
   where fn_puede('/gestor-pedidos-proveedor')
$function$;
