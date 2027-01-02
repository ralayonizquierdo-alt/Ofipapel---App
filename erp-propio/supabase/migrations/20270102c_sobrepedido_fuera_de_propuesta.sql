-- Los artículos de sobrepedido (código 00003…) de Integral no se proponen para pedir (Rober, 2/1/2027): solo salen si hay
-- una petición de cliente, igual que los obsequios. La regla va por proveedor; con "*" vale para todos.
insert into public.parametro (clave, valor, descripcion)
values ('compras.codigos_solo_peticion', '{"50403": ["00003"]}'::jsonb, 'Por proveedor («*» = todos), principio del código de los artículos que no se proponen para reponer: solo salen si hay una petición de cliente (sobrepedidos)')
on conflict (clave) do nothing;

create or replace function public.fn_compras_solo_peticion(p_articulo text, p_proveedor text) returns boolean
language sql stable set search_path to 'public' as $f$
  select exists (select 1 from parametro q, jsonb_array_elements_text(coalesce(q.valor -> p_proveedor, '[]'::jsonb) || coalesce(q.valor -> '*', '[]'::jsonb)) c
                  where q.clave = 'compras.codigos_solo_peticion' and p_articulo like c || '%')
$f$;
revoke all on function public.fn_compras_solo_peticion(text, text) from public, anon;
grant execute on function public.fn_compras_solo_peticion(text, text) to authenticated, service_role;

do $mig$
declare
  v text := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  a1 text := 'where po.minimo > 0 and ar.proveedor_habitual_codigo is not null';
  a2 text := 'and ar.proveedor_habitual_codigo is distinct from p_proveedor and po.minimo > 0';
  a3 text := 'left join compra_articulo_politica po on po.articulo_codigo = ar.codigo_interno';
  c1 text := 'and coalesce(d.decision, '''') <> ''bajo_pedido''';
begin
  if position('fn_compras_solo_peticion' in v) = 0 then
    if position(a1 in v) = 0 or position(a2 in v) = 0 or position(a3 in v) = 0 then raise exception 'fn_compras_semanal_propuesta no es la esperada.'; end if;
    v := replace(v, a1, a1 || E'\n       and not public.fn_compras_solo_peticion(ar.codigo_interno, ar.proveedor_habitual_codigo)');
    v := replace(v, a2, a2 || E'\n       and not public.fn_compras_solo_peticion(ar.codigo_interno, ap.proveedor_codigo)');
    v := replace(v, a3, a3 || E'\n            and not public.fn_compras_solo_peticion(ar.codigo_interno, x.prov)');
    execute v;
  end if;
  v := pg_get_functiondef((select oid from pg_proc where proname = 'fn_compras_campana_propuesta' and pronamespace = 'public'::regnamespace));
  if position('fn_compras_solo_peticion' in v) = 0 then
    if position(c1 in v) = 0 then raise exception 'fn_compras_campana_propuesta no es la esperada.'; end if;
    v := replace(v, c1, c1 || E'\n       and not public.fn_compras_solo_peticion(ar.codigo_interno, ar.proveedor_habitual_codigo)');
    execute v;
  end if;
end $mig$;
