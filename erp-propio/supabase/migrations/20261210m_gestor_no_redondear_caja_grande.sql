-- Gestor semanal: no redondear a la caja cuando la caja es más del doble del máximo.
-- Caso real (10/12/2026): 46135 fundas Esselte, caja=100 en la ficha, máximo 8 → proponía
-- 100 paquetes (2.162 €). Afectaba a 46 artículos (6.729 €). Rober: «serán 10 cajas, no 100».
do $$
declare def text; nuevo text;
begin
  def := pg_get_functiondef('public.fn_compras_semanal_propuesta'::regproc);
  if def like '%c.unidades_por_caja <= 2 * c.maximo%' then return; end if;
  nuevo := replace(def,
    'coalesce(c.unidades_por_caja, 0) > 1 and c.pedir0 > 0 and not exists',
    'coalesce(c.unidades_por_caja, 0) > 1 and c.unidades_por_caja <= 2 * c.maximo and c.pedir0 > 0 and not exists');
  if nuevo = def then raise exception 'Patrón de redondeo no encontrado'; end if;
  execute nuevo;
end $$;
