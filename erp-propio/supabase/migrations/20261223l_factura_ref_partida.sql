-- Factura de Integral: la referencia larga viene partida en dos renglones en el PDF («XONB251TCW» + «H» = XONB251TCWH).
-- El lector manda las dos (ref y ref_larga). Aquí se usa la larga SOLO si existe un artículo con ese código de compra;
-- si no, la corta de siempre. Así el cable blanco ya no cae por código de barras en el negro (Rober, 21/12/2026).
create or replace function public.fn_compras_ref_factura(p_proveedor text, p_ref text, p_ref_larga text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when nullif(btrim(coalesce(p_ref_larga, '')), '') is not null
               and fn_compras_articulo_ref_prefijo(p_proveedor, upper(btrim(p_ref_larga)), null, null) is not null
              then upper(btrim(p_ref_larga)) else p_ref end
$$;
revoke all on function public.fn_compras_ref_factura(text, text, text) from public, anon;
grant execute on function public.fn_compras_ref_factura(text, text, text) to authenticated, service_role;

do $$
declare d text; viejo text;
begin
  d := pg_get_functiondef('public.fn_compras_factura_casar(text, jsonb)'::regprocedure);
  viejo := 'l(ref text, ean text, cantidad numeric, descripcion text)';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_casar ha cambiado: revisar el parche (1).'; end if;
  d := replace(d, viejo, 'l(ref text, ean text, cantidad numeric, descripcion text, ref_larga text)');
  viejo := 'fn_compras_articulo_ref_prefijo(p_proveedor, upper(btrim(l.ref)), nullif(';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_casar ha cambiado: revisar el parche (2).'; end if;
  execute replace(d, viejo, 'fn_compras_articulo_ref_prefijo(p_proveedor, fn_compras_ref_factura(p_proveedor, upper(btrim(l.ref)), l.ref_larga), nullif(');

  d := pg_get_functiondef('public.fn_compras_factura_a_pedido(text, jsonb, bigint, text)'::regprocedure);
  viejo := 'upper(nullif(btrim(l.ref), '''')) ref,';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche (1).'; end if;
  d := replace(d, viejo, 'fn_compras_ref_factura(p_proveedor, upper(nullif(btrim(l.ref), '''')), l.ref_larga) ref,');
  viejo := 'l(ref text, ean text, descripcion text, cantidad numeric,';
  if position(viejo in d) = 0 then raise exception 'fn_compras_factura_a_pedido ha cambiado: revisar el parche (2).'; end if;
  execute replace(d, viejo, 'l(ref_larga text, ref text, ean text, descripcion text, cantidad numeric,');
end $$;
