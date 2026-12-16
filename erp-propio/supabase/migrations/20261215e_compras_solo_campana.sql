-- Gestor de Pedidos 2.0 — decisión «solo campaña» (Rober, 15/12/2026).
-- Artículos de temporada (Oxford de Hamelin para la vuelta al cole, parte de Apli…): no se reponen por mínimos
-- en la propuesta semanal (mínimo y máximo 0), pero SÍ salen en la pestaña «Campañas», que solo excluye
-- «bajo_pedido». Se marca desde cada línea de la propuesta («Solo campaña») y se deshace allí mismo.
-- Al aplicarla se marcan los Oxford cuyo proveedor habitual es Hamelin (05535).

alter table public.compra_articulo_decision drop constraint if exists compra_articulo_decision_decision_check;
alter table public.compra_articulo_decision add constraint compra_articulo_decision_decision_check
  check (decision is null or decision in ('stock', 'bajo_pedido', 'campana'));
comment on table public.compra_articulo_decision is
  'Decisión de compra por artículo (Gestor de Pedidos 2.0): «stock» (se repone con mínimo y máximo), «bajo_pedido» (solo si lo pide un cliente) o «campana» (solo en campañas: sin mínimo en la propuesta semanal, sí en la pestaña Campañas). Vacía = sin decidir.';

