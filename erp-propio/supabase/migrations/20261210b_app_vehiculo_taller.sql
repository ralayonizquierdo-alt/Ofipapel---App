-- App: los vehículos en el taller también salen en la lista, en rojo «EN TALLER» (Rober, 10/12/2026). Se pueden
-- elegir: se entiende que el repartidor lo ha recogido del taller, así que al elegirlo deja de estar «En taller».

create or replace function public.fn_app_rep_vehiculos(p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token);
begin
  return jsonb_build_object(
    'habitual', (select vehiculo_codigo from repartidor where codigo = v_rep),
    'habitual_taller', (select v.matricula from repartidor r join vehiculo v on v.codigo = r.vehiculo_codigo where r.codigo = v_rep and v.en_taller),
    'lista', coalesce((select jsonb_agg(jsonb_build_object('codigo', v.codigo, 'matricula', v.matricula, 'descripcion', v.descripcion, 'en_taller', v.en_taller,
                                                           'lo_lleva', (select coalesce(nullif(rp.nombre_corto, ''), rp.nombre) from reparto o join repartidor rp on rp.codigo = o.repartidor_codigo
                                                                         where o.vehiculo_codigo = v.codigo and o.estado = 2 and not o.oculto and o.fecha = fn_app_rep_hoy() and o.repartidor_codigo <> v_rep limit 1))
                                        order by v.en_taller, v.matricula)
                         from vehiculo v where not v.deshabilitado), '[]'::jsonb));
end $$;

create or replace function public.fn_app_rep_vehiculo(p_token uuid, p_vehiculo text, p_tienda text default null, p_numero bigint default null) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rep text := reparto_privado.sesion(p_token); v_n int; v_taller boolean;
begin
  select en_taller into v_taller from vehiculo where codigo = p_vehiculo and not deshabilitado;
  if p_vehiculo is null or v_taller is null then
    return jsonb_build_object('ok', false, 'error', 'Ese vehículo no existe o está dado de baja.');
  end if;
  perform set_config('erp.origen', 'App reparto · ' || v_rep || ' · vehículo', true);
  -- Lo ha recogido del taller.
  if v_taller then update vehiculo set en_taller = false where codigo = p_vehiculo; end if;
  update reparto set vehiculo_codigo = p_vehiculo, vehiculo_confirmado_en = now()
   where estado = 2 and not oculto
     and ((repartidor_codigo = v_rep and fecha <= fn_app_rep_hoy())
          or (tienda_terminal_codigo = p_tienda and numero = p_numero and (repartidor_codigo is null or repartidor_codigo = v_rep)));
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'repartos', v_n, 'del_taller', v_taller, 'matricula', (select matricula from vehiculo where codigo = p_vehiculo));
end $$;
