-- Caja de repartidores: comprobar la tarjeta contra el cierre del datáfono (Rober, 22/12/2026). Hasta ahora la liquidación
-- solo cuadraba el efectivo; lo marcado «con tarjeta» era lo que decía el repartidor y nadie lo comparaba con nada (caso
-- Obsidian, factura 1106620, liquidación 128: marcada con tarjeta y en GeminisWin sin cobrar, transferencia).
-- Ahora la caja escribe el total del cierre del datáfono; si no coincide con lo marcado con tarjeta, no deja liquidar sin
-- nota que explique la diferencia. Queda guardado en reparto_liquidacion.datafono.
-- p_datafono es opcional en la función para no romper la app publicada mientras no se publique la nueva (la exige la pantalla).

alter table public.reparto_liquidacion add column if not exists datafono numeric(12, 2);

do $$
declare v text; n text;
begin
  v := pg_get_functiondef('public.fn_app_rep_liquidar(uuid, jsonb, numeric, text, numeric)'::regprocedure);
  n := replace(v, 'p_descuento numeric DEFAULT 0)', 'p_descuento numeric DEFAULT 0, p_datafono numeric DEFAULT NULL::numeric)');
  n := replace(n, '  v_desc := greatest(least(v_desc, v_esp), 0);',
'  -- Cierre del datáfono: tiene que coincidir con lo marcado con tarjeta, o llevar nota que explique la diferencia.
  if p_datafono is not null then
    if p_datafono < 0 then raise exception ''El cierre del datáfono no puede ser negativo.''; end if;
    if abs(round(p_datafono, 2) - round(v_tar, 2)) > 0.005 and nullif(btrim(coalesce(p_nota, '''')), '''') is null then
      raise exception ''El datáfono marca % € y lo cobrado con tarjeta suma % €. Revisa qué factura no se cobró con tarjeta, o explica la diferencia en la nota.'',
        to_char(round(p_datafono, 2), ''FM999990.00''), to_char(round(v_tar, 2), ''FM999990.00'');
    end if;
  end if;
  v_desc := greatest(least(v_desc, v_esp), 0);');
  n := replace(n, 'update reparto_liquidacion set esperado = v_esp, tarjeta = v_tar,', 'update reparto_liquidacion set esperado = v_esp, tarjeta = v_tar, datafono = round(p_datafono, 2),');
  n := replace(n, '''tarjeta'', v_tar, ''talon'', v_tal,', '''tarjeta'', v_tar, ''datafono'', round(p_datafono, 2), ''talon'', v_tal,');
  if (length(n) - length(replace(n, 'p_datafono', ''))) / length('p_datafono') < 7 then
    raise exception 'fn_app_rep_liquidar: no encuentro dónde meter el datáfono';
  end if;
  drop function public.fn_app_rep_liquidar(uuid, jsonb, numeric, text, numeric);
  execute n;
end $$;
grant execute on function public.fn_app_rep_liquidar(uuid, jsonb, numeric, text, numeric, numeric) to anon, authenticated, service_role;
