-- Web nueva: «Novedades» no exigía foto, y todavía no hay ninguna (falta localizar las de GeminisWin),
-- así que el carrusel salía vacío. Ahora van primero las que tienen foto y después el resto, por fecha de alta.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.web_publica_portada()'::regprocedure);
  n := replace(d, 'where imagen is not null order by fecha_alta desc nulls last, codigo desc limit 24',
                  'order by (imagen is not null) desc, fecha_alta desc nulls last, codigo desc limit 24');
  if n = d then raise exception 'web_publica_portada: no se encontró el texto a cambiar'; end if;
  execute n;
end $$;
