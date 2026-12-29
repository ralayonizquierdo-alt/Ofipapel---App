-- Un Excel «repetido» (pedido ya subido) guarda también el número de la compra de GeminisWin: sin él, «Pedidos hechos»
-- dejaba de unir el pedido con su compra y salían dos filas (Rober, 30/12/2026, Poessa 01-52).
do $$ declare d text; begin
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'fn_compras_gw_encolar';
  if position('la compra del envío subido' in d) = 0 then
    execute replace(d, 'if v_estado = ''repetido'' then v_cambios :=',
      '-- la compra del envío subido' || chr(10) ||
      '  if v_estado = ''repetido'' then update compra_pedido_gw_envio r set compra_gw = (select s.compra_gw from compra_pedido_gw_envio s where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero and s.estado = ''subido'' order by s.id desc limit 1) where r.id = v_id; end if;' || chr(10) ||
      '  if v_estado = ''repetido'' then v_cambios :=');
  end if;
end $$;
update compra_pedido_gw_envio r set compra_gw = (select s.compra_gw from compra_pedido_gw_envio s where s.tienda_terminal_codigo = r.tienda_terminal_codigo and s.numero = r.numero and s.estado = 'subido' order by s.id desc limit 1)
 where r.estado = 'repetido' and r.compra_gw is null;
