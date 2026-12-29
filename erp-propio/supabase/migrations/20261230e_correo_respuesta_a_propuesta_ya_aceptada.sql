-- El correo con el que un proveedor contesta a una propuesta que ya aceptamos entraba otra vez como propuesta nueva,
-- con todas las líneas del pedido en «Falta» (Rober, 30/12/2026, Carlos Wendel, pedido 01-71). Es el texto del correo
-- («Texto del correo.pdf», sin número ni total), no un documento: queda como «otro · revisado», unido al pedido.
create or replace function public.fn_correo_respuesta_ya_aceptada() returns trigger
 language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.tipo = 'propuesta' and new.estado = 'nuevo' and new.adjunto_nombre = 'Texto del correo.pdf'
     and new.documento_numero is null and new.total is null
     and new.pedido_origen = 'ERP' and new.pedido_numero is not null and new.propuesta_aplicada_en is null
     and exists (select 1 from correo_proveedor_documento o
                  where o.id is distinct from new.id and o.pedido_origen = 'ERP' and o.pedido_tienda = new.pedido_tienda
                    and o.pedido_numero = new.pedido_numero and o.propuesta_aplicada_en is not null) then
    new.tipo := 'otro';
    new.estado := 'revisado';
    new.revisado_por := 'ERP: correo de respuesta a una propuesta ya aceptada';
    new.revisado_en := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_correo_respuesta_ya_aceptada on public.correo_proveedor_documento;
create trigger trg_correo_respuesta_ya_aceptada before insert or update on public.correo_proveedor_documento
  for each row execute function public.fn_correo_respuesta_ya_aceptada();
