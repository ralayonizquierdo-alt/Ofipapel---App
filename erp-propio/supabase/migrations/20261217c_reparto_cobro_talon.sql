-- Reparto: cobro con TALÓN (Rober, 17/12/2026: Juan cobró con talón la factura 1106480 04 de EL KILO y la caja solo
-- ofrecía efectivo o tarjeta). El talón es un papel que el repartidor entrega en administración como el efectivo,
-- pero no es dinero contado: no suma en «tiene que entregar en efectivo» y se apunta aparte en la liquidación.

alter table reparto_linea drop constraint reparto_linea_cobro_medio_chk;
alter table reparto_linea add constraint reparto_linea_cobro_medio_chk
  check (cobro_medio is null or cobro_medio in ('efectivo', 'tarjeta', 'talon'));

alter table reparto_cobro_suelto drop constraint reparto_cobro_suelto_medio_check;
alter table reparto_cobro_suelto add constraint reparto_cobro_suelto_medio_check
  check (medio in ('efectivo', 'tarjeta', 'talon'));

alter table reparto_liquidacion add column if not exists talon numeric not null default 0;

do $$
declare d text; n text;
begin
  -- fn_app_rep_marcar: «entregado» admite p_detalle = 'talon'.
  d := pg_get_functiondef('public.fn_app_rep_marcar'::regproc);
  if d not like '%/* cobro_talon */%' then
    n := replace(d, 'p_detalle in (''efectivo'', ''tarjeta'')', 'p_detalle in (''efectivo'', ''tarjeta'', ''talon'')');
    n := replace(n, 'case p_detalle when ''tarjeta'' then ''Cobrado con tarjeta'' else',
                    'case p_detalle when ''tarjeta'' then ''Cobrado con tarjeta'' when ''talon'' then ''Cobrado con talón'' /* cobro_talon */ else');
    if n = d or n not like '%/* cobro_talon */%' then raise exception 'fn_app_rep_marcar: patrón no encontrado'; end if;
    execute n;
  end if;

  -- fn_app_rep_cobro_posterior: «Añadir factura o abono a mi caja» admite talón.
  d := pg_get_functiondef('public.fn_app_rep_cobro_posterior'::regproc);
  if d not like '%/* cobro_talon */%' then
    n := replace(d, 'if p_medio not in (''efectivo'', ''tarjeta'') then raise exception ''Elige efectivo o tarjeta.'';',
                    'if p_medio not in (''efectivo'', ''tarjeta'', ''talon'') /* cobro_talon */ then raise exception ''Elige efectivo, tarjeta o talón.'';');
    if (length(n) - length(replace(n, '/* cobro_talon */', ''))) / length('/* cobro_talon */') <> 2 then
      raise exception 'fn_app_rep_cobro_posterior: patrón no encontrado';
    end if;
    execute n;
  end if;

  -- fn_app_rep_liquidar: el talón se suma aparte (ni efectivo esperado ni tarjeta).
  d := pg_get_functiondef('public.fn_app_rep_liquidar'::regproc);
  if d not like '%/* cobro_talon */%' then
    n := replace(d, 'v_tar numeric := 0;', 'v_tar numeric := 0; v_tal numeric := 0; /* cobro_talon */');
    n := replace(n, 'if x.medio = ''tarjeta'' then v_tar := v_tar + v_imp; else',
                    'if x.medio = ''tarjeta'' then v_tar := v_tar + v_imp; elsif x.medio = ''talon'' then v_tal := v_tal + v_imp; else');
    n := replace(n, 'if x.cobro_medio = ''tarjeta'' then v_tar := v_tar + v_imp; else',
                    'if x.cobro_medio = ''tarjeta'' then v_tar := v_tar + v_imp; elsif x.cobro_medio = ''talon'' then v_tal := v_tal + v_imp; else');
    n := replace(n, 'tarjeta = v_tar, facturas = v_n', 'tarjeta = v_tar, talon = v_tal, facturas = v_n');
    n := replace(n, '''tarjeta'', v_tar, ''entregado''', '''tarjeta'', v_tar, ''talon'', v_tal, ''entregado''');
    if (length(n) - length(replace(n, 'v_tal', ''))) / 5 <> 7 then raise exception 'fn_app_rep_liquidar: patrón no encontrado'; end if;
    execute n;
  end if;
end $$;
