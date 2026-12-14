-- Igual que 20261214a, y además cuando el titular no tiene la app abierta (ninguna sesión viva): está de vacaciones o
-- no trabaja ese día (Jesús en la ruta 3 el 14/12, de vacaciones; las vacaciones viven en otra app y el reparto no las
-- ve). Quien entra desde el móvil pasa a titular si el que figura no ha marcado nada en ese reparto y, o bien está en
-- otro reparto abierto ese día, o bien no tiene sesión en la app.
create or replace function reparto_privado.titular_en_otra(r reparto)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select not exists (select 1 from reparto_linea l
                      where l.tienda_terminal_codigo = r.tienda_terminal_codigo and l.numero = r.numero
                        and l.marcado_por = r.repartidor_codigo)
     and (exists (select 1 from reparto o
                   where o.repartidor_codigo = r.repartidor_codigo and o.fecha = r.fecha and o.estado = 2 and not o.oculto
                     and (o.tienda_terminal_codigo, o.numero) <> (r.tienda_terminal_codigo, r.numero))
          or not exists (select 1 from reparto_app_sesion s where s.repartidor_codigo = r.repartidor_codigo and s.caduca_en > now()))
$$;

-- Hoy: los repartos con un solo «ayudante» y titular ausente pasan a ese ayudante (ruta 3: Jesús → Juan).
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
