-- Rober, 9/12/2026: «hay una serie de proveedores a los que yo no les hago pedidos y me gustaría que no salieran en el
-- Gestor de Pedidos». Lista en el parámetro compras.proveedores_ocultos (códigos de proveedor). El Gestor 2.0 no los
-- enseña; desde la propia pantalla se ocultan y se vuelven a mostrar. Solo con permiso del Gestor.
insert into parametro (clave, valor, descripcion)
values ('compras.proveedores_ocultos', '[]'::jsonb, 'Proveedores a los que no se hacen pedidos: no salen en el Gestor de Pedidos 2.0.')
on conflict (clave) do nothing;

create or replace function public.fn_compras_proveedor_ocultar(p_proveedor text, p_ocultar boolean)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare v jsonb;
begin
  if not public.fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'Sin permiso para el Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.proveedor where codigo = p_proveedor) then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  select coalesce(valor, '[]'::jsonb) into v from public.parametro where clave = 'compras.proveedores_ocultos' for update;
  v := coalesce(v, '[]'::jsonb) - p_proveedor;
  if p_ocultar then v := v || to_jsonb(p_proveedor); end if;
  insert into public.parametro (clave, valor) values ('compras.proveedores_ocultos', v)
  on conflict (clave) do update set valor = excluded.valor, actualizado_en = now(), actualizado_por = auth.uid();
  return v;
end $$;

revoke all on function public.fn_compras_proveedor_ocultar(text, boolean) from public, anon;
grant execute on function public.fn_compras_proveedor_ocultar(text, boolean) to authenticated;
