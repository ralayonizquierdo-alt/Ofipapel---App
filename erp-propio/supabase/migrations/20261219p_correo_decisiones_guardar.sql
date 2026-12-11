-- Correo de proveedores: las decisiones por diferencia se guardan de verdad (6/12/2026).
-- correo_proveedor_documento solo tiene política de LECTURA para el ERP: el navegador hacía un update directo de
-- «decisiones» y de «ajustes_aplicados_en», que RLS dejaba en 0 filas sin dar error. En pantalla parecía guardado y al
-- recargar se perdía (comprobado el 6/12: ningún documento tenía decisiones). Ahora se escribe con funciones que
-- comprueban el permiso del Gestor de Pedidos y solo tocan esas columnas. fn_compras_propuesta_aceptar pasa a security
-- definer por lo mismo (marca el documento como aplicado), con la misma comprobación de permiso al empezar.

create or replace function public.fn_correo_decidir(p_id bigint, p_clave text, p_valor text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v jsonb;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  if p_clave !~ '^(faltan|menos|mas|precio):[0-9]{1,4}$' then raise exception 'Diferencia no válida.'; end if;
  if p_valor is not null and p_valor <> '' and p_valor not in ('reclamar', 'aceptar', 'excluir') then
    raise exception 'Decisión no válida.';
  end if;
  update correo_proveedor_documento
     set decisiones = case when coalesce(p_valor, '') = '' then coalesce(decisiones, '{}'::jsonb) - p_clave
                           else coalesce(decisiones, '{}'::jsonb) || jsonb_build_object(p_clave, p_valor) end
   where id = p_id and propuesta_aplicada_en is null
  returning decisiones into v;
  if v is null then raise exception 'No se puede cambiar: el documento no existe o su propuesta ya se aplicó al pedido.'; end if;
  return v;
end $$;
revoke all on function public.fn_correo_decidir(bigint, text, text) from public, anon;
grant execute on function public.fn_correo_decidir(bigint, text, text) to authenticated;

create or replace function public.fn_correo_ajustes_aplicados(p_id bigint)
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v timestamptz;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  update correo_proveedor_documento set ajustes_aplicados_en = coalesce(ajustes_aplicados_en, now())
   where id = p_id returning ajustes_aplicados_en into v;
  return v;
end $$;
revoke all on function public.fn_correo_ajustes_aplicados(bigint) from public, anon;
grant execute on function public.fn_correo_ajustes_aplicados(bigint) to authenticated;

alter function public.fn_compras_propuesta_aceptar(bigint) security definer;
