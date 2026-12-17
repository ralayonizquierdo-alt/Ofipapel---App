-- Reparto: «Añadir factura o abono a mi caja» también busca por nº de ALBARÁN y admite ventas a CRÉDITO (Rober, 17/12/2026:
-- Antonio cobró en mano el albarán 54/2474759 de MARIA PAZ RODRIGUEZ DENIZ, 6,60 €, «Crédito 30-Dias», sin factura y
-- fuera de reparto; solo se buscaba por nº de factura y el crédito estaba excluido).
-- Sigue excluido lo que cobra el banco solo (remesa, transferencia, confirming, pagaré, efecto) salvo que ya tenga algo
-- pagado y quede resto (20261217f), y el Bizum.

do $$
declare f text; d text; n text;
begin
  foreach f in array array['reparto_privado.cobro_posterior_lineas', 'reparto_privado.cobro_suelto_lineas'] loop
    d := pg_get_functiondef(f::regproc);
    if d like '%/* albaran_credito */%' then continue; end if;
    -- Crédito: se puede cobrar en mano.
    n := replace(d, '(remesa|transfer|confirming|pagar[eé]|cr[eé]dito|efecto)', '(remesa|transfer|confirming|pagar[eé]|efecto)');
    -- Búsqueda también por nº de albarán (exacto).
    n := replace(n, 'like regexp_replace(p_texto, ''\D'', '''', ''g'') || ''%'') end',
                    'like regexp_replace(p_texto, ''\D'', '''', ''g'') || ''%'' or g.venta_numero::text = regexp_replace(p_texto, ''\D'', '''', ''g'') /* albaran_credito */)) end');
    n := replace(n, 'and g.factura_numero is not null and g.fecha > current_date - 365', 'and g.fecha > current_date - 365');
    n := replace(n, 'and regexp_replace(g.factura_numero, ''\D'', '''', ''g'') like', 'and (regexp_replace(coalesce(g.factura_numero, ''''), ''\D'', '''', ''g'') like');
    n := replace(n, 'and regexp_replace(coalesce(g.factura_numero, ''''), ''\D'', '''', ''g'') like', 'and (regexp_replace(coalesce(g.factura_numero, ''''), ''\D'', '''', ''g'') like');
    if n not like '%/* albaran_credito */%' or n like '%cr[eé]dito%' then raise exception '%: patrón no encontrado', f; end if;
    execute n;
  end loop;
end $$;
