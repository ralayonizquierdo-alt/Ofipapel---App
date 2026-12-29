-- Rober, 28/12/2026 (corrige 20261228f): «Excluir» quita siempre la línea entera. Para quedarse con lo que ha llegado
-- de una línea incompleta está «Aceptar stock disponible» (la decisión «aceptar» de un «llega menos»).
do $$
declare s text; a int; b int;
begin
  s := pg_get_functiondef('public.fn_compras_propuesta_aceptar(bigint)'::regprocedure);
  a := position(E'  -- llega menos: lo servido se queda' in s);
  if a = 0 then return; end if;
  b := position(E'  end if;\n' in substr(s, a)) + a - 1 + length(E'  end if;\n');
  execute substr(s, 1, a - 1) || substr(s, b);
end $$;
