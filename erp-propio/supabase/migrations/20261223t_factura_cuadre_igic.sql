-- Cuadre del IGIC al crear el pedido desde la factura (Rober, 21/12/2026: «cuadrar siempre los IGIC de todas las
-- facturas, porque algunas llevan el 3 y otras el 7»). Avisa, no ajusta:
--  · por cada tipo de IGIC, si la base de las líneas leídas no es la del pie de la factura;
--  · si un artículo tiene en su ficha un IGIC distinto del de la factura (GeminisWin usaría el de la ficha y la
--    compra no sumaría lo mismo).
do $$
declare d text; n text;
begin
  select pg_get_functiondef('public.fn_compras_factura_a_pedido(text,jsonb,bigint,text)'::regprocedure) into d;
  if d like '%cuadre del IGIC%' then return; end if;
  n := replace(d,
    $a$  if v_total is not null and abs(v_tot - v_total) > 0.05 then$a$,
    $b$  -- cuadre del IGIC por tipo, contra el pie de la factura
  if jsonb_typeof(p_factura->'igics') = 'array' then
    select v_avisos || coalesce(jsonb_agg(jsonb_build_object('aviso',
             format('IGIC %s %%: las líneas suman %s de base y el pie de la factura dice %s', coalesce(x.pct, y.pct), coalesce(y.base, 0), coalesce(x.base, 0)))), '[]'::jsonb)
      into v_avisos
      from (select (e->>'pct')::numeric pct, sum((e->>'base')::numeric) base from jsonb_array_elements(p_factura->'igics') e group by 1) x
      full join (select coalesce(igic, 0) pct, sum(importe) base from _fl group by 1 having sum(importe) <> 0) y on y.pct = x.pct
     where abs(coalesce(x.base, 0) - coalesce(y.base, 0)) > 0.05;
  end if;
  -- IGIC de la factura distinto del de la ficha del artículo
  select v_avisos || coalesce(jsonb_agg(jsonb_build_object('ref', l.codigo_compra, 'aviso',
           format('la factura lleva IGIC %s %% y la ficha del artículo tiene %s %%: corrígelo en GeminisWin antes de subir la compra', round(l.igic_pct), round(a.igic_pct))) order by l.linea), '[]'::jsonb)
    into v_avisos
    from pedido_proveedor_linea l join articulo a on a.codigo_interno = l.articulo_codigo
   where l.tienda_terminal_codigo = p_tienda and l.numero = v_numero
     and l.articulo_codigo not like '00003%' and a.igic_pct is not null and l.igic_pct is distinct from a.igic_pct;

  if v_total is not null and abs(v_tot - v_total) > 0.05 then$b$);
  if n = d then raise exception 'No se encontró el punto a cambiar en fn_compras_factura_a_pedido.'; end if;
  execute n;
end $$;
