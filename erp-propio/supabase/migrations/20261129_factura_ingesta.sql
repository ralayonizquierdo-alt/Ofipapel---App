-- Gemma (PC de Rober) sube las líneas de facturas de proveedor ya leídas, por la misma puerta que las tarifas
-- (edge function tarifas-ingesta, acción «factura», clave x-tarifas-clave). Alimenta compra_factura_linea (origen 'manual').
-- Volver a mandar la misma factura reemplaza sus líneas manuales. No toca descuentos guardados ni compra_proveedor_condicion.
-- p_lineas: [{n, r (referencia), d (descripción), q (cantidad), pt (precio tarifa), dto, dto2, pn (precio neto), imp (importe)}]
create or replace function public.fn_factura_ingesta(p_proveedor text, p_factura text, p_fecha date, p_base numeric, p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_n int; v_suma numeric; v_emp int;
begin
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  if nullif(btrim(p_factura), '') is null then raise exception 'Falta el número de factura.'; end if;
  if jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 or jsonb_array_length(p_lineas) > 2000 then
    raise exception 'Se esperan entre 1 y 2.000 líneas por factura.';
  end if;
  if exists (select 1 from compra_factura_linea where proveedor_codigo = p_proveedor and factura_numero = btrim(p_factura) and origen <> 'manual') then
    raise exception 'Esa factura ya la cargó otro origen (E-milio); no se reemplaza.';
  end if;
  delete from compra_factura_linea where proveedor_codigo = p_proveedor and factura_numero = btrim(p_factura) and origen = 'manual';
  insert into compra_factura_linea (origen, proveedor_codigo, factura_numero, fecha, linea, referencia, descripcion, cantidad, precio_tarifa, descuento_pct, descuento_adic_pct, precio_neto, importe)
  select 'manual', p_proveedor, btrim(p_factura), p_fecha, (x->>'n')::int, left(nullif(btrim(x->>'r'), ''), 60), left(nullif(btrim(x->>'d'), ''), 200),
         (x->>'q')::numeric, (x->>'pt')::numeric, (x->>'dto')::numeric, (x->>'dto2')::numeric, (x->>'pn')::numeric, (x->>'imp')::numeric
    from jsonb_array_elements(p_lineas) x where (x->>'n') is not null;
  select count(*), coalesce(sum(importe), 0), count(articulo_codigo) into v_n, v_suma, v_emp
    from compra_factura_linea where proveedor_codigo = p_proveedor and factura_numero = btrim(p_factura);
  return jsonb_build_object('ok', true, 'lineas', v_n, 'emparejadas', v_emp, 'suma_importes', v_suma, 'base_declarada', p_base,
                            'diferencia', case when p_base is not null then round(v_suma - p_base, 2) end);
end $$;
revoke all on function public.fn_factura_ingesta(text, text, date, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.fn_factura_ingesta(text, text, date, numeric, jsonb) to service_role;
