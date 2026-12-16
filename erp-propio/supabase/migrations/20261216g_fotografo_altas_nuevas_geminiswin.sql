-- El Fotógrafo recoge también los artículos nuevos de los pedidos hechos en GeminisWin (Rober, 16/12/2026): son las líneas
-- con el código 00002 «ALTA NUEVA», que llevan la referencia del proveedor al principio de la descripción
-- («REF->descripción», «REF> descripción»). Sin referencia reconocible, o si ya casa con un artículo nuestro, no entra.
do $$
declare d text := pg_get_functiondef('public.fn_fotografo_recoger()'::regprocedure);
        ancla text := '  insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero';
begin
  if position('pedido GeminisWin' in d) > 0 then return; end if;
  if position(ancla in d) = 0 or position('return n + m + k;' in d) = 0 then raise exception 'fn_fotografo_recoger ha cambiado: revisar el parche.'; end if;
  d := replace(d, 'declare n int; m int; k int;', 'declare n int; m int; k int; g int;');
  d := replace(d, ancla, $b$  insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, descripcion, origen, creado_por)
  select distinct on (x.proveedor_codigo, fn_ref_normal(x.ref))
         'nuevo', x.proveedor_codigo, x.ref, nullif(trim(x.des), ''), 'compra', 'Fotógrafo (pedido GeminisWin ' || x.numero || ')'
    from (select g.proveedor_codigo, l.numero,
                 (regexp_match(l.descripcion, '^\s*(\S+?)\s*(?:->|>|\x02)\s*(.*)$'))[1] as ref,
                 (regexp_match(l.descripcion, '^\s*(\S+?)\s*(?:->|>|\x02)\s*(.*)$'))[2] as des
            from gw_pedido_proveedor_linea l
            join gw_pedido_proveedor g on g.oficina = l.oficina and g.numero = l.numero
           where ltrim(l.articulo_codigo, '0') = '2' and not coalesce(g.abono, false)
             and g.fecha_l > current_date - 60 and nullif(g.proveedor_codigo, '') is not null) x
   where fn_ref_normal(x.ref) is not null
     and (fn_fotografo_buscar_articulo(x.proveedor_codigo, x.ref, null) ->> 'codigo') is null
   order by x.proveedor_codigo, fn_ref_normal(x.ref), x.numero desc
  on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  get diagnostics g = row_count;

$b$ || ancla);
  d := replace(d, 'return n + m + k;', 'return n + m + k + g;');
  execute d;
end $$;
