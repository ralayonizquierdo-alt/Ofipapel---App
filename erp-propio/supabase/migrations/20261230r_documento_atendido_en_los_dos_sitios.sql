-- Documento atendido en un sitio = fuera de los dos (Rober, 30/12/2026): «Correo de proveedores» y «Propuestas de proveedor»
-- enseñan la misma tabla, pero quedaban abiertas las copias y los documentos cuyo pedido ya se había mandado a Gemma.

-- 1. Al dar por revisado un documento se cierran los que son lo mismo: misma referencia y mismo total, o mismo pedido y mismo
--    total (propuesta aceptada y su factura). Si el total es otro NO se cierra: esa factura hay que mirarla.
create or replace function public.fn_correo_documento_atendido() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.estado <> 'revisado' or old.estado not in ('nuevo', 'error') or new.proveedor_codigo is null or new.total is null
     or new.tipo not in ('propuesta', 'factura', 'albaran') then
    return null;
  end if;
  update correo_proveedor_documento d
     set estado = 'revisado', revisado_en = now(),
         revisado_por = left('automático: ya atendido con ' || case new.tipo when 'propuesta' then 'la propuesta ' when 'factura' then 'la factura ' else 'el albarán ' end
                             || coalesce(new.documento_numero, new.id::text), 200),
         pedido_origen = coalesce(d.pedido_origen, new.pedido_origen),
         pedido_tienda = case when d.pedido_numero is null then new.pedido_tienda else d.pedido_tienda end,
         pedido_por = case when d.pedido_numero is null then new.pedido_por else d.pedido_por end,
         pedido_numero = coalesce(d.pedido_numero, new.pedido_numero)
   where d.id <> new.id and d.estado in ('nuevo', 'error') and d.tipo in ('propuesta', 'factura', 'albaran')
     and d.reclamada_en is null
     and d.proveedor_codigo = new.proveedor_codigo and abs(d.total - new.total) <= 0.02
     and ((nullif(btrim(d.documento_numero), '') = btrim(new.documento_numero)
           and (d.pedido_numero is null or new.pedido_numero is null
                or (d.pedido_origen, coalesce(d.pedido_tienda, ''), d.pedido_numero) = (new.pedido_origen, coalesce(new.pedido_tienda, ''), new.pedido_numero)))
          or (new.pedido_numero is not null
              and (d.pedido_origen, coalesce(d.pedido_tienda, ''), d.pedido_numero) = (new.pedido_origen, coalesce(new.pedido_tienda, ''), new.pedido_numero)));
  return null;
end $f$;
revoke all on function public.fn_correo_documento_atendido() from public, anon, authenticated;
drop trigger if exists trg_correo_documento_atendido on public.correo_proveedor_documento;
create trigger trg_correo_documento_atendido after update of estado on public.correo_proveedor_documento
  for each row execute function public.fn_correo_documento_atendido();

-- 2. Pedido que el ERP creó solo desde el documento (Cial-Sur): al mandarlo a Gemma, el documento queda atendido.
create or replace function public.fn_gw_envio_documento_atendido() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  update correo_proveedor_documento
     set estado = 'revisado', revisado_en = now(), revisado_por = 'automático: pedido ' || new.numero || ' mandado a Gemma'
   where estado in ('nuevo', 'error') and pedido_origen = 'ERP' and pedido_tienda = new.tienda_terminal_codigo and pedido_numero = new.numero
     and pedido_por like 'creado desde %';
  return null;
end $f$;
revoke all on function public.fn_gw_envio_documento_atendido() from public, anon, authenticated;
drop trigger if exists trg_gw_envio_documento_atendido on public.compra_pedido_gw_envio;
create trigger trg_gw_envio_documento_atendido after insert on public.compra_pedido_gw_envio
  for each row execute function public.fn_gw_envio_documento_atendido();
