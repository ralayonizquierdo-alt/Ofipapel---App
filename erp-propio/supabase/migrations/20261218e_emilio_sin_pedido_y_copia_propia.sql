-- E-milio (gerencia, 16/12/2026):
-- 1) Los documentos de los proveedores de «correo.sin_pedido_automatico» (Inforpor, UFP, Exadi) NUNCA se enlazan
--    ni se comparan con un pedido: son siempre de pedidos que aún no están metidos en Compras. Solo se descargan y
--    se guardan. Antes la regla solo saltaba con el texto «único pedido abierto» y dejó de funcionar al cambiar ese
--    texto a «único pedido Pendiente del proveedor» (15/12/2026).
-- 2) Si un adjunto es NUESTRO PROPIO pedido que el proveedor devuelve (su número de documento es el del pedido que
--    cita), no es una propuesta: queda como «otro», enlazado al pedido pero sin comparar.
create or replace function public.fn_correo_sin_pedido_automatico() returns trigger
language plpgsql set search_path to 'public' as $$
begin
  if exists (select 1 from public.parametro p where p.clave = 'correo.sin_pedido_automatico' and p.valor ? new.proveedor_codigo) then
    new.pedido_origen := null; new.pedido_tienda := null; new.pedido_numero := null; new.pedido_por := null;
    new.comprobacion := null; new.diferencias := null;
  elsif new.tipo = 'propuesta' and new.pedido_numero is not null and new.pedido_por like 'cita el pedido%'
        and regexp_replace(coalesce(new.documento_numero, ''), '\D', '', 'g') = new.pedido_numero::text then
    new.tipo := 'otro';
    new.pedido_por := 'es una copia de nuestro pedido ' || new.pedido_numero;
    new.comprobacion := null; new.diferencias := null;
  end if;
  return new;
end $$;

update public.parametro set descripcion = 'E-milio: proveedores cuyos documentos nunca se enlazan ni se comparan con un pedido (solo se descargan y se guardan): Exadi, UFP, Inforpor.'
 where clave = 'correo.sin_pedido_automatico';
