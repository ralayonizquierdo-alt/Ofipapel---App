-- Rober, 14/12/2026: «quiero que salga en Comerciales, le cambié la ruta en GeminisWin». Se deshace 20261214e (que la
-- quitaba de Comerciales por ir en un reparto) y se hace al revés: manda la ruta de GeminisWin.
--  1. Si en GeminisWin se le pone a una venta una ruta de comerciales (parametro reparto.rutas_comercial, ["12"]), sale
--     de los repartos abiertos del ERP en los que el repartidor aún no la ha tocado, como cuando se le quita el reparto.
--  2. El abono 54/2473987 (I.E.S. Ichasagua), que Julio llegó a marcar en la ruta 1 a las 13:42, justo antes del cambio
--     (13:45), pasa a Comerciales a mano.
do $$
declare v text := pg_get_functiondef('public.fn_reparto_ventas_comerciales()'::regprocedure);
begin
  if position('va_en_reparto' in v) = 0 then return; end if;
  v := regexp_replace(v, '\s*and not exists \(select 1 from reparto_linea l /\* va_en_reparto \*/.*?and not r\.oculto\)', '', 's');
  if position('va_en_reparto' in v) > 0 then raise exception 'no se pudo deshacer 20261214e'; end if;
  execute v;
end $$;

create or replace function public.fn_trg_reparto_gw_venta_a_comerciales() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
declare v_rutas jsonb := coalesce((select valor from parametro where clave = 'reparto.rutas_comercial'), '["12"]'::jsonb);
begin
  if v_rutas ? coalesce(new.ruta_venta, '') and not (v_rutas ? coalesce(old.ruta_venta, '')) then
    update reparto_linea l
       set estado = 'anulado', actualizado_en = now(), quitado_en = now(), quitado_por = 'GeminisWin',
           estado_observaciones = 'Pasada a Comerciales: en GeminisWin tiene la ruta ' || new.ruta_venta
      from reparto r
     where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero and r.estado = 2
       and l.venta_tienda_codigo = new.venta_tienda_codigo and l.venta_numero = new.venta_numero
       and l.estado in ('pendiente', 'viene_anterior') and l.entregado_en is null and l.intento1_en is null;
  end if;
  return new;
end $function$;
drop trigger if exists trg_reparto_gw_venta_a_comerciales on public.reparto_gw_venta;
create trigger trg_reparto_gw_venta_a_comerciales after update of ruta_venta on public.reparto_gw_venta
  for each row execute function public.fn_trg_reparto_gw_venta_a_comerciales();

update reparto_linea
   set estado = 'anulado', actualizado_en = now(), quitado_en = now(), quitado_por = 'ROBER',
       estado_observaciones = 'Pasado a Comerciales: en GeminisWin se le puso la ruta 12 (antes: recogido por Julio en la ruta 1 a las 13:42)'
 where venta_tienda_codigo = '54' and venta_numero = 2473987 and tienda_terminal_codigo = '47' and numero = 900099 and estado = 'entregado'
   and liquidacion_id is null and abono_validado_en is null;

insert into reparto_venta_comercial (venta_tienda_codigo, venta_numero, pasado_por, pasado_en, motivo)
values ('54', 2473987, 'ROBER', now(), 'Ruta cambiada a 12 en GeminisWin')
on conflict do nothing;
