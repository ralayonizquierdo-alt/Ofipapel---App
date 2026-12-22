-- Descripción web de los artículos nuevos de un pedido (Rober, 21/12/2026): las características que Gemma pega en
-- GeminisWin, pestaña Web → «Observaciones para la Web». La redacta la IA (función «pedido-descripcion-web») solo con
-- lo que dice el proveedor, y se puede corregir a mano en la ficha del pedido; lo escrito a mano no se pisa.
alter table public.pedido_proveedor_linea_sin_alta
  add column if not exists web_observaciones text,
  add column if not exists web_observaciones_por text check (web_observaciones_por in ('ia', 'manual'));
comment on column public.pedido_proveedor_linea_sin_alta.web_observaciones is 'Descripción web del artículo nuevo (características). Gemma la pega en GeminisWin, pestaña Web, «Observaciones para la Web».';

create or replace function public.fn_compras_sin_alta_web(p_tienda text, p_numero bigint, p_linea integer, p_texto text, p_por text default 'manual')
 returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  update pedido_proveedor_linea_sin_alta
     set web_observaciones = nullif(left(btrim(coalesce(p_texto, '')), 2000), ''),
         web_observaciones_por = case when nullif(btrim(coalesce(p_texto, '')), '') is null then null else p_por end
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea
     and (p_por = 'manual' or web_observaciones_por is distinct from 'manual');
end $function$;
revoke all on function public.fn_compras_sin_alta_web(text, bigint, integer, text, text) from public, anon;
grant execute on function public.fn_compras_sin_alta_web(text, bigint, integer, text, text) to authenticated, service_role;

do $mig$
declare d text := pg_get_functiondef('public.fn_compras_pedido_excel_gw(text,bigint)'::regprocedure);
  v text := $v$'linea_sin_alta', s.linea, 'sin_propuesta', s.descripcion_por = 'proveedor')$v$;
begin
  if position(v in d) = 0 then raise exception 'No encuentro el bloque de artículos nuevos.'; end if;
  execute replace(d, v, $v$'linea_sin_alta', s.linea, 'sin_propuesta', s.descripcion_por = 'proveedor', 'web', coalesce(s.web_observaciones, ''), 'sin_web', s.web_observaciones is null)$v$);
end $mig$;

-- Familia y plantilla de beneficios propuesta del artículo nuevo, también en el Excel (hoja INFORME).
do $mig$
declare d text := pg_get_functiondef('public.fn_compras_pedido_excel_gw(text,bigint)'::regprocedure);
  v text := $v$'web', coalesce(s.web_observaciones, ''), 'sin_web', s.web_observaciones is null)$v$;
begin
  if position(v in d) = 0 then raise exception 'No encuentro el bloque de artículos nuevos.'; end if;
  execute replace(d, v, $v$'web', coalesce(s.web_observaciones, ''), 'sin_web', s.web_observaciones is null,
               'plantilla', (select coalesce(pp.plantilla, '') from fn_compras_plantilla_propuesta(s.familia_codigo, p.proveedor_codigo) pp))$v$);
end $mig$;
