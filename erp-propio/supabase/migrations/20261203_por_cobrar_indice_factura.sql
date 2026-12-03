-- La búsqueda de la forma de pago de la factura (20261203_por_cobrar_forma_pago_de_la_factura)
-- comparaba gw_factura.numero::text sin índice: fn_reparto_control_por_cobrar pasaba de 8 s
-- (statement timeout) y Control de repartos daba 500 cada 20 s. Se compara como número y se indexa.
create index if not exists gw_factura_numero_idx on public.gw_factura (numero);

do $$
declare d text;
begin
  d := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  if position('f.numero::text = split_part(btrim(g.factura_numero), '' '', 1)' in d) > 0 then
    d := replace(d,
      'f.numero::text = split_part(btrim(g.factura_numero), '' '', 1)',
      'f.numero = nullif(regexp_replace(split_part(btrim(g.factura_numero), '' '', 1), ''\D'', '''', ''g''), '''')::bigint');
    execute d;
  end if;
end $$;
