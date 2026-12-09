-- Reparto automático (Rober, 9/12/2026): el 9/12 a las 17:10 falló con «column reference "x" is ambiguous» al leer
-- los correos del aviso (la variable de bucle x chocaba con el alias x) y no generó nada. Se renombra el alias.
-- 20261207h ya lleva la corrección; esto la aplica a la función viva.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_auto(boolean)'::regprocedure);
begin
  if position('jsonb_array_elements_text(cfg -> ''correos'') x where btrim(x)' in d) = 0 then
    raise notice 'fn_reparto_auto ya corregida'; return;
  end if;
  d := replace(d, 'select btrim(x) from jsonb_array_elements_text(cfg -> ''correos'') x where btrim(x) like',
                  'select btrim(c.v) from jsonb_array_elements_text(cfg -> ''correos'') c(v) where btrim(c.v) like');
  execute d;
end $$;
