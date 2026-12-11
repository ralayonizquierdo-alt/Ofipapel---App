-- Pedido propuesto por el Gestor 2.0 con las líneas por orden alfabético de descripción (Rober, 9/12/2026: «están todos
-- los artículos mezclados»; iban por código interno). Además cuenta las peticiones de GeminisWin incluidas.
do $$
declare v text;
begin
  v := pg_get_functiondef('public.fn_compras_crear_pedido(text, jsonb, text, text, text)'::regprocedure);
  if position('     group by l.articulo
     order by l.articulo' in v) = 0 then raise exception 'fn_compras_crear_pedido no tiene el trozo esperado'; end if;
  v := replace(v, '     group by l.articulo
     order by l.articulo', '     group by l.articulo
     order by (select upper(x.descripcion) from articulo x where x.codigo_interno = l.articulo), l.articulo');
  v := replace(v, $q$                           and coalesce(nullif(q.proveedor_codigo, ''), p_proveedor) = p_proveedor);$q$,
                  $q$                           and coalesce(nullif(q.proveedor_codigo, ''), p_proveedor) = p_proveedor)
                    + (select count(*) from gw_peticion g
                        where g.articulo_codigo = r.articulo and g.estado in (1, 2, 3) and coalesce(g.tipo, 1) = 1
                          and coalesce(nullif(g.proveedor_codigo, ''), p_proveedor) = p_proveedor);$q$);
  execute v;
end $$;

-- Los pedidos propuestos que siguen abiertos (sin actualizar stock) se reordenan igual.
with ped as (
  select tienda_terminal_codigo t, numero n from pedido_proveedor
   where estado = 'pendiente' and not coalesce(stock_movido, false)
     and (observaciones like 'Propuesta semanal%' or observaciones like 'Borrador preparado por NEXA%')),
nuevo as (
  select l.tienda_terminal_codigo, l.numero, l.linea,
         row_number() over (partition by l.tienda_terminal_codigo, l.numero order by upper(l.descripcion), l.articulo_codigo) nl
    from pedido_proveedor_linea l join ped on ped.t = l.tienda_terminal_codigo and ped.n = l.numero)
update pedido_proveedor_linea l set linea = nuevo.nl + 100000
  from nuevo where nuevo.tienda_terminal_codigo = l.tienda_terminal_codigo and nuevo.numero = l.numero and nuevo.linea = l.linea;
update pedido_proveedor_linea set linea = linea - 100000 where linea > 100000;
