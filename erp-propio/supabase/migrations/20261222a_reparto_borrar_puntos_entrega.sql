-- Ubicaciones de los repartidores: el aviso les dice «30 días, después se borra sola».
-- El recorrido (reparto_posicion) ya se borra cada noche (20261113). Faltaba el punto donde se marcó cada entrega
-- (reparto_linea.marcado_lat / marcado_lng). Aquí se quita SOLO la ubicación: la entrega, su hora, quién la hizo y el cobro se quedan.

create or replace function reparto_privado.borrar_puntos_entrega()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare v_n integer;
begin
  -- Sin copia en la auditoría: apuntaría otra vez la ubicación que se está borrando.
  perform set_config('erp.sin_auditoria', 'on', true);
  update reparto_linea l set marcado_lat = null, marcado_lng = null
    from reparto r
   where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero
     and (l.marcado_lat is not null or l.marcado_lng is not null)
     and coalesce(l.entregado_en, l.intento2_en, l.intento1_en, r.fecha::timestamp at time zone 'Atlantic/Canary') < now() - interval '30 days';
  get diagnostics v_n = row_count;
  perform set_config('erp.sin_auditoria', '', true);
  return v_n;
end $function$;
revoke all on function reparto_privado.borrar_puntos_entrega() from public, anon, authenticated;

select cron.schedule('erp_borrar_puntos_entrega', '28 2 * * *', 'select reparto_privado.borrar_puntos_entrega()');
