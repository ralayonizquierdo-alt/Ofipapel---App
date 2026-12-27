-- Acuerdos de precios: el detalle trae también el precio de hoy del artículo en las tarifas 1, 2, 3 y 6 (Rober,
-- 27/12/2026), para poder renovar un artículo «a precio de tarifa» en lugar de con un margen.
create or replace function public.fn_acuerdo_precio_detalle(p_codigo text)
returns setof jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/acuerdos-precios') then raise exception 'No tienes permiso de Acuerdos de precios.' using errcode = '42501'; end if;
  return query
  select jsonb_build_object('articulo', l.articulo_codigo, 'descripcion', l.descripcion, 'precio', l.precio,
           'coste_acuerdo', l.coste_acuerdo, 'coste_hoy', l.coste_hoy, 'de_baja', l.de_baja, 'cantidad', l.cantidad,
           'tarifas', (select jsonb_object_agg(n.nivel_tarifa::text, n.pvp) from articulo_precio_nivel n
                        where n.articulo_codigo = l.articulo_codigo and n.nivel_tarifa in (1, 2, 3, 6) and n.pvp > 0))
    from reparto_privado.acuerdo_lineas(p_codigo) l
   order by l.descripcion;
end $$;
revoke all on function public.fn_acuerdo_precio_detalle(text) from public, anon;
grant execute on function public.fn_acuerdo_precio_detalle(text) to authenticated;
