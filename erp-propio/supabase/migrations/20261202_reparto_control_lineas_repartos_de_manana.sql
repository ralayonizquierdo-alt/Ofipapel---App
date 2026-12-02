-- Control de Repartos (Rober, 2/12/2026): «▾ Pedidos» no enseñaba nada en las rutas ya generadas para MAÑANA. El seguimiento
-- sí las lista (todo reparto abierto, estado 2), pero las líneas solo traían los de hoy o abiertos de días anteriores.
do $$
declare d text := pg_get_functiondef('public.fn_reparto_control_lineas(date)'::regprocedure);
begin
  if position('where (r.fecha = v_dia or r.estado = 2) and not r.oculto' in d) = 0 then
    d := replace(d, 'where (r.fecha = v_dia or (r.estado = 2 and r.fecha < v_dia)) and not r.oculto',
                    'where (r.fecha = v_dia or r.estado = 2) and not r.oculto');
    if position('where (r.fecha = v_dia or r.estado = 2) and not r.oculto' in d) = 0 then raise exception 'fn_reparto_control_lineas: no encuentro el filtro'; end if;
    execute d;
  end if;
end $$;
