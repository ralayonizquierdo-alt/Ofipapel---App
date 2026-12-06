-- La app de reparto enseña los artículos de cada pedido (Rober, 6/12/2026: «que el repartidor pueda ver qué artículos
-- contiene cada reparto»). Sale de la copia de las líneas de venta de GeminisWin (gw_venta_linea). Sin precios: solo
-- qué es y cuántos. Solo de un pedido que esté en una ruta que ese repartidor puede abrir (la misma comprobación que
-- al abrir la ruta).
create or replace function public.fn_app_rep_articulos(p_token uuid, p_tienda text, p_numero integer, p_vt text, p_vn bigint)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_rep text := reparto_privado.sesion(p_token); r reparto;
begin
  r := reparto_privado.reparto(v_rep, p_tienda, p_numero);
  if not exists (select 1 from reparto_linea where tienda_terminal_codigo = r.tienda_terminal_codigo and numero = r.numero
                    and venta_tienda_codigo = p_vt and venta_numero = p_vn) then
    raise exception 'Ese pedido no está en esta ruta.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('codigo', nullif(btrim(coalesce(l.codigo_venta, l.articulo_codigo)), ''),
                                        'descripcion', coalesce(nullif(btrim(l.descripcion), ''), l.articulo_codigo),
                                        'cantidad', coalesce(l.total_unidades, l.cantidad))
                     order by l.linea)
      from gw_venta_linea l
     where l.oficina = p_vt and l.id_venta = p_vn and coalesce(l.cantidad, 0) <> 0), '[]'::jsonb);
end $function$;
revoke all on function public.fn_app_rep_articulos(uuid, text, integer, text, bigint) from public;
grant execute on function public.fn_app_rep_articulos(uuid, text, integer, text, bigint) to anon, authenticated;
