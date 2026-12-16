-- Compras (Gestor 2.0): las ventas que cuentan son SOLO las de Ofipapel (almacén 04), igual que el stock.
-- Rober, 16/12/2026: «ya se ha dicho que solamente los stocks y las ventas se calculan de Ofipapel». Hasta hoy
-- mínimos, máximos, temporadas, campañas y el estudio sumaban también Hoja y Papel, Aliz 1 y Aliz 2 (almacenes
-- 01 y 02). Ejemplo: 85816 Canson A-3, «vende ~2,5/mes», de los que casi todo era del 01.
-- Una vista con lo de Ofipapel y las funciones de compras leen de ella en vez de la tabla entera.

create or replace view public.v_compras_venta_mensual
with (security_invoker = true) as
select * from public.venta_historico_mensual where almacen_codigo = '04';
comment on view public.v_compras_venta_mensual is
  'Ventas mensuales de Ofipapel (almacén 04), las únicas que usan los cálculos de compras (mínimos, temporadas, campañas).';
revoke all on public.v_compras_venta_mensual from anon;

do $$
declare f text; d text;
begin
  foreach f in array array[
    'public.fn_compras_politica_calcular()',
    'public.fn_compras_temporada_recalcular()',
    'public.fn_compras_campana_propuesta(date, date, numeric, text, text)',
    'public.fn_compras_estudio_minimos(date, integer)',
    'public.fn_compras_calcular_minimos(integer, integer, numeric, integer)'] loop
    d := pg_get_functiondef(f::regprocedure);
    if position('venta_historico_mensual' in d) > 0 then
      execute replace(d, 'venta_historico_mensual', 'v_compras_venta_mensual');
    end if;
  end loop;
end $$;

-- Rehacer con las ventas buenas.
select public.fn_compras_temporada_recalcular();
select public.fn_compras_politica_calcular();
