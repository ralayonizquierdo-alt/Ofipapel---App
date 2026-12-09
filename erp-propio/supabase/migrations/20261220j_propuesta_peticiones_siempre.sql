-- Rober, 9/12/2026: «no está añadiendo las peticiones». Iban fuera cuando el stock (sumado de todos los almacenes)
-- ya las cubría. Ahora una petición pendiente entra siempre en la propuesta por sus unidades, salvo lo que ya
-- viene en camino (pedido hecho y sin recibir). Las devoluciones (tipo 2/3, cantidades negativas) siguen fuera.
do $$
declare v text;
begin
  v := pg_get_functiondef('public.fn_compras_semanal_propuesta(text)'::regprocedure);
  if position('case when b.minimo > 0 and not b.alterno and b.stock_usado + b.camino - b.pedidas <= b.minimo
                  then' in v) = 0 or position('           end as pedir0' in v) = 0 then
    raise exception 'fn_compras_semanal_propuesta no tiene el trozo esperado';
  end if;
  v := replace(v, 'case when b.minimo > 0 and not b.alterno and b.stock_usado + b.camino - b.pedidas <= b.minimo
                  then', 'greatest(case when b.pedidas > 0 then ceil(b.pedidas - b.camino) else 0 end,
           case when b.minimo > 0 and not b.alterno and b.stock_usado + b.camino - b.pedidas <= b.minimo
                  then');
  v := replace(v, '           end as pedir0', '           end) as pedir0');
  execute v;
end $$;
