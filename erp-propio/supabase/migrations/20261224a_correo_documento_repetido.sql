-- Rober, 22/12/2026: Plásticos Pardo mandó dos veces la misma factura (61614) y la segunda volvió a salir en
-- «Propuestas de proveedor» con sus 44 diferencias, aunque la primera ya estaba decidida y revisada.
-- Regla: un documento que repite a otro YA REVISADO (mismo proveedor, mismo tipo, mismo número y mismo total,
-- contra el mismo pedido) no vuelve a pedir nada: entra como revisado. No borra ni cambia el anterior.
create or replace function public.fn_correo_documento_repetido() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.estado = 'nuevo' and new.documento_numero is not null and new.total is not null and new.proveedor_codigo is not null
     and exists (
       select 1 from correo_proveedor_documento o
       where o.id <> new.id and o.estado = 'revisado'
         and o.proveedor_codigo = new.proveedor_codigo and o.tipo = new.tipo
         and o.documento_numero = new.documento_numero and o.total = new.total
         and o.pedido_origen is not distinct from new.pedido_origen
         and o.pedido_tienda is not distinct from new.pedido_tienda
         and o.pedido_numero is not distinct from new.pedido_numero
     ) then
    new.estado := 'revisado';
    new.revisado_en := now();
  end if;
  return new;
end $$;
revoke all on function public.fn_correo_documento_repetido() from public, anon, authenticated;

drop trigger if exists trg_correo_documento_repetido on public.correo_proveedor_documento;
create trigger trg_correo_documento_repetido before insert or update of documento_numero, total, tipo, proveedor_codigo, pedido_numero
  on public.correo_proveedor_documento for each row execute function public.fn_correo_documento_repetido();
