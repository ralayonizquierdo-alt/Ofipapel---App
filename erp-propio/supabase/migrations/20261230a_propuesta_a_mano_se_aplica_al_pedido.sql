-- Una propuesta subida a mano (PDF) y confirmada no tocaba el pedido: se guardaba la decisión y nada más, así que el
-- pedido seguía «pendiente», con los precios viejos, y en «Pedidos hechos» salía «esperando la propuesta»
-- (Rober, 29/12/2026, pedido 01-68). Ahora, al confirmarla, hace lo mismo que la propuesta que llega por correo:
-- pone en el pedido las cantidades y precios aceptados, quita lo que el proveedor no sirve y deja el pedido confirmado.
alter table public.compra_propuesta add column if not exists aplicada_en timestamptz;
comment on column public.compra_propuesta.aplicada_en is 'Cuándo se pasaron al pedido los precios y cantidades de esta propuesta confirmada.';

create or replace function public.fn_compras_propuesta_aplicar(p_id bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v compra_propuesta;
  v_estado text;
  l jsonb;
  v_art text; v_tipo text;
  v_cant numeric; v_precio numeric; v_dto numeric;
  v_linea int; v_es_nuevo boolean;
  v_cambiadas int := 0; v_quitadas int := 0; v_fuera int := 0; v_sin_casar int := 0;
  n int;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select * into v from compra_propuesta where id = p_id for update;
  if v.id is null then raise exception 'No existe la propuesta %.', p_id; end if;
  if v.estado <> 'confirmada' then raise exception 'Solo se aplica al pedido una propuesta confirmada.'; end if;
  if v.aplicada_en is not null then return jsonb_build_object('ya', true); end if;
  select estado into v_estado from pedido_proveedor
   where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero for update;
  if v_estado is null then raise exception 'No encuentro el pedido %.', v.pedido_numero; end if;
  if v_estado not in ('pendiente', 'confirmado') then raise exception 'El pedido está «%»: ya no se cambia.', v_estado; end if;

  for l in select x from jsonb_array_elements(v.lineas) x loop
    v_tipo := l->>'tipo';
    -- Lo que el proveedor añade por su cuenta (portes, canon LPI en línea aparte…) no se mete solo en el pedido.
    if v_tipo = 'no_pedido' or l->>'linea_pedido' is null then v_fuera := v_fuera + 1; continue; end if;
    v_art := nullif(l->>'articulo_codigo', '');
    v_linea := null; v_es_nuevo := false;
    if v_art is not null then
      select min(linea), count(*) into v_linea, n from pedido_proveedor_linea
       where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero and articulo_codigo = v_art;
      if n <> 1 then v_linea := null; end if;
    else
      select min(linea), count(*) into v_linea, n from pedido_proveedor_linea_sin_alta
       where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero
         and upper(btrim(coalesce(descripcion_proveedor, descripcion, ''))) = upper(btrim(coalesce(l->>'descripcion_pedido', '')))
         and btrim(coalesce(l->>'descripcion_pedido', '')) <> '';
      if n <> 1 then v_linea := null; end if;
      v_es_nuevo := true;
    end if;
    if v_linea is null then v_sin_casar := v_sin_casar + 1; continue; end if;

    v_cant := nullif(l->>'cant_propuesta', '')::numeric;
    if v_tipo in ('falta', 'sin_stock') or v_cant = 0 then
      if v_es_nuevo then
        delete from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero and linea = v_linea;
      else
        delete from pedido_proveedor_linea where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero and linea = v_linea;
      end if;
      v_quitadas := v_quitadas + 1;
      continue;
    end if;
    v_precio := coalesce(nullif(l->>'precio_propuesto', '')::numeric, nullif(l->>'neto_propuesto', '')::numeric);
    v_dto := case when nullif(l->>'precio_propuesto', '') is not null then coalesce(nullif(l->>'dto_propuesto', '')::numeric, 0) else 0 end;
    if v_es_nuevo then
      update pedido_proveedor_linea_sin_alta
         set cantidad = coalesce(v_cant, cantidad), precio = coalesce(v_precio, precio),
             descuento_pct = case when v_precio is null then descuento_pct else v_dto end
       where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero and linea = v_linea
         and (cantidad is distinct from coalesce(v_cant, cantidad) or precio is distinct from coalesce(v_precio, precio)
              or coalesce(descuento_pct, 0) is distinct from case when v_precio is null then coalesce(descuento_pct, 0) else v_dto end);
    else
      update pedido_proveedor_linea
         set total_unidades = case when v_cant is null then total_unidades when total_unidades is null or total_unidades = cantidad then v_cant else total_unidades end,
             cantidad = coalesce(v_cant, cantidad), precio_compra = coalesce(v_precio, precio_compra),
             descuento_pct = case when v_precio is null then descuento_pct else v_dto end,
             coste_neto = case when v_precio is null then coste_neto else round(v_precio * (1 - v_dto / 100), 3) end
       where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero and linea = v_linea
         and (cantidad is distinct from coalesce(v_cant, cantidad) or precio_compra is distinct from coalesce(v_precio, precio_compra)
              or coalesce(descuento_pct, 0) is distinct from case when v_precio is null then coalesce(descuento_pct, 0) else v_dto end);
    end if;
    get diagnostics n = row_count;
    v_cambiadas := v_cambiadas + n;
  end loop;

  if v_estado = 'pendiente' then
    update pedido_proveedor set estado = 'confirmado'
     where tienda_terminal_codigo = v.pedido_tienda and numero = v.pedido_numero;
  end if;
  update compra_propuesta set aplicada_en = now() where id = p_id;
  return jsonb_build_object('tienda', v.pedido_tienda, 'numero', v.pedido_numero, 'cambiadas', v_cambiadas,
                            'quitadas', v_quitadas, 'fuera_del_pedido', v_fuera, 'sin_casar', v_sin_casar);
end $function$;
revoke all on function public.fn_compras_propuesta_aplicar(bigint) from public, anon;
grant execute on function public.fn_compras_propuesta_aplicar(bigint) to authenticated;

-- Confirmar la propuesta la aplica en el mismo paso.
do $$
declare s text; v text;
begin
  s := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'fn_compras_propuesta_responder'));
  if position('fn_compras_propuesta_aplicar' in s) > 0 then return; end if;
  v := E'   where id = p_id;\n  return jsonb_build_object(''ok'', true, ''correo_id'', v_correo,';
  if position(v in s) = 0 then raise exception 'responder: no encuentro el final'; end if;
  s := replace(s, v, E'   where id = p_id;\n  if p_tipo = ''confirmar'' then\n    return jsonb_build_object(''ok'', true, ''correo_id'', v_correo, ''estado'', ''confirmada'', ''pedido'', fn_compras_propuesta_aplicar(p_id));\n  end if;\n  return jsonb_build_object(''ok'', true, ''correo_id'', v_correo,');
  execute s;
end $$;
