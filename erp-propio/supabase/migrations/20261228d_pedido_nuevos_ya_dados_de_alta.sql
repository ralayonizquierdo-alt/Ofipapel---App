-- Un artículo «nuevo» del pedido deja de serlo cuando GeminisWin ya le ha dado código (Rober, 28/12/2026).
-- Caso: Grafoplas 01-46. La carpeta 04802030 se dio de alta como 151034 y está en la compra 42-95930, pero en el
-- pedido del ERP seguía en «Artículos nuevos» (sin código). Al llegar la factura, la comparación solo miraba las
-- líneas con código y decía «No estaba en el pedido». Había 13 artículos así en 4 pedidos.
-- Cuando la compra de GeminisWin del pedido trae una línea con la misma referencia de compra, el artículo nuevo pasa a
-- ser una línea normal con su código. Los importes no cambian. Sale de la copia de GeminisWin; en GeminisWin no se escribe.
create or replace function public.fn_compras_nuevos_ya_de_alta()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r record; n integer := 0;
begin
  for r in
    select s.tienda_terminal_codigo, s.numero, s.linea, s.referencia, s.cantidad, s.precio, s.descuento_pct, s.igic_pct, s.orden_documento,
           g.articulo_codigo, coalesce(a.descripcion, g.descripcion, s.descripcion) as descripcion
      from pedido_proveedor_linea_sin_alta s
      join lateral (select e.compra_gw from compra_pedido_gw_envio e
                     where e.tienda_terminal_codigo = s.tienda_terminal_codigo and e.numero = s.numero
                       and e.estado = 'subido' and e.compra_gw ~ '^\d+$' order by e.id desc limit 1) e on true
      join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
      join gw_pedido_proveedor c on c.numero = e.compra_gw::bigint and c.proveedor_codigo = p.proveedor_codigo
      join gw_pedido_proveedor_linea g on g.oficina = c.oficina and g.numero = c.numero
           and upper(btrim(g.codigo_compra)) = upper(btrim(s.referencia)) and g.total_unidades = s.cantidad
      join articulo a on a.codigo_interno = g.articulo_codigo
     where nullif(btrim(s.referencia), '') is not null
       and not exists (select 1 from pedido_proveedor_linea l where l.tienda_terminal_codigo = s.tienda_terminal_codigo
                        and l.numero = s.numero and l.articulo_codigo = g.articulo_codigo)
  loop
    insert into pedido_proveedor_linea (tienda_terminal_codigo, numero, linea, articulo_codigo, codigo_compra, descripcion,
                                        cantidad, total_unidades, precio_compra, descuento_pct, coste_neto, igic_pct, orden_documento)
    values (r.tienda_terminal_codigo, r.numero,
            (select coalesce(max(l.linea), 0) + 1 from pedido_proveedor_linea l where l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero),
            r.articulo_codigo, r.referencia, r.descripcion, r.cantidad, r.cantidad, coalesce(r.precio, 0), coalesce(r.descuento_pct, 0),
            round(coalesce(r.precio, 0) * (1 - coalesce(r.descuento_pct, 0) / 100), 3), coalesce(r.igic_pct, 0), r.orden_documento);
    delete from pedido_proveedor_linea_sin_alta s
     where s.tienda_terminal_codigo = r.tienda_terminal_codigo and s.numero = r.numero and s.linea = r.linea;
    -- las comparaciones pendientes de ese pedido se rehacen con la línea ya en su sitio
    update correo_proveedor_documento d set comprobacion = d.comprobacion - 'v'
     where d.estado = 'nuevo' and d.pedido_origen = 'ERP' and d.pedido_tienda = r.tienda_terminal_codigo and d.pedido_numero = r.numero
       and d.comprobacion ? 'v';
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fn_compras_nuevos_ya_de_alta() from public, anon, authenticated;

select cron.unschedule('erp_compras_nuevos_ya_de_alta') where exists (select 1 from cron.job where jobname = 'erp_compras_nuevos_ya_de_alta');
select cron.schedule('erp_compras_nuevos_ya_de_alta', '6-59/10 * * * *', 'select public.fn_compras_nuevos_ya_de_alta()');
