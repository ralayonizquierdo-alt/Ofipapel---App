-- Los obsequios (familia 055050) no se proponen para pedir, ni en la propuesta semanal ni en campañas (Rober, 2/1/2027).
-- Excepción: si un cliente lo ha pedido (petición), sale esa cantidad, sin mínimo ni máximo.
insert into public.parametro (clave, valor, descripcion)
values ('compras.familias_solo_peticion', '["055050"]'::jsonb, 'Familias (principio del código) que no se proponen para reponer: solo salen si hay una petición de cliente (obsequios)')
on conflict (clave) do nothing;

do $mig$
declare
  v text := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure); n int;
  f text := $x$not exists (select 1 from jsonb_array_elements_text(coalesce((select q.valor from parametro q where q.clave = 'compras.familias_solo_peticion'), '[]'::jsonb)) fs where coalesce(ar.familia_codigo, '') like fs || '%')$x$;
  a1 text := 'where po.minimo > 0 and ar.proveedor_habitual_codigo is not null';
  a2 text := 'and ar.proveedor_habitual_codigo is distinct from p_proveedor and po.minimo > 0';
  a3 text := 'left join compra_articulo_politica po on po.articulo_codigo = ar.codigo_interno';
begin
  if position('familias_solo_peticion' in v) = 0 then
    if position(a1 in v) = 0 or position(a2 in v) = 0 or position(a3 in v) = 0 then raise exception 'fn_compras_semanal_propuesta no es la esperada.'; end if;
    v := replace(replace(replace(v, a1, a1 || E'\n       and ' || f), a2, a2 || E'\n       and ' || f), a3, a3 || E'\n            and ' || f);
    execute v;
  end if;
  v := pg_get_functiondef((select oid from pg_proc where proname = 'fn_compras_campana_propuesta' and pronamespace = 'public'::regnamespace));
  if position('familias_solo_peticion' in v) = 0 then
    n := position('and not exists (select 1 from jsonb_array_elements_text(coalesce((select q.valor from parametro q where q.clave = ''compras.familias_aparte'')' in v);
    if n = 0 then raise exception 'fn_compras_campana_propuesta no es la esperada.'; end if;
    v := left(v, n - 1) || 'and ' || f || E'\n       ' || substr(v, n);
    execute v;
  end if;
end $mig$;
