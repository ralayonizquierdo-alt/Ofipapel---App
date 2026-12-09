-- Casilla «Sube a la web» en los pedidos a proveedor (Rober, 09/12/2026): no todo lo que se pide va a la web (bajo pedido,
-- campañas de clientes, proveedores que no se suben). Los artículos NUEVOS de un pedido (sin dar de alta) llevan su
-- casilla, una a una o todas a la vez; el Fotógrafo solo coge las marcadas. Los ya dados de alta siguen mandando por la
-- casilla web de su ficha (viene de GeminisWin).
alter table public.pedido_proveedor_linea_sin_alta add column if not exists subir_web boolean not null default true;

-- El Fotógrafo solo recoge los marcados.
create or replace function public.fn_fotografo_recoger()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare n int;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
  select distinct on (p.proveedor_codigo, fn_ref_normal(s.referencia))
         'nuevo', p.proveedor_codigo, s.referencia,
         case when s.ean ~ '^\d{12,14}$' and s.ean !~ '^84000' then s.ean end,
         nullif(coalesce(s.descripcion, s.descripcion_proveedor), ''), nullif(s.marca_codigo, ''), 'compra', 'Fotógrafo (pedido ' || s.numero || ')'
    from pedido_proveedor_linea_sin_alta s
    join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
   where fn_ref_normal(s.referencia) is not null and p.proveedor_codigo is not null
     and s.subir_web
     and p.fecha_hora > now() - interval '60 days'
   order by p.proveedor_codigo, fn_ref_normal(s.referencia), s.numero desc
  on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

-- Marcar / desmarcar (p_lineas null = todas las del pedido). Al desmarcar, lo que el Fotógrafo aún no ha escrito se
-- descarta; al volver a marcar, lo descartado vuelve a buscarse.
create or replace function public.fn_pedido_lineas_web(p_tienda text, p_numero bigint, p_lineas integer[], p_web boolean)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_prov text; v_n int;
begin
  if not fn_puede('/pedidos-proveedor') and not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select proveedor_codigo into v_prov from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if not found then raise exception 'No encuentro el pedido %/%.', p_tienda, p_numero; end if;
  update pedido_proveedor_linea_sin_alta s set subir_web = p_web
   where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero and (p_lineas is null or s.linea = any (p_lineas));
  get diagnostics v_n = row_count;
  if p_web then
    update foto_articulo_nuevo f set estado = 'sin_foto'
      from pedido_proveedor_linea_sin_alta s
     where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero and (p_lineas is null or s.linea = any (p_lineas))
       and f.tipo = 'nuevo' and f.proveedor_codigo = v_prov and f.ref_normal = fn_ref_normal(s.referencia) and f.estado = 'descartada';
    perform fn_fotografo_recoger();
  else
    update foto_articulo_nuevo f set estado = 'descartada'
      from pedido_proveedor_linea_sin_alta s
     where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero and (p_lineas is null or s.linea = any (p_lineas))
       and f.tipo = 'nuevo' and f.proveedor_codigo = v_prov and f.ref_normal = fn_ref_normal(s.referencia)
       and f.estado in ('sin_foto', 'revisar', 'aprobada');
  end if;
  return jsonb_build_object('ok', true, 'lineas', v_n);
end $$;
revoke all on function public.fn_pedido_lineas_web(text, bigint, integer[], boolean) from public, anon;
grant execute on function public.fn_pedido_lineas_web(text, bigint, integer[], boolean) to authenticated;
notify pgrst, 'reload schema';
