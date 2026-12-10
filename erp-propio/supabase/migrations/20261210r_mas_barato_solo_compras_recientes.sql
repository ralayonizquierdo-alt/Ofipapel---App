-- «Más barato en otro proveedor»: solo con compras del último año y si no es menos de la mitad (Rober, 10/12/2026:
-- bobina 58062 «más barato en J.P.G. 1,48 € (98 % menos)» por una compra de 2016). Más de un 50 % de diferencia
-- suele ser otra unidad (rollo contra caja) y no un precio mejor. Avisos: de 212 a 28.
do $$
declare f text; def text; nuevo text;
begin
  foreach f in array array['fn_compras_semanal_propuesta', 'fn_compras_semanal_lineas'] loop
    def := pg_get_functiondef(('public.' || f)::regproc);
    if def like '%o.ultima_compra_fecha >= current_date - 365%' then continue; end if;
    nuevo := replace(def, 'and o.coste_neto > 0 and k.coste > 0 and o.coste_neto < k.coste',
      'and o.coste_neto > 0 and k.coste > 0 and o.coste_neto < k.coste and o.coste_neto >= k.coste * 0.5 and o.ultima_compra_fecha >= current_date - 365');
    if nuevo = def then raise exception 'Patrón no encontrado en %', f; end if;
    execute nuevo;
  end loop;
end $$;
