-- PARAR LA IMPORTACIÓN A GEMINISWIN CON GEMMA (Rober, 11/12/2026): «por ahora vamos a parar la importación con Gemma porque
-- me lío entre GeminisWin y ERP (parado ese paso de importar a Géminis hasta nueva orden)».
--
-- Interruptor compras.gemma_importar_gw (true/false). Con false, fn_gemma_pedidos_pendientes devuelve la lista vacía: Gemma
-- no sube nada aunque su tarea programada siga funcionando. Los Excel que se generen siguen guardándose y en cola
-- (compra_pedido_gw_envio, estado «pendiente»): no se pierde nada; al volver a poner true, Gemma los recoge.
-- Para reanudar: update parametro set valor = 'true' where clave = 'compras.gemma_importar_gw';

insert into public.parametro (clave, valor, descripcion, actualizado_en)
values ('compras.gemma_importar_gw', 'false'::jsonb,
        'Gemma importa en GeminisWin los Excel de pedidos del ERP (true) o está parada (false). Parada por Rober el 11/12/2026.', now())
on conflict (clave) do update set valor = excluded.valor, descripcion = excluded.descripcion, actualizado_en = now();

create or replace function public.fn_gemma_pedidos_pendientes(p_clave text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
begin
  if not fn_gemma_clave_ok(p_clave) then raise exception 'Clave del agente incorrecta.' using errcode = '42501'; end if;
  -- Parada (11/12/2026): sin pedidos para Gemma mientras el interruptor esté en false.
  if coalesce((select valor from parametro where clave = 'compras.gemma_importar_gw'), 'true'::jsonb) = 'false'::jsonb then
    return '[]'::jsonb;
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
           'envio', e.id, 'pedido', e.numero, 'proveedor', e.proveedor_codigo, 'proveedor_nombre', pr.nombre,
           'fichero', e.nombre, 'rutas', e.copia_ruta, 'lineas', e.lineas, 'base', e.total, 'nuevos', e.nuevos,
           'almacen', p.almacen_codigo, 'creado', e.creado_en) order by e.id)
      from compra_pedido_gw_envio e
      join pedido_proveedor p on p.tienda_terminal_codigo = e.tienda_terminal_codigo and p.numero = e.numero
      left join proveedor pr on pr.codigo = e.proveedor_codigo
     where e.estado = 'pendiente' and e.copiado_en is not null), '[]'::jsonb);
end $function$;
