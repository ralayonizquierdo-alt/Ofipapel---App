-- Un repartidor coge él solo pedidos de la ruta de un compañero que hoy no está (Rober, 14/12/2026: Carlos libre, Antonio
-- se llevó pedidos de la ruta 4 y tuvo que llamar a la oficina porque nadie podía aceptar el cambio). «No está» = no hay
-- titular, o el titular no ha marcado nada en esa ruta y está en otra o no tiene la app abierta (titular_en_otra). Si el
-- compañero sí está, se sigue haciendo como siempre: él lo ofrece y el otro acepta.

-- Pedidos sin entregar de otra ruta abierta de hoy, y si se pueden coger directamente.
create or replace function public.fn_app_rep_coger_lista(p_token uuid, p_tienda text, p_numero bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); r reparto;
begin
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if not found or r.estado <> 2 then raise exception 'Esa ruta ya no está abierta.'; end if;
  return jsonb_build_object(
    'repartidor', (select coalesce(nullif(nombre_corto, ''), nombre) from repartidor where codigo = r.repartidor_codigo),
    'libre', r.repartidor_codigo is null or reparto_privado.titular_en_otra(r),
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object('vt', l.venta_tienda_codigo, 'vn', l.venta_numero,
                                          'cliente', coalesce(v.nombre_cliente, l.contacto, ''), 'direccion', l.direccion, 'poblacion', l.poblacion,
                                          'bultos', l.bultos, 'total', v.total) order by l.orden, l.venta_numero)
        from reparto_linea l left join reparto_gw_venta v on v.venta_tienda_codigo = l.venta_tienda_codigo and v.venta_numero = l.venta_numero
       where l.tienda_terminal_codigo = p_tienda and l.numero = p_numero and l.estado in ('pendiente', 'viene_anterior')
         and not exists (select 1 from reparto_traspaso t where t.tienda_terminal_codigo = l.tienda_terminal_codigo and t.numero = l.numero
                            and t.venta_tienda_codigo = l.venta_tienda_codigo and t.venta_numero = l.venta_numero and t.estado in ('propuesto', 'aceptado'))),
      '[]'::jsonb));
end $$;
grant execute on function public.fn_app_rep_coger_lista(uuid, text, bigint) to anon, authenticated;

-- Pasa ese pedido a mi ruta, sin que nadie tenga que aceptarlo (queda apuntado en reparto_traspaso como aceptado).
create or replace function public.fn_app_rep_coger(p_token uuid, p_tienda text, p_numero bigint, p_vt text, p_vn bigint,
                                                   p_dest_tienda text, p_dest_numero bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); r reparto; v_id bigint; v_quien text;
begin
  perform reparto_privado.reparto(v_rep, p_dest_tienda, p_dest_numero::integer);  -- el destino tiene que ser mío
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found or r.estado <> 2 then raise exception 'Esa ruta ya no está abierta.'; end if;
  if (p_tienda, p_numero) = (p_dest_tienda, p_dest_numero) then raise exception 'Es tu misma ruta.'; end if;
  v_quien := (select coalesce(nullif(nombre_corto, ''), nombre) from repartidor where codigo = r.repartidor_codigo);
  if r.repartidor_codigo is not null and not reparto_privado.titular_en_otra(r) then
    raise exception '% está trabajando en esa ruta: pídele que te lo pase desde su app.', v_quien;
  end if;
  if not exists (select 1 from reparto_linea where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt
                    and venta_numero = p_vn and estado in ('pendiente', 'viene_anterior')) then
    raise exception 'Ese pedido ya no está pendiente en esa ruta.';
  end if;
  if exists (select 1 from reparto_traspaso where tienda_terminal_codigo = p_tienda and numero = p_numero and venta_tienda_codigo = p_vt
               and venta_numero = p_vn and estado in ('propuesto', 'aceptado')) then
    raise exception 'Ese pedido ya está ofrecido o pasado a otra ruta.';
  end if;
  insert into reparto_traspaso (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, de_repartidor, a_tienda, a_numero,
                                a_repartidor, estado, motivo, respuesta, resuelto_en)
  values (p_tienda, p_numero, p_vt, p_vn, coalesce(r.repartidor_codigo, v_rep), p_dest_tienda, p_dest_numero, v_rep, 'aceptado',
          'Cogido desde la app: ' || coalesce(v_quien, 'la ruta no tenía repartidor') || ' no estaba', 'Sin aceptar: el titular no estaba', now())
  returning id into v_id;
  if not reparto_privado.traspaso_mover(v_id) then raise exception 'No se pudo pasar el pedido a tu ruta. Avisa en la oficina.'; end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.fn_app_rep_coger(uuid, text, bigint, text, bigint, text, bigint) to anon, authenticated;
