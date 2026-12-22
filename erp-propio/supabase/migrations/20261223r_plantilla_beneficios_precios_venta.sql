-- Plantilla de beneficios en la hoja de precios de venta del pedido (Rober, 21/12/2026): además de la familia, cada
-- artículo lleva su plantilla, para que Gemma la teclee al darlo de alta sin tener que buscarla. La propone el ERP:
-- la que ya tiene el artículo; si no, la más usada entre los artículos parecidos (misma familia y mismo proveedor;
-- si no hay, misma familia); si no, la de la familia. La que se ponga a mano no se vuelve a tocar.

alter table public.pedido_proveedor_precio_venta add column if not exists plantilla_codigo text;
alter table public.pedido_proveedor_precio_venta add column if not exists plantilla_origen text;
alter table public.pedido_proveedor_precio_venta drop constraint if exists pedido_proveedor_precio_venta_plantilla_origen_check;
alter table public.pedido_proveedor_precio_venta add constraint pedido_proveedor_precio_venta_plantilla_origen_check
  check (plantilla_origen is null or plantilla_origen in ('articulo', 'similares', 'familia', 'mano'));
comment on column public.pedido_proveedor_precio_venta.plantilla_codigo is 'Plantilla de beneficios que debe llevar el artículo en GeminisWin.';
comment on column public.pedido_proveedor_precio_venta.plantilla_origen is 'De dónde sale: articulo (la que ya tiene), similares (la más usada en artículos parecidos), familia (la de la familia) o mano.';

create or replace function public.fn_compras_plantilla_propuesta(p_familia text, p_proveedor text, out plantilla text, out origen text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if p_familia is null then return; end if;
  select a.plantilla_tarifa_codigo into plantilla
    from articulo a join plantilla_tarifa t on t.codigo = a.plantilla_tarifa_codigo
   where a.familia_codigo = p_familia and a.proveedor_habitual_codigo = p_proveedor and a.activo and a.fecha_baja is null
   group by 1 having count(*) >= 3 order by count(*) desc, 1 limit 1;
  if plantilla is null then
    select a.plantilla_tarifa_codigo into plantilla
      from articulo a join plantilla_tarifa t on t.codigo = a.plantilla_tarifa_codigo
     where a.familia_codigo = p_familia and a.activo and a.fecha_baja is null
     group by 1 order by count(*) desc, 1 limit 1;
  end if;
  if plantilla is not null then origen := 'similares'; return; end if;
  select f.plantilla_tarifa_codigo into plantilla
    from familia f join plantilla_tarifa t on t.codigo = f.plantilla_tarifa_codigo where f.codigo = p_familia;
  if plantilla is not null then origen := 'familia'; end if;
end $function$;
revoke all on function public.fn_compras_plantilla_propuesta(text, text) from public, anon, authenticated;

-- Rellena las plantillas de la hoja de un pedido (uso interno: la llaman las funciones de familia).
create or replace function public.fn_compras_precio_venta_plantillas(p_tienda text, p_numero integer, p_orden integer default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_prov text;
begin
  select proveedor_codigo into v_prov from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  update pedido_proveedor_precio_venta v
     set plantilla_codigo = x.plantilla, plantilla_origen = x.origen
    from (
      select v2.orden,
             coalesce(pa.codigo, pr.plantilla) as plantilla,
             case when pa.codigo is not null then 'articulo' else pr.origen end as origen
        from pedido_proveedor_precio_venta v2
        left join articulo a on a.codigo_interno = v2.articulo_codigo and v2.tipo <> 'sobrepedido'
        left join plantilla_tarifa pa on pa.codigo = a.plantilla_tarifa_codigo
        left join lateral fn_compras_plantilla_propuesta(v2.familia_codigo, v_prov) pr on true
       where v2.tienda_terminal_codigo = p_tienda and v2.numero = p_numero and (p_orden is null or v2.orden = p_orden)) x
   where v.tienda_terminal_codigo = p_tienda and v.numero = p_numero and v.orden = x.orden
     and v.plantilla_origen is distinct from 'mano';
end $function$;
revoke all on function public.fn_compras_precio_venta_plantillas(text, integer, integer) from public, anon, authenticated;

-- Cambiar la plantilla de una fila a mano.
create or replace function public.fn_compras_precio_venta_plantilla(p_tienda text, p_numero integer, p_orden integer, p_plantilla text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_pl text := nullif(btrim(coalesce(p_plantilla, '')), '');
begin
  if not (fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor')) then
    raise exception 'Sin permiso para cambiar los pedidos de compra.' using errcode = '42501';
  end if;
  if v_pl is not null then
    select codigo into v_pl from plantilla_tarifa where lower(codigo) = lower(v_pl);
    if v_pl is null then raise exception 'La plantilla % no existe. Elige una de la lista.', p_plantilla; end if;
  end if;
  update pedido_proveedor_precio_venta set plantilla_codigo = v_pl, plantilla_origen = case when v_pl is null then null else 'mano' end
   where tienda_terminal_codigo = p_tienda and numero = p_numero and orden = p_orden;
  if not found then raise exception 'Esa fila no existe en la hoja de precios del pedido.'; end if;
  if v_pl is null then perform fn_compras_precio_venta_plantillas(p_tienda, p_numero, p_orden); end if;
  return jsonb_build_object('ok', true, 'plantilla', v_pl);
end $function$;
revoke all on function public.fn_compras_precio_venta_plantilla(text, integer, integer, text) from public, anon;
grant execute on function public.fn_compras_precio_venta_plantilla(text, integer, integer, text) to authenticated;

-- Las dos funciones de familia rellenan también la plantilla.
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.fn_compras_precio_venta_familias(text,integer,jsonb)'::regprocedure) into d;
  if d not like '%fn_compras_precio_venta_plantillas%' then
    n := replace(d, $a$  select count(*) filter (where familia_codigo is not null)$a$,
                    $b$  perform fn_compras_precio_venta_plantillas(p_tienda, p_numero);
  select count(*) filter (where familia_codigo is not null)$b$);
    if n = d then raise exception 'No se encontró el punto a cambiar en fn_compras_precio_venta_familias.'; end if;
    execute n;
  end if;
  select pg_get_functiondef('public.fn_compras_precio_venta_familia(text,integer,integer,text)'::regprocedure) into d;
  if d not like '%fn_compras_precio_venta_plantillas%' then
    n := replace(d, $a$  return jsonb_build_object('ok', true, 'familia', v_fam);$a$,
                    $b$  perform fn_compras_precio_venta_plantillas(p_tienda, p_numero, p_orden);
  return jsonb_build_object('ok', true, 'familia', v_fam);$b$);
    if n = d then raise exception 'No se encontró el punto a cambiar en fn_compras_precio_venta_familia.'; end if;
    execute n;
  end if;
end $$;

-- Los pedidos que aún no están subidos a GeminisWin: se les pone ya.
do $$
declare r record;
begin
  for r in select distinct v.tienda_terminal_codigo t, v.numero n from pedido_proveedor_precio_venta v where v.plantilla_codigo is null loop
    perform fn_compras_precio_venta_plantillas(r.t, r.n::int);
  end loop;
end $$;
