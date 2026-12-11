-- Pedidos a proveedor: el almacén por defecto es SIEMPRE el 04 (OFIPAPEL, S.L.), nunca los de Aliz (Rober, 7/12/2026).
-- Antes salía del almacén de la tienda del pedido, y la tienda 01 «Tienda Principal» apunta al 01 «PAPELERIA ALIZ-1».
-- Solo cambia la línea que elige el almacén en fn_compras_crear_pedido (NEXA, Gestor) y fn_compras_importar_pedido
-- (documento del proveedor); si se pasa p_almacen, manda ese.
do $mig$
declare
  f text;
  d text;
  viejo constant text := 'v_almacen := coalesce(nullif(p_almacen, ''''), (select t.almacen_codigo from tienda_terminal t where t.codigo = p_tienda));';
  nuevo constant text := 'v_almacen := coalesce(nullif(p_almacen, ''''), ''04'');  -- siempre el 04 por defecto (Rober, 7/12/2026)';
begin
  foreach f in array array['public.fn_compras_crear_pedido(text,jsonb,text,text,text)', 'public.fn_compras_importar_pedido(text,jsonb,text,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position(viejo in d) = 0 then
      if position(nuevo in d) > 0 then continue; end if;
      raise exception 'No encuentro la línea del almacén en %', f;
    end if;
    execute replace(d, viejo, nuevo);
  end loop;
end $mig$;
