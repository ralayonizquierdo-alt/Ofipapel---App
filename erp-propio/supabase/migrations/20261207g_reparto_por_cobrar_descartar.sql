-- Sacar una factura de las incidencias de «Por cobrar» por decisión de la oficina, sin tocar GeminisWin (Rober, 7/12/2026:
-- «quita de incidencias las facturas de MASCOTS SOLUTION, S.L.»: factura 1101943 04, venta 54/2466063, 7,02 € de contado
-- que sigue pendiente en GeminisWin). La venta no cambia; solo deja de salir. Para que vuelva: poner a null las columnas.
alter table public.reparto_linea
  add column if not exists cobro_descartado_en timestamptz,
  add column if not exists cobro_descartado_por text,
  add column if not exists cobro_descartado_motivo text;

do $$
declare d text := pg_get_functiondef('reparto_privado.por_cobrar(boolean,boolean)'::regprocedure);
  a text := $a$and l.estado = 'entregado' and l.incidencia is null$a$;
begin
  if position('cobro_descartado_en' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'por_cobrar: no encuentro dónde añadir el descarte'; end if;
  d := replace(d, a, a || ' and l.cobro_descartado_en is null');
  execute d;
end $$;

update public.reparto_linea l
   set cobro_descartado_en = now(), cobro_descartado_por = 'Rober (vía Claude Code)',
       cobro_descartado_motivo = 'Quitada de incidencias por orden de Rober (7/12/2026)'
  from public.reparto_gw_venta g
 where g.venta_tienda_codigo = l.venta_tienda_codigo and g.venta_numero = l.venta_numero
   and g.cliente_codigo = '16380' and l.estado = 'entregado' and l.cobro_descartado_en is null;
