-- Control de Repartos · por cobrar (Rober, 11/12/2026): junto a la hora de entrega, la fecha («27/11 10:33»).
do $$
declare d text;
begin
  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('''DD/MM HH24:MI''' in d) = 0 then
    d := replace(d, '''hora'', to_char(l.entregado_en at time zone ''Atlantic/Canary'', ''HH24:MI'')',
                    '''hora'', to_char(l.entregado_en at time zone ''Atlantic/Canary'', ''DD/MM HH24:MI'')');
    if position('''DD/MM HH24:MI''' in d) = 0 then raise exception 'por_cobrar: no encuentro la hora'; end if;
    execute d;
  end if;
end $$;
