-- El reparto que genera el ERP copia el repartidor del último día de esa ruta. Si ese repartidor hoy está en otra ruta,
-- quien entra después desde el móvil quedaba de «ayudante» y el Control de Repartos enseñaba al de ayer («WALTER + ANTONIO»
-- en la ruta 6 el 14/12, con Walter en la ruta 5). Ahora: si el titular tiene otro reparto abierto ese día y aún no ha
-- marcado nada en este, el que entra pasa a ser el titular.
-- ¿El titular de este reparto está a la vez en otro abierto del mismo día y aquí no ha marcado nada?
create or replace function reparto_privado.titular_en_otra(r reparto)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from reparto o
                  where o.repartidor_codigo = r.repartidor_codigo and o.fecha = r.fecha and o.estado = 2 and not o.oculto
                    and (o.tienda_terminal_codigo, o.numero) <> (r.tienda_terminal_codigo, r.numero))
     and not exists (select 1 from reparto_linea l
                      where l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero
                        and l.marcado_por = r.repartidor_codigo)
$$;
revoke all on function reparto_privado.titular_en_otra(reparto) from public;

create or replace function public.fn_app_rep_compartir(p_token uuid, p_tienda text, p_numero bigint)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v_rep text := reparto_privado.sesion(p_token); r reparto;
begin
  select * into r from reparto where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found then raise exception 'Ese reparto no existe.'; end if;
  if r.estado <> 2 then raise exception 'Ese reparto ya está cerrado.'; end if;
  if coalesce((select prueba from repartidor_pin where repartidor_codigo = v_rep), false) and coalesce(r.ruta_codigo, '') not in ('99', '11') then
    raise exception 'Un repartidor de prueba no puede compartir una ruta real.';
  end if;
  if r.repartidor_codigo is null or (r.repartidor_codigo <> v_rep and reparto_privado.titular_en_otra(r)) then
    -- El vehículo era el del titular anterior: se vuelve a calcular para el nuevo (vehiculo_codigo a null = automático).
    update reparto set repartidor_codigo = v_rep, vehiculo_codigo = case when r.repartidor_codigo is null then vehiculo_codigo end, actualizado_en = now()
     where tienda_terminal_codigo = p_tienda and numero = p_numero;
    delete from reparto_compartido where tienda_terminal_codigo = p_tienda and numero = p_numero and repartidor_codigo = v_rep;
  elsif r.repartidor_codigo <> v_rep then
    insert into reparto_compartido (tienda_terminal_codigo, numero, repartidor_codigo) values (p_tienda, p_numero, v_rep)
    on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true);
end $function$;



-- Los de hoy que ya están así (ruta 6: Walter → Antonio; ruta 1: David → Julio): pasa a titular el único que entró.
with mal as (
  select r.tienda_terminal_codigo t, r.numero n, min(c.repartidor_codigo) nuevo
    from reparto r join reparto_compartido c on c.tienda_terminal_codigo = r.tienda_terminal_codigo and c.numero = r.numero
   where r.estado = 2 and r.fecha = current_date and reparto_privado.titular_en_otra(r)
   group by 1, 2 having count(*) = 1
), cambio as (
  update reparto r set repartidor_codigo = m.nuevo, vehiculo_codigo = null, actualizado_en = now() from mal m
   where r.tienda_terminal_codigo = m.t and r.numero = m.n returning r.tienda_terminal_codigo, r.numero, r.repartidor_codigo
)
delete from reparto_compartido c using cambio x
 where c.tienda_terminal_codigo = x.tienda_terminal_codigo and c.numero = x.numero and c.repartidor_codigo = x.repartidor_codigo;
