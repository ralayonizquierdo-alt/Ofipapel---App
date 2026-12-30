-- Control de artículos nuevos: fuera los códigos padre (Rober, 29/12/2026: el 151019, cartucho Brother LC-426XL, salía
-- sin foto y sin web antigua). Un código padre no tiene foto propia ni existe en ofipapel.net con su código: lo que se
-- publica y lleva foto son sus variantes (151019002, 151019030…), que salen en la lista cada una en su fila.
-- Padre = tiene variantes vivas (su código + 3 cifras). La marca pvp_es_padre_de_variantes NO sirve: también la llevan
-- las variantes.
do $$
declare s text;
  v_viejo text := E'   where a.fecha_alta > current_date - v_dias and a.fecha_baja is null\n';
  v_nuevo text := E'   where a.fecha_alta > current_date - v_dias and a.fecha_baja is null\n     -- el padre no lleva foto ni sale en la web: van sus variantes\n     and not exists (select 1 from articulo h where h.codigo_interno like a.codigo_interno || ''___'' and h.codigo_interno ~ ''^[0-9]+$'' and h.fecha_baja is null)\n';
begin
  s := pg_get_functiondef((select p.oid from pg_proc p where p.proname = 'fn_compras_control_nuevos'));
  if position('el padre no lleva foto' in s) > 0 then return; end if;
  if position(v_viejo in s) = 0 then raise exception 'No encuentro dónde aplicar el cambio en fn_compras_control_nuevos.'; end if;
  execute replace(s, v_viejo, v_nuevo);
end $$;
