-- «canceling statement due to statement timeout» al crear un pedido importado (Mucho Cartucho, 2/1/2027).
-- Cada línea sin dar de alta lanzaba el repaso COMPLETO del Fotógrafo (1,2 s cada vez). Con 7 artículos nuevos se pasaba de los 8 s
-- permitidos y el pedido no se creaba. Ahora la línea solo apunta su propio artículo; el repaso completo va aparte, cada 15 minutos.
-- Además, la pregunta «¿su familia va a la web?» solo se hace a los artículos dados de alta desde el 30/12/2026, que son los únicos que cuentan.

create or replace function public.fn_fotografo_trg_pedido() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  begin
    insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
    select distinct on (p.proveedor_codigo, fn_ref_normal(s.referencia))
           'nuevo', p.proveedor_codigo, s.referencia,
           case when s.ean ~ '^\d{12,14}$' and s.ean !~ '^84000' then s.ean end,
           nullif(coalesce(s.descripcion, s.descripcion_proveedor), ''), nullif(s.marca_codigo, ''), 'compra', 'Fotógrafo (pedido ' || s.numero || ')'
      from nuevas s
      join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
     where fn_ref_normal(s.referencia) is not null and p.proveedor_codigo is not null
       and s.subir_web and p.fecha_hora > now() - interval '60 days'
     order by p.proveedor_codigo, fn_ref_normal(s.referencia), s.numero desc
    on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  exception when others then
    update agente set ultimo_error = left('No pude recoger los artículos nuevos de un pedido: ' || sqlerrm, 300), actualizado_en = now()
     where codigo = 'fotografo';
  end;
  return null;
end $f$;

create or replace trigger trg_fotografo_pedido after insert on public.pedido_proveedor_linea_sin_alta
  referencing new table as nuevas for each statement execute function public.fn_fotografo_trg_pedido();
create or replace trigger trg_fotografo_pedido_upd after update on public.pedido_proveedor_linea_sin_alta
  referencing new table as nuevas for each statement execute function public.fn_fotografo_trg_pedido();

do $mig$
declare v text;
begin
  v := pg_get_functiondef('public.fn_fotografo_recoger()'::regprocedure);
  if position('date ''2026-12-30''' in v) = 0 then
    if position('or fn_fotografo_familia_web(a.codigo_interno))' in v) = 0 then raise exception 'fn_fotografo_recoger no es la esperada.'; end if;
    execute replace(v, 'or fn_fotografo_familia_web(a.codigo_interno))', 'or (a.fecha_alta >= date ''2026-12-30'' and fn_fotografo_familia_web(a.codigo_interno)))');
  end if;
  v := pg_get_functiondef('public.fn_espejo_gw_fotos_pendientes()'::regprocedure);
  if position('date ''2026-12-30''' in v) = 0 then
    if position('(a.fecha_alta > current_date - 60 and fn_fotografo_familia_web(a.codigo_interno))' in v) = 0 then raise exception 'fn_espejo_gw_fotos_pendientes no es la esperada.'; end if;
    execute replace(v, '(a.fecha_alta > current_date - 60 and fn_fotografo_familia_web(a.codigo_interno))', '(a.fecha_alta > current_date - 60 and a.fecha_alta >= date ''2026-12-30'' and fn_fotografo_familia_web(a.codigo_interno))');
  end if;
end $mig$;

select cron.schedule('erp_fotografo_recoger', '4-59/15 * * * *', 'select public.fn_fotografo_recoger()');
