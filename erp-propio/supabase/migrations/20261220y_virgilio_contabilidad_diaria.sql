-- El puente de contabilidad carga una vez al día, a las 20:00.
-- En el informe de Virgilio sale en rojo si la última carga buena tiene más de 26 horas
-- (62 los lunes, por el fin de semana), además de cuando da error.
do $do$
declare d text := pg_get_functiondef('public.fn_virgilio_estado_extra'::regproc);
        viejo text := $v$    v_ok := c.estado = 'completa' and coalesce((c.volcado->>'ok')::boolean, true) and c.error is null;
    v := v || format(fila, 'Puente de contabilidad', case when v_ok then verde else rojo end,
         case when v_ok then 'Última carga ' else 'Con error · ' end$v$;
        nuevo text := $n$    v_ok := c.estado = 'completa' and coalesce((c.volcado->>'ok')::boolean, true) and c.error is null;
    t := coalesce(c.terminada_en, c.empezada_en);
    n := case when not v_ok then 1
              when t > now() - (case when extract(isodow from h) = 1 then interval '62 hours' else interval '26 hours' end) then 0
              else 2 end;
    v_ok := n = 0;
    v := v || format(fila, 'Puente de contabilidad', case when v_ok then verde else rojo end,
         case n when 0 then 'Funcionando · ' when 1 then 'Con error · ' else 'Parado desde ' end$n$;
begin
  if position('62 hours' in d) > 0 then return; end if;
  if position(viejo in d) = 0 then raise exception 'No encuentro el bloque de contabilidad'; end if;
  execute replace(d, viejo, nuevo);
end $do$;
