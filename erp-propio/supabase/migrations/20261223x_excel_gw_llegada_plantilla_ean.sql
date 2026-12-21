-- Excel de GeminisWin (lo que pidió Gemma, 21/12/2026): fecha prevista de llegada (la del pedido si está puesta; si no,
-- fecha del pedido + plazo del proveedor en sus condiciones de compra o en su ficha), plantilla de beneficios de cada
-- artículo y, en los artículos nuevos sin código de barras, el del proveedor si su tarifa lo trae.
do $mig$
declare d text := pg_get_functiondef('public.fn_compras_pedido_excel_gw(text,bigint)'::regprocedure);
  a1 text := $v$'factura_fecha', to_char(p.fecha_factura, 'DD/MM/YYYY'),$v$;
  a2 text := $v$'familia', coalesce(a.familia_codigo, ''),$v$;
  a3 text := $v$'ean', coalesce(s.ean, ''), 'marca', coalesce(s.marca_codigo, ''),$v$;
begin
  if position(a1 in d) = 0 or position(a2 in d) = 0 or position(a3 in d) = 0 then raise exception 'No encuentro los bloques que hay que cambiar.'; end if;
  d := replace(d, a1, a1 || $v$
    'plazo_dias', coalesce((select c.plazo_dias from compra_proveedor_condicion c where c.proveedor_codigo = p.proveedor_codigo), pr.dias_entrega),
    'llegada', to_char(coalesce(p.fecha_prevista::date, (p.fecha_hora at time zone 'Atlantic/Canary')::date
                 + coalesce((select c.plazo_dias from compra_proveedor_condicion c where c.proveedor_codigo = p.proveedor_codigo), pr.dias_entrega)::int), 'DD/MM/YYYY'),
    'llegada_fijada', p.fecha_prevista is not null,$v$);
  d := replace(d, a2, a2 || $v$ 'plantilla', coalesce(nullif(btrim(a.plantilla_tarifa_codigo), ''), ''),$v$);
  d := replace(d, a3, $v$'ean', coalesce(nullif(btrim(s.ean), ''), fn_ean_de_tarifa(p.proveedor_codigo, s.referencia), ''), 'marca', coalesce(s.marca_codigo, ''),$v$);
  execute d;
end $mig$;

-- La propuesta de plantilla solo lee; el Excel la llama con el usuario que lo saca, así que necesita permiso de ejecución.
grant execute on function public.fn_compras_plantilla_propuesta(text, text) to authenticated;
