-- Un pedido pasado a otra ruta seguía «asignado» al repartidor de origen (Rober, 7/12/2026: Carlos le pasó a Julio la
-- venta de SELECT SERVICE PARTNER, Julio la aceptó y no le salía). Con asignado_a de otro, la app de Julio tomaba su
-- ruta por compartida y, con «Solo los míos» (lo que sale por defecto en Repartir), escondía ese pedido.
-- mover_linea (traspasos de la app, cambios de ruta de oficina y del ERP) deja ahora el pedido sin asignar.
do $$
declare d text := pg_get_functiondef('reparto_privado.mover_linea'::regproc);
  a text := $a$set tienda_terminal_codigo = p_dest_tienda, numero = p_dest_numero, orden = null, comprobado_en = null$a$;
begin
  if position('asignado_a = null' in d) = 0 then
    if position(a in d) = 0 then raise exception 'mover_linea: no encuentro el update'; end if;
    d := replace(d, a, a || ', asignado_a = null');
    execute d;
  end if;
end $$;

-- Los que ya se movieron y siguen asignados a quien los pasó (repartos abiertos).
update reparto_linea l set asignado_a = null
  from reparto r
 where r.tienda_terminal_codigo = l.tienda_terminal_codigo and r.numero = l.numero and r.estado = 2
   and l.asignado_a is not null and l.asignado_a is distinct from r.repartidor_codigo
   and not exists (select 1 from reparto_compartido c where c.tienda_terminal_codigo = r.tienda_terminal_codigo and c.numero = r.numero)
   and exists (select 1 from reparto_cambio_ruta m where m.venta_tienda_codigo = l.venta_tienda_codigo and m.venta_numero = l.venta_numero
                 and m.a_tienda = l.tienda_terminal_codigo and m.a_numero = l.numero);
