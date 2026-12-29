-- Un pedido ya subido a GeminisWin que cambia después (lo aceptado al comparar con la factura) no llegaba a Gemma:
-- «mandar a Gemma» solo archivaba el Excel (Rober, 30/12/2026, Poessa, pedido 01-52). Ahora se le encarga cambiar la compra
-- y el pedido queda marcado como «cambios pendientes» hasta que la copia de GeminisWin vuelve a coincidir.
alter table public.compra_pedido_gw_envio add column if not exists cambios_pedidos_en timestamptz, add column if not exists cambios_orden bigint;

create or replace function public.fn_compras_gw_pedir_cambios(p_tienda text, p_numero bigint) returns jsonb
 language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare e record; g record; p record; x record; v_lista text := ''; v_n int := 0; v_orden bigint; v_texto text; v_prov text; v_par jsonb;
  f text := 'FM999999990.00##';
begin
  select * into e from compra_pedido_gw_envio where tienda_terminal_codigo = p_tienda and numero = p_numero and estado = 'subido' and compra_gw ~ '^\d+$'
   order by id desc limit 1;
  if not found then return jsonb_build_object('cambios', 0); end if;
  select * into g from gw_pedido_proveedor where numero = e.compra_gw::bigint and proveedor_codigo = e.proveedor_codigo order by fecha_hora desc limit 1;
  if not found then return jsonb_build_object('cambios', 0); end if;
  select * into p from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  for x in
    select coalesce(a.art, b.art) art, coalesce(a.des, b.des) des, a.cant ec, a.precio ep, a.dto ed, a.neto en, b.cant gc, b.precio gp
      from (select articulo_codigo art, min(descripcion) des, sum(cantidad) cant, max(precio_compra) precio, max(descuento_pct) dto, max(coste_neto) neto
              from pedido_proveedor_linea where tienda_terminal_codigo = p_tienda and numero = p_numero and articulo_codigo is not null group by 1) a
      full join (select articulo_codigo art, min(descripcion) des, sum(cantidad) cant, max(precio_compra) precio
                   from gw_pedido_proveedor_linea where oficina = g.oficina and numero = g.numero group by 1) b on b.art = a.art
     where a.art is null or b.art is null or a.cant <> b.cant or abs(a.precio - b.precio) > 0.005
     order by 2
  loop
    v_n := v_n + 1;
    v_lista := v_lista || E'\n· artículo ' || x.art || ' ' || coalesce(x.des, '') || ': ' ||
      case when x.gc is null then 'AÑADIR la línea: ' || trim(to_char(x.ec, f), '.') || ' uds. a ' || to_char(x.ep, f) || ', dto. ' || to_char(coalesce(x.ed, 0), f) || ' % (neto ' || to_char(coalesce(x.en, x.ep), f) || ')'
           when x.ec is null then 'QUITAR la línea (ya no está en el pedido)'
           else concat_ws('; ',
             case when x.ec <> x.gc then 'cantidad: de ' || to_char(x.gc, f) || ' a ' || to_char(x.ec, f) end,
             case when abs(x.ep - x.gp) > 0.005 then 'precio: en GeminisWin ' || to_char(x.gp, f) || '; debe quedar ' || to_char(x.ep, f) || ' con dto. ' || to_char(coalesce(x.ed, 0), f) || ' % (neto ' || to_char(coalesce(x.en, x.ep), f) || ')' end)
      end;
  end loop;
  if v_n = 0 and abs(coalesce(g.total, 0) - coalesce(p.total, 0)) <= 0.5 then
    update compra_pedido_gw_envio set cambios_pedidos_en = null where id = e.id and cambios_pedidos_en is not null;
    return jsonb_build_object('cambios', 0);
  end if;
  select nombre into v_prov from proveedor where codigo = e.proveedor_codigo;
  v_texto := 'Compra ' || e.compra_gw || ' de GeminisWin (proveedor ' || e.proveedor_codigo || coalesce(' ' || v_prov, '') || '). El pedido ' || p_numero
    || ' del ERP ha cambiado después de subirlo: es lo aceptado al compararlo con el documento del proveedor. Usa la skill «ajustar-pedido-a-factura-geminiswin» y deja la compra así:'
    || case when v_n = 0 then E'\n· Las líneas coinciden en cantidad y precio, pero el total no: revisa descuentos, IGIC y canon.' else v_lista end
    || E'\nTotal con IGIC que debe quedar: ' || to_char(p.total, f) || ' (en GeminisWin ahora, según la copia del ERP: ' || to_char(g.total, f)
    || '). No toques las demás líneas. Cuando termines, apunta en el resultado lo que has cambiado.';
  v_par := jsonb_build_object('texto', v_texto, 'tipo', 'compra_cambios', 'compra', e.compra_gw, 'pedido_erp', p_numero, 'lineas', v_n);
  select id into v_orden from agente_orden where agente = 'geminis_pc' and orden = 'encargo' and estado = 'pendiente'
     and parametros->>'tipo' = 'compra_cambios' and parametros->>'compra' = e.compra_gw limit 1;
  if v_orden is not null then
    update agente_orden set parametros = v_par where id = v_orden;
  else
    insert into agente_orden (agente, orden, parametros) values ('geminis_pc', 'encargo', v_par) returning id into v_orden;
  end if;
  update compra_pedido_gw_envio set cambios_pedidos_en = now(), cambios_orden = v_orden where id = e.id;
  return jsonb_build_object('cambios', greatest(v_n, 1), 'orden', v_orden, 'compra', e.compra_gw);
