-- Aviso de artículos que suben a la web duplicados (Rober, 20/12/2026). Los productos de Integral Informática
-- (Mándatelo) ya salen en ofipapel.net por un módulo suyo; si además subimos el nuestro, sale dos veces y con dos
-- precios (visto con el CR0801: 21,90 € el nuestro y 30,69 € el del módulo). El ERP solo AVISA: se arregla en GeminisWin.

alter table public.compra_proveedor_factura_pedido add column if not exists web_por_modulo boolean not null default false;
alter table public.compra_proveedor_factura_pedido add column if not exists web_familias_permitidas text[] not null default '{}';
comment on column public.compra_proveedor_factura_pedido.web_por_modulo is 'Los productos de este proveedor ya salen en ofipapel.net por un módulo suyo: los artículos que le compramos NO deben subir a la web (saldrían duplicados).';
comment on column public.compra_proveedor_factura_pedido.web_familias_permitidas is 'Familias de este proveedor que sí pueden subir a la web (p. ej. regalos promocionales).';
update public.compra_proveedor_factura_pedido set web_por_modulo = true, web_familias_permitidas = '{055050}' where proveedor_codigo = '50403';

create or replace function public.fn_compras_web_duplicados()
returns table (articulo_codigo text, referencia text, descripcion text, pvp numeric, familia_codigo text, familia text,
               proveedor_codigo text, proveedor_nombre text, ultima_compra date)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso para el Gestor de Pedidos 2.0.' using errcode = '42501'; end if;
  return query
    select a.codigo_interno::text, regexp_replace(coalesce(ap.codigo_compra, ''), '^C-', '')::text, a.descripcion::text, a.pvp::numeric,
           a.familia_codigo::text, f.descripcion::text, g.proveedor_codigo::text, pr.nombre::text, ap.ultima_compra_fecha::date
      from compra_proveedor_factura_pedido g
      join articulo a on a.proveedor_habitual_codigo = g.proveedor_codigo
      left join articulo_proveedor ap on ap.articulo_codigo = a.codigo_interno and ap.proveedor_codigo = g.proveedor_codigo
      left join familia f on f.codigo = a.familia_codigo
      left join proveedor pr on pr.codigo = g.proveedor_codigo
     where g.web_por_modulo
       and a.codigo_interno not like '00003%' and a.fecha_baja is null and coalesce(a.activo, true)
       and a.web_publicado and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
       and f.web_fecha_baja is null
       and not (a.familia_codigo = any (g.web_familias_permitidas))
     order by ap.ultima_compra_fecha desc nulls last, a.codigo_interno;
end $function$;
revoke all on function public.fn_compras_web_duplicados() from public, anon;
grant execute on function public.fn_compras_web_duplicados() to authenticated, service_role;
