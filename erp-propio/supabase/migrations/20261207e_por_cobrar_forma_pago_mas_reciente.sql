-- «Por cobrar»: la forma de pago de la factura gana solo si el espejo (gw_factura) es más reciente que la copia del puente
-- (Rober, 7/12/2026: Mascots seguía «Contado» con la factura ya en transferencia inmediata). Desde hoy el puente manda la
-- forma de pago de la FACTURA (puente_reparto.py, forma_de), cada 5 min; el espejo se copia mucho menos a menudo y, si
-- está atrasado, tapaba el dato bueno.
do $$
declare d text := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  a1 text := $a$coalesce(nullif(fpf.tipo_credito, ''), g.forma_pago_texto)$a$;
  b1 text := $a$case when fpf.copiado_en > g.actualizado_en then coalesce(nullif(fpf.tipo_credito, ''), g.forma_pago_texto) else coalesce(g.forma_pago_texto, nullif(fpf.tipo_credito, '')) end$a$;
  a2 text := $a$(select f.tipo_credito from gw_factura f$a$;
  b2 text := $a$(select f.tipo_credito, f.copiado_en from gw_factura f$a$;
begin
  if position('fpf.copiado_en' in d) > 0 then return; end if;
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'por_cobrar: no encuentro la forma de pago de la factura'; end if;
  d := replace(replace(d, a1, b1), a2, b2);
  execute d;
end $$;