end $$;
revoke all on function public.fn_compras_gw_pedir_cambios(text, bigint) from public, anon, authenticated;

-- La marca se quita sola cuando la copia de GeminisWin vuelve a coincidir con el pedido.
create or replace function public.fn_compras_gw_cambios_hechos() returns int
 language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare e record; v_n int := 0;
begin
  for e in select x.id, x.tienda_terminal_codigo t, x.numero n, x.compra_gw, x.proveedor_codigo from compra_pedido_gw_envio x where x.cambios_pedidos_en is not null and x.compra_gw ~ '^\d+$' loop
    if exists (
      select 1 from gw_pedido_proveedor g join pedido_proveedor p on p.tienda_terminal_codigo = e.t and p.numero = e.n
       where g.numero = e.compra_gw::bigint and g.proveedor_codigo = e.proveedor_codigo and abs(coalesce(g.total, 0) - coalesce(p.total, 0)) <= 0.5
         and not exists (
           select 1 from (select articulo_codigo art, sum(cantidad) cant from pedido_proveedor_linea where tienda_terminal_codigo = e.t and numero = e.n and articulo_codigo is not null group by 1) a
             full join (select articulo_codigo art, sum(cantidad) cant from gw_pedido_proveedor_linea l where l.oficina = g.oficina and l.numero = g.numero group by 1) b on b.art = a.art
            where a.art is null or b.art is null or a.cant <> b.cant)
    ) then
      update compra_pedido_gw_envio set cambios_pedidos_en = null where id = e.id;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.fn_compras_gw_cambios_hechos() from public, anon, authenticated;
select cron.schedule('erp_compras_gw_cambios_hechos', '*/10 * * * *', 'select public.fn_compras_gw_cambios_hechos()');

create or replace function public.fn_compras_gw_encolar(p_tienda text, p_numero bigint, p_archivo text, p_nombre text, p_lineas integer, p_total numeric, p_nuevos integer default 0)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_prov text; v_id bigint; v_estado text := 'pendiente'; v_cambios jsonb := '{}'::jsonb;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  select proveedor_codigo into v_prov from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if v_prov is null then raise exception 'No existe el pedido %.', p_numero; end if;
  if p_archivo !~ '^\d{4}-\d{2}/[0-9a-f-]{36}\.xls$' then raise exception 'Ruta de fichero no válida.'; end if;
  if exists (select 1 from compra_pedido_gw_envio where tienda_terminal_codigo = p_tienda and numero = p_numero and estado = 'subido') then
    v_estado := 'repetido';
  else
    update compra_pedido_gw_envio set estado = 'sustituido', resultado = 'Sustituido por un Excel más reciente del mismo pedido.'
     where tienda_terminal_codigo = p_tienda and numero = p_numero and estado in ('pendiente', 'error');
  end if;
  insert into compra_pedido_gw_envio (tienda_terminal_codigo, numero, proveedor_codigo, archivo, nombre, lineas, total, nuevos, estado)
  values (p_tienda, p_numero, v_prov, p_archivo, left(regexp_replace(p_nombre, '[\\/:*?"<>|]+', '-', 'g'), 120),
          greatest(coalesce(p_lineas, 0), 0), round(coalesce(p_total, 0), 2), greatest(coalesce(p_nuevos, 0), 0), v_estado)
  returning id into v_id;
  if v_estado = 'repetido' then v_cambios := fn_compras_gw_pedir_cambios(p_tienda, p_numero); end if;
  return jsonb_build_object('id', v_id, 'estado', v_estado) || v_cambios;
end $function$;
