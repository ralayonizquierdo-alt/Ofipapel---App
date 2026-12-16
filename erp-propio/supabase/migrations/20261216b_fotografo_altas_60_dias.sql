-- El Control de artículos nuevos mira 60 días, pero fn_fotografo_recoger solo mandaba al Fotógrafo las altas
-- de los últimos 30: las altas de 30 a 60 días sin foto salían en rojo y nadie las buscaba (14 el 16/12/2026,
-- metidas en la cola a mano ese día). Se iguala a 60 días.
do $$
declare d text := pg_get_functiondef('public.fn_fotografo_recoger()'::regprocedure);
begin
  if position('a.fecha_alta > current_date - 30' in d) = 0 then return; end if;
  execute replace(d, 'a.fecha_alta > current_date - 30', 'a.fecha_alta > current_date - 60');
end $$;