create or replace function public.fn_compras_politica_aplicar(p_articulo text default null, p_proveedor text default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_n int;
begin
  -- Sin mínimo: bajo pedido, solo campaña, sin ventas, o raro sin decidir.
  update compra_articulo_politica p
     set plazo_dias = x.plazo,
         minimo = case when x.decision in ('bajo_pedido', 'campana') or p.venta_12m <= 0 or (p.tipo = 'raro' and x.decision is null) then 0
                       else ceil((p.venta_mes * coalesce(p.factor_temporada, 1)) / 30.44 * x.plazo + least(1.65 * p.desviacion * sqrt(x.plazo / 30.44), (p.venta_mes * coalesce(p.factor_temporada, 1)) / 30.44 * x.plazo)) end,
         maximo = case when x.decision in ('bajo_pedido', 'campana') or p.venta_12m <= 0 or (p.tipo = 'raro' and x.decision is null) then 0
                       else ceil((p.venta_mes * coalesce(p.factor_temporada, 1)) / 30.44 * x.plazo + least(1.65 * p.desviacion * sqrt(x.plazo / 30.44), (p.venta_mes * coalesce(p.factor_temporada, 1)) / 30.44 * x.plazo) + (p.venta_mes * coalesce(p.factor_temporada, 1)) / 30.44 * coalesce(x.cobertura, case when x.plazo >= 15 then (select (q.valor #>> '{}')::numeric from parametro q where q.clave = 'compras.cobertura_dias_peninsula') end, (select (q.valor #>> '{}')::numeric from parametro q where q.clave = 'compras.cobertura_dias'), 14)) end
    from (select ar.codigo_interno art, d.decision,
                 c.cobertura_dias cobertura, least(60, greatest(1, coalesce(c.plazo_dias, nullif(greatest(coalesce(pr.dias_entrega, 0), 0), 0), 7))) plazo
            from articulo ar
            left join proveedor pr on pr.codigo = ar.proveedor_habitual_codigo
            left join compra_proveedor_condicion c on c.proveedor_codigo = ar.proveedor_habitual_codigo
            left join compra_articulo_decision d on d.articulo_codigo = ar.codigo_interno
           where (p_articulo is null or ar.codigo_interno = p_articulo)
             and (p_proveedor is null or ar.proveedor_habitual_codigo = p_proveedor)) x
   where p.articulo_codigo = x.art;
  get diagnostics v_n = row_count;
  -- Mínimo fijo puesto a mano, salvo en los de «solo campaña» (esos no se reponen fuera de campaña).
  update compra_articulo_politica p set minimo = f.minimo, maximo = f.maximo
    from compra_articulo_minimo_fijo f
   where f.articulo_codigo = p.articulo_codigo and (p_articulo is null or p.articulo_codigo = p_articulo)
     and not exists (select 1 from compra_articulo_decision d where d.articulo_codigo = p.articulo_codigo and d.decision = 'campana');
  return v_n;
end $function$;
revoke all on function public.fn_compras_politica_aplicar(text, text) from public, anon, authenticated;

create or replace function public.fn_compras_articulo_decidir(p_articulo text, p_decision text, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare p compra_articulo_politica;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  if p_decision is not null and p_decision not in ('stock', 'bajo_pedido', 'campana') then raise exception 'Elige «en stock», «bajo pedido» o «solo campaña».'; end if;
  if not exists (select 1 from articulo where codigo_interno = p_articulo) then raise exception 'No existe el artículo %.', p_articulo; end if;
  insert into compra_articulo_decision (articulo_codigo, decision, motivo) values (p_articulo, p_decision, nullif(btrim(p_motivo), ''))
  on conflict (articulo_codigo) do update set decision = excluded.decision, motivo = excluded.motivo,
         decidido_por = public.fn_empleado_actual(), decidido_en = now();
  perform fn_compras_politica_aplicar(p_articulo, null);
  select * into p from compra_articulo_politica where articulo_codigo = p_articulo;
  return jsonb_build_object('ok', true, 'decision', p_decision, 'minimo', p.minimo, 'maximo', p.maximo);
end $function$;

create or replace function public.fn_compras_articulos_decidir(p_articulos text[], p_decision text, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_n int; v_a text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  if p_decision is not null and p_decision not in ('stock', 'bajo_pedido', 'campana') then raise exception 'Elige «en stock», «bajo pedido» o «solo campaña».'; end if;
  if coalesce(array_length(p_articulos, 1), 0) = 0 then raise exception 'Marca algún artículo.'; end if;
  if array_length(p_articulos, 1) > 2000 then raise exception 'Como mucho 2.000 artículos a la vez.'; end if;
  insert into compra_articulo_decision (articulo_codigo, decision, motivo)
  select a.codigo_interno, p_decision, nullif(btrim(p_motivo), '') from articulo a where a.codigo_interno = any (p_articulos)
  on conflict (articulo_codigo) do update set decision = excluded.decision, motivo = excluded.motivo,
         decidido_por = public.fn_empleado_actual(), decidido_en = now();
  get diagnostics v_n = row_count;
  foreach v_a in array p_articulos loop
    perform fn_compras_politica_aplicar(v_a, null);
  end loop;
  return jsonb_build_object('ok', true, 'articulos', v_n);
end $function$;

create or replace function public.fn_compras_politica_estado()
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select jsonb_build_object(
    'calculado_en', max(p.calculado_en),
    'con_minimo', count(*) filter (where p.minimo > 0),
    'regulares', count(*) filter (where p.tipo = 'regular'),
    'intermitentes', count(*) filter (where p.tipo = 'intermitente'),
    'raros', count(*) filter (where p.tipo = 'raro'),
    'raros_por_decidir', count(*) filter (where p.tipo = 'raro' and d.decision is null),
    'bajo_pedido', (select count(*) from compra_articulo_decision where decision = 'bajo_pedido'),
    'solo_campana', (select count(*) from compra_articulo_decision where decision = 'campana'))
    from compra_articulo_politica p left join compra_articulo_decision d on d.articulo_codigo = p.articulo_codigo
   where fn_puede('/gestor-pedidos-proveedor')
$function$;

-- Oxford de Hamelin: solo campaña escolar (Rober, 15/12/2026). Sin pisar a los ya marcados «bajo pedido».
insert into compra_articulo_decision (articulo_codigo, decision, motivo, decidido_por)
select ar.codigo_interno, 'campana', 'Oxford de Hamelin: solo campaña escolar (Rober 15/12/2026)', 'claude-code'
  from articulo ar
  left join v_lst_articulos v on v.codigo_interno = ar.codigo_interno
 where ar.proveedor_habitual_codigo = '05535'
   and (coalesce(v.marca, '') ilike '%oxford%' or ar.descripcion ilike '%oxford%')
on conflict (articulo_codigo) do update set decision = 'campana', motivo = excluded.motivo, decidido_por = 'claude-code', decidido_en = now()
 where compra_articulo_decision.decision is distinct from 'bajo_pedido';

select public.fn_compras_politica_aplicar(null, '05535');
