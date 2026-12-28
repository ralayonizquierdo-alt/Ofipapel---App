-- Pedido ya confirmado al que la factura o el albarán le trae menos género (Rober, 28/12/2026).
-- Desde «Propuestas de proveedor» se manda a Gemma el encargo de confirmar la compra de GeminisWin menos las líneas
-- marcadas, que se quedan pendientes en un pedido nuevo (skill «ajustar-pedido-a-factura-geminiswin»).
-- Lo que no se quiera dejar pendiente se desmarca: eso lo quita Rober a mano. El ERP no escribe en GeminisWin.
alter table public.correo_proveedor_documento
  add column if not exists cambios_gemma_en timestamptz,
  add column if not exists cambios_gemma_orden bigint;

create or replace function public.fn_compras_cambios_a_gemma(p_documento bigint, p_pendientes jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  d record; v_compra text; v_texto text; v_lineas jsonb := '[]'::jsonb; v_lista text := ''; v_orden bigint;
  x record; v_cant numeric; v_prov text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select * into d from correo_proveedor_documento where id = p_documento for update;
  if not found then raise exception 'No existe el documento %.', p_documento; end if;
  if d.tipo not in ('albaran', 'factura') then raise exception 'Solo vale para un albarán o una factura.'; end if;
  if d.comprobacion is null or d.pedido_numero is null then raise exception 'El documento no está comparado con ningún pedido.'; end if;
  if d.cambios_gemma_orden is not null and exists (select 1 from agente_orden o where o.id = d.cambios_gemma_orden and o.estado = 'pendiente') then
    raise exception 'Este encargo ya está en la cola de Gemma (orden %).', d.cambios_gemma_orden;
  end if;
  if d.pedido_origen = 'ERP' then
    select e.compra_gw into v_compra from compra_pedido_gw_envio e
     where e.tienda_terminal_codigo = d.pedido_tienda and e.numero = d.pedido_numero and e.estado = 'subido' and e.compra_gw ~ '^\d+$'
     order by e.id desc limit 1;
    if v_compra is null then raise exception 'El pedido % todavía no está subido a GeminisWin: no hay compra que cambiar.', d.pedido_numero; end if;
  else
    v_compra := d.pedido_numero::text;
  end if;
  for x in
    select q.t, l.value as j
      from jsonb_array_elements(coalesce(p_pendientes, '[]'::jsonb)) p
      join lateral (select p->>'t' t, (p->>'n')::int n) q on q.t in ('faltan', 'menos')
      join lateral jsonb_array_elements(coalesce(d.comprobacion->q.t, '[]'::jsonb)) l on (l.value->>'n')::int = q.n
  loop
    v_cant := (x.j->>'pedido')::numeric - coalesce((x.j->>'servido')::numeric, 0);
    continue when v_cant <= 0;
    v_lineas := v_lineas || jsonb_build_object('articulo', x.j->>'articulo', 'referencia', x.j->>'referencia',
                                               'descripcion', x.j->>'descripcion', 'pendiente', v_cant,
                                               'pedido', (x.j->>'pedido')::numeric, 'servido', coalesce((x.j->>'servido')::numeric, 0));
    v_lista := v_lista || E'\n· artículo ' || coalesce(x.j->>'articulo', '?') || ' (ref. ' || coalesce(x.j->>'referencia', '?') || ') '
               || coalesce(x.j->>'descripcion', '') || ': pedidas ' || trim(to_char((x.j->>'pedido')::numeric, 'FM999999990.###'), '.')
               || ', llegan ' || trim(to_char(coalesce((x.j->>'servido')::numeric, 0), 'FM999999990.###'), '.')
               || ', quedan pendientes ' || trim(to_char(v_cant, 'FM999999990.###'), '.');
  end loop;
  if jsonb_array_length(v_lineas) = 0 then raise exception 'No has marcado ninguna línea para dejar pendiente.'; end if;
  select nombre into v_prov from proveedor where codigo = d.proveedor_codigo;
  v_texto := 'Compra ' || v_compra || ' de GeminisWin (proveedor ' || coalesce(d.proveedor_codigo, '?') || coalesce(' ' || v_prov, '')
    || '). Ha llegado ' || case d.tipo when 'factura' then 'la factura ' else 'el albarán ' end || coalesce(d.documento_numero, '')
    || ' y no trae todo. Usa la skill «ajustar-pedido-a-factura-geminiswin» (pedido ya confirmado que se ajusta a la factura): confirma el resto de la compra menos estas líneas, que se quedan pendientes en un pedido nuevo:'
    || v_lista || E'\nCuando termines, apunta en el resultado el número del pedido nuevo.';
  insert into agente_orden (agente, orden, parametros)
  values ('geminis_pc', 'encargo', jsonb_build_object('texto', v_texto, 'tipo', 'compra_pendientes', 'compra', v_compra,
          'documento', d.id, 'lineas', v_lineas))
  returning id into v_orden;
  update correo_proveedor_documento set cambios_gemma_en = now(), cambios_gemma_orden = v_orden where id = d.id;
  return jsonb_build_object('ok', true, 'orden', v_orden, 'compra', v_compra, 'lineas', jsonb_array_length(v_lineas));
end $function$;
revoke all on function public.fn_compras_cambios_a_gemma(bigint, jsonb) from public, anon;
grant execute on function public.fn_compras_cambios_a_gemma(bigint, jsonb) to authenticated;
