-- Excel para GeminisWin: lleva también el número y la fecha de la factura del proveedor (si el pedido los tiene), para
-- que Gemma los ponga al liquidar la compra. La plantilla de importación de GeminisWin no tiene campo para la factura:
-- van en la hoja «INFORME» (Rober, 21/12/2026).
do $$
declare d text; viejo text;
begin
  d := pg_get_functiondef('public.fn_compras_pedido_excel_gw(text, bigint)'::regprocedure);
  viejo := '''estado'', p.estado,';
  if position(viejo in d) = 0 then raise exception 'fn_compras_pedido_excel_gw ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, '''estado'', p.estado,
    ''factura'', nullif(btrim(p.numero_factura_proveedor_externo), ''''),
    ''factura_fecha'', to_char(p.fecha_factura, ''DD/MM/YYYY''),');
end $$;

-- El número de la factura de Integral se guarda sin la serie de delante: «45428», no «01 45428» (Rober, 21/12/2026).
do $$
declare d text; viejo text;
begin
  d := pg_get_functiondef('public.fn_compras_factura_a_pedido(text, jsonb, bigint, text)'::regprocedure);
  viejo := 'v_fnum text := nullif(btrim(p_factura->>''numero''), '''');';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche.'; end if;
  execute replace(d, viejo, 'v_fnum text := nullif(regexp_replace(btrim(p_factura->>''numero''), ''^\d{1,2}\s+'', ''''), '''');');
end $$;
update compra_factura_pedido set factura_numero = regexp_replace(factura_numero, '^\d{1,2}\s+', '') where factura_numero ~ '^\d{1,2}\s+\d';
update pedido_proveedor p set numero_factura_proveedor_externo = regexp_replace(numero_factura_proveedor_externo, '^\d{1,2}\s+', ''),
       observaciones = replace(observaciones, 'factura ' || numero_factura_proveedor_externo, 'factura ' || regexp_replace(numero_factura_proveedor_externo, '^\d{1,2}\s+', ''))
 where numero_factura_proveedor_externo ~ '^\d{1,2}\s+\d'
   and exists (select 1 from compra_factura_pedido f where f.tienda_terminal_codigo = p.tienda_terminal_codigo and f.numero = p.numero);
