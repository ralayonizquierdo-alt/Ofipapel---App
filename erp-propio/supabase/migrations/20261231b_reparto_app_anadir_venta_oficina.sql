-- Modo oficina de la app (Rober, 31/12/2026): busca la venta como el repartidor, pero no la guarda. Misma función que 20261231_reparto_app_anadir_venta.sql.
create or replace function public.fn_app_rep_anadir_venta(p_token uuid, p_tienda text, p_numero bigint, p_busca text, p_confirmar boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_rep text := reparto_privado.sesion(p_token); r reparto; g reparto_gw_venta; c cliente; o record; v_quien text;
  v_oficina boolean := coalesce((select supervisor from repartidor_pin where repartidor_codigo = v_rep), false);
begin
  -- Modo oficina (Rober, 31/12/2026): puede buscar y ver la venta como el repartidor, pero de momento no se guarda nada.
  if v_oficina and p_confirmar then raise exception 'Modo oficina: no se guarda.'; end if;
  r := reparto_privado.reparto(v_rep, p_tienda, p_numero::integer);
  if not coalesce(r.generado_erp, false) then
    raise exception 'Este reparto viene de GeminisWin: pide en la oficina que te la añadan allí.';
  end if;
  if not v_oficina and reparto_privado.terminado(v_rep, p_tienda, p_numero) is not null then
    raise exception 'Ya pulsaste «He terminado el reparto». Si hay que añadir algo, que te lo abran en la oficina.';
  end if;
  g := reparto_privado.app_venta_buscar(p_busca);
  if g.borrada_gw_en is not null then raise exception 'Esa venta está borrada en GeminisWin.'; end if;
  if exists (select 1 from reparto_linea where tienda_terminal_codigo = p_tienda and numero = p_numero
               and venta_tienda_codigo = g.venta_tienda_codigo and venta_numero = g.venta_numero and estado <> 'anulado') then
    raise exception 'Esa venta ya está en tu reparto.';
  end if;
  select rr.ruta_codigo ruta, l.estado e into o
    from reparto_linea l join reparto rr on rr.tienda_terminal_codigo = l.tienda_terminal_codigo and rr.numero = l.numero
   where l.venta_tienda_codigo = g.venta_tienda_codigo and l.venta_numero = g.venta_numero
     and not (rr.tienda_terminal_codigo = p_tienda and rr.numero = p_numero)
     and ((rr.estado = 2 and l.estado in ('pendiente', 'viene_anterior')) or l.estado in ('entregado', 'liquidado', 'devuelto'))
   order by (l.estado in ('pendiente', 'viene_anterior')) desc limit 1;
  if found then
    if o.e in ('pendiente', 'viene_anterior') then
      raise exception 'Esa venta ya va en la ruta % de hoy: pídele al compañero que te la pase, o cógela si no está.', o.ruta;
    end if;
    raise exception 'Esa venta ya se entregó en otro reparto.';
  end if;
  if exists (select 1 from reparto_linea where venta_tienda_codigo = g.venta_tienda_codigo and venta_numero = g.venta_numero and nulo_en is not null) then
    raise exception 'Esa venta está anulada (nulo). Habla con la oficina.';
  end if;
  if exists (select 1 from reparto_linea where venta_tienda_codigo = g.venta_tienda_codigo and venta_numero = g.venta_numero and quitado_en is not null) then
    raise exception 'La oficina quitó esa venta del reparto. Habla con la oficina.';
  end if;
  if not p_confirmar then
    return jsonb_build_object('vt', g.venta_tienda_codigo, 'vn', g.venta_numero, 'cliente', g.nombre_cliente, 'factura', g.factura_numero,
      'total', g.total, 'poblacion', g.poblacion, 'direccion', g.direccion, 'fecha', g.fecha);
  end if;
  select * into c from cliente where codigo = g.cliente_codigo;
  v_quien := coalesce((select coalesce(nullif(nombre_corto, ''), nombre) from repartidor where codigo = v_rep), v_rep);
  perform set_config('erp.origen', 'App reparto · ' || v_rep || ' · venta ' || g.venta_tienda_codigo || '/' || g.venta_numero || ' añadida a la ruta ' || coalesce(r.ruta_codigo, ''), true);
  insert into reparto_linea (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero, zona_territorial_codigo, contacto, direccion, codigo_postal, poblacion,
                             telefono_fijo, telefono_movil, email, estado, isla, asignado_a, estado_observaciones)
  values (p_tienda, p_numero, g.venta_tienda_codigo, g.venta_numero, c.zona_territorial_codigo,
          coalesce(g.contacto, c.contacto, g.nombre_cliente), coalesce(g.direccion, c.direccion), coalesce(g.codigo_postal, c.codigo_postal), coalesce(g.poblacion, c.poblacion),
          coalesce(g.telefono_fijo, c.telefono_fijo), coalesce(g.telefono_movil, c.telefono_movil), coalesce(g.email, c.email), 'pendiente',
          reparto_privado.erp_es_isla(g.venta_tienda_codigo, g.venta_numero),
          case when not v_oficina and r.repartidor_codigo is distinct from v_rep then v_rep end,
          case when v_oficina then 'Añadida desde la app (modo oficina) por ' else 'Añadida desde la app por ' end || v_quien)
  on conflict (tienda_terminal_codigo, numero, venta_tienda_codigo, venta_numero)
    do update set estado = 'pendiente', actualizado_en = now(), asignado_a = excluded.asignado_a, estado_observaciones = excluded.estado_observaciones
    where reparto_linea.estado = 'anulado';
  return jsonb_build_object('ok', true, 'vt', g.venta_tienda_codigo, 'vn', g.venta_numero, 'cliente', g.nombre_cliente, 'factura', g.factura_numero, 'total', g.total);
end $$;
