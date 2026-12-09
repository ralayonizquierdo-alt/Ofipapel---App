-- «Raros por decidir» → Bajo pedido / En stock daba «Could not find the function fn_compras_articulos_decidir»
-- (Rober, 09/12/2026): la función de decidir VARIOS a la vez no estaba en la base (solo la de uno). Se vuelve a crear,
-- y ahora recalcula con fn_compras_politica_aplicar, igual que la de uno (respeta los mínimos fijos).
create or replace function public.fn_compras_articulos_decidir(p_articulos text[], p_decision text, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_n int; v_a text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores. Pídelo a un administrador.' using errcode = '42501';
  end if;
  if p_decision is not null and p_decision not in ('stock', 'bajo_pedido') then raise exception 'Elige «en stock» o «bajo pedido».'; end if;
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
end $$;
revoke all on function public.fn_compras_articulos_decidir(text[], text, text) from public, anon;
grant execute on function public.fn_compras_articulos_decidir(text[], text, text) to authenticated;
notify pgrst, 'reload schema';
