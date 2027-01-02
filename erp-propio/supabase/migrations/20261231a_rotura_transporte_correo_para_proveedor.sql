-- El correo que recibe Compras por una rotura de transporte (o falta de artículos) va redactado para el PROVEEDOR
-- (Rober, 31/12/2026: «yo solo lo reviso y lo envío al proveedor poniendo solamente el mail»): sin textos internos,
-- con la referencia del proveedor. Mismo texto que src/roturas-app/dominio/reclamacion-texto.ts.
do $mig$
declare v text := pg_get_functiondef('public.fn_rotura_avisar_compras(text,text)'::regprocedure); i int; j int;
begin
  if v like '%Estimados señores/as de%' then return; end if;
  i := strpos(v, '    select count(*), min(proveedor_codigo), min(reclamacion_pdf)');
  j := strpos(v, '    if v_pdf is not null and exists');
  if i = 0 or j <= i then raise exception 'fn_rotura_avisar_compras no es la esperada.'; end if;
  v := left(v, i - 1) || $nuevo$    select count(*), min(proveedor_codigo), min(reclamacion_pdf), min(numero_factura_proveedor), min(numero_pedido_geminis), min(importe_factura_total),
           string_agg(format('<li>%s%s · %s %s ud.%s</li>',
             case when nullif(btrim(articulo_referencia), '') is not null then 'Ref. ' || replace(replace(btrim(articulo_referencia), '&', '&amp;'), '<', '&lt;') || ' · ' else '' end,
             replace(replace(coalesce(articulo_descripcion, ''), '&', '&amp;'), '<', '&lt;'),
             case when origen_rotura = 'FALTA' then 'Faltan' else 'Cantidad:' end, replace(trim_scale(cantidad)::text, '.', ','),
             case when nullif(btrim(motivo), '') is not null then ' · ' || replace(replace(btrim(motivo), '&', '&amp;'), '<', '&lt;') else '' end), '' order by id),
           coalesce(bool_and(origen_rotura = 'FALTA'), false),
           coalesce(bool_or(exists (select 1 from public.rotura_documento o where o.expediente_id = e.id and o.tipo ilike 'foto%')), false)
      into v_n, v_prov, v_pdf, v_factura, v_pedido, v_importe, v_filas, v_falta, v_fotos
      from public.rotura_expediente e where rotura_transporte_id = p_ref::uuid and anulado_en is null;
    if v_n = 0 then raise exception 'No se encontró esa rotura de transporte.' using errcode = '22023'; end if;
    select nombre into v_nombre from public.proveedor where codigo = v_prov;
    v_hay_pdf := v_pdf is not null and exists (select 1 from storage.objects o where o.bucket_id = 'roturas' and o.name = v_pdf);
    v_asunto := format('Reclamación por %s - Ofipapel - Factura %s - Pedido %s', case when v_falta then 'falta de artículos' else 'rotura de transporte' end,
                       coalesce(v_factura, '—'), coalesce(v_pedido, '—'));
    v_html := format('<p>Estimados señores/as de %s,</p><p>%s</p><ul><li>Nuestro pedido nº: %s</li><li>Su factura nº: %s%s</li></ul><p>%s (%s %s):</p><ul>%s</ul>%s<p>%s</p><p>Un saludo,<br>Ofipapel · Compras</p>',
                     replace(replace(coalesce(v_nombre, v_prov), '&', '&amp;'), '<', '&lt;'),
                     case when v_falta then 'Al recepcionar su envío hemos comprobado que no ha llegado mercancía que sí figura en su factura:'
                          else 'Al recepcionar su envío hemos detectado mercancía dañada en el transporte:' end,
                     replace(coalesce(v_pedido, '—'), '<', '&lt;'), replace(coalesce(v_factura, '—'), '<', '&lt;'),
                     case when v_importe is not null then ' (importe total ' || translate(to_char(v_importe, 'FM999,999,990.00'), ',.', '.,') || ' €)' else '' end,
                     case when v_falta then 'Detalle de lo que falta' else 'Detalle' end, v_n,
                     case when v_falta then case when v_n = 1 then 'artículo' else 'artículos' end
                          else case when v_n = 1 then 'artículo dañado' else 'artículos dañados' end end,
                     v_filas,
                     case when not v_hay_pdf then ''
                          when v_falta then '<p>En el PDF adjunto tienen el detalle completo.</p>'
                          else '<p>En el PDF adjunto tienen el detalle completo' || case when v_fotos then ' con las fotografías de la mercancía' else '' end
                               || ', para que puedan tramitar la reclamación con su agencia o seguro de transporte.</p>' end,
                     case when v_falta then 'Les agradecemos que nos indiquen cómo proceden: envío de la mercancía que falta o abono de la misma.'
                          else 'Les agradecemos que nos indiquen cómo proceden: abono, reposición de la mercancía o recogida. Conservamos el género dañado a su disposición hasta entonces.' end);
$nuevo$ || substr(v, j);
  v := replace(v, 'v_adj jsonb := null;', 'v_adj jsonb := null; v_importe numeric; v_fotos boolean := false; v_hay_pdf boolean := false;');
  execute v;
end $mig$;
