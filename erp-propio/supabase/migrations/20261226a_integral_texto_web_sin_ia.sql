-- Integral / Mándatelo (50403): el texto de características para la web tampoco lo redacta la IA (Rober, 26/12/2026:
-- «quita la IA para los textos de Integral; deben ser idénticos a su web»). A mano se puede seguir escribiendo.
create or replace function public.fn_compras_sin_alta_web(p_tienda text, p_numero bigint, p_linea integer, p_texto text, p_por text default 'manual')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  if p_por = 'ia' and exists (select 1 from pedido_proveedor p where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero
                                 and fn_compras_proveedor_sin_ia(p.proveedor_codigo)) then
    return; -- Integral: sin texto de la IA
  end if;
  update pedido_proveedor_linea_sin_alta
     set web_observaciones = nullif(left(btrim(coalesce(p_texto, '')), 2000), ''),
         web_observaciones_por = case when nullif(btrim(coalesce(p_texto, '')), '') is null then null else p_por end
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea
     and (p_por = 'manual' or web_observaciones_por is distinct from 'manual');
end $function$;
