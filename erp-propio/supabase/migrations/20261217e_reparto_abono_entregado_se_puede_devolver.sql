-- Reparto: un abono marcado «entregado» se puede añadir a la caja como devuelto en efectivo (Rober, 17/12/2026:
-- el abono 1106442 04 de LIBRERIA ALDAYO, -8,90 €, ruta 7, no salía al buscarlo en «Añadir factura o abono a mi caja»).
-- La búsqueda solo ofrecía lo entregado SIN cobrar; pero entregar un abono no dice si se devolvió el dinero, así que
-- los abonos (total < 0) entregados también se pueden apuntar.

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('reparto_privado.cobro_posterior_lineas'::regproc);
  if d like '%/* abono_entregado */%' then return; end if;
  n := replace(d, '(l.motivo_no_cobro is not null or l.marcado_por is null or l.entregado_en is null)',
                  '(l.motivo_no_cobro is not null or l.marcado_por is null or l.entregado_en is null or g.total < 0 /* abono_entregado */)');
  if n = d then raise exception 'cobro_posterior_lineas: patrón no encontrado'; end if;
  execute n;
end $$;
