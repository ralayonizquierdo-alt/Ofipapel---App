-- E-milio: una propuesta que solo se separa del pedido por el redondeo no cuenta como diferencia, y si llega para un
-- pedido ya aceptado y coincide en todo, se da por revisada sola (Rober, 16/12/2026: «el pedido debe quedar confirmado»,
-- no «pendiente por un céntimo»). Caso: SAM contesta a la reclamación con la propuesta corregida; el pedido 42 ya
-- estaba aceptado y en la cola de Gemma, y la propuesta nueva se quedaba en la bandeja por 0,01 € del total.
-- Redondeo admitido en el total: medio céntimo por línea, más medio céntimo.
create or replace function public.fn_correo_sin_pedido_automatico() returns trigger
language plpgsql set search_path to 'public' as $$
declare c jsonb := new.comprobacion;
begin
  if exists (select 1 from public.parametro p where p.clave = 'correo.sin_pedido_automatico' and p.valor ? new.proveedor_codigo) then
    new.pedido_origen := null; new.pedido_tienda := null; new.pedido_numero := null; new.pedido_por := null;
    new.comprobacion := null; new.diferencias := null;
  elsif new.tipo = 'propuesta' and new.pedido_numero is not null and new.pedido_por like 'cita el pedido%'
        and regexp_replace(coalesce(new.documento_numero, ''), '\D', '', 'g') = new.pedido_numero::text then
    new.tipo := 'otro';
    new.pedido_por := 'es una copia de nuestro pedido ' || new.pedido_numero;
    new.comprobacion := null; new.diferencias := null;
  elsif new.tipo = 'propuesta' and c is not null then
    if coalesce(new.diferencias, 0) > 0
       and jsonb_array_length(coalesce(c->'faltan', '[]')) + jsonb_array_length(coalesce(c->'menos', '[]'))
         + jsonb_array_length(coalesce(c->'mas', '[]')) + jsonb_array_length(coalesce(c->'precio', '[]'))
         + jsonb_array_length(coalesce(c->'anadidos', '[]')) = 0
       and abs(coalesce((c->>'diferencia_total')::numeric, 0)) <= 0.005 * coalesce((c->>'lineas_pedido')::int, 0) + 0.005 then
      new.diferencias := 0;
    end if;
    if new.diferencias = 0 and new.estado = 'nuevo' and new.propuesta_aplicada_en is null and new.pedido_origen = 'ERP'
       and exists (select 1 from public.pedido_proveedor p
                    where p.tienda_terminal_codigo = new.pedido_tienda and p.numero = new.pedido_numero and p.estado = 'confirmado')
       and exists (select 1 from public.correo_proveedor_documento o
                    where o.id is distinct from new.id and o.pedido_origen = 'ERP' and o.pedido_tienda = new.pedido_tienda
                      and o.pedido_numero = new.pedido_numero and o.propuesta_aplicada_en is not null) then
      new.estado := 'revisado';
      new.pedido_por := left(coalesce(new.pedido_por, '') || ' · confirma el pedido ya aceptado', 200);
    end if;
  end if;
  return new;
end $$;
