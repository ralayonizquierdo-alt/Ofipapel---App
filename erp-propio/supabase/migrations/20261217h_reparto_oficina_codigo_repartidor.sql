-- Reparto: la lista de rutas de la oficina (fn_app_rep_todas) también da el CÓDIGO del repartidor (Rober, 17/12/2026: en
-- modo oficina la caja de la ruta 6 no enseñaba los 11,94 € que Antonio cobró: la app solo tenía su nombre y no sabía
-- de quién cargar la caja).

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.fn_app_rep_todas'::regproc);
  if d like '%''repartidor_codigo'', r.repartidor_codigo%' then return; end if;
  n := replace(d, '''repartidor'', coalesce(nullif(rp.nombre_corto, ''''), rp.nombre)',
                  '''repartidor_codigo'', r.repartidor_codigo, ''repartidor'', coalesce(nullif(rp.nombre_corto, ''''), rp.nombre)');
  if n = d then raise exception 'fn_app_rep_todas: patrón no encontrado'; end if;
  execute n;
end $$;
