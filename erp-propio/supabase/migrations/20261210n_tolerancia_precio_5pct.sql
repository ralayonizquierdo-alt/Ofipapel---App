-- E-milio: sube el margen de diferencia de precio que no avisa (Rober, 10/12/2026: «tenemos que subir
-- el baremo... si no voy a tener que estar validando siempre»). Estaba en 0,4 % y 0,01 €.
-- Con 5 % y 0,10 € dejan de saltar ~4 de cada 10 avisos de los últimos 60 días.
-- Se cambia en Archivo → Parámetros.
update public.parametro set valor = '5'::jsonb    where clave = 'compras.tolerancia_precio_pct';
update public.parametro set valor = '0.10'::jsonb where clave = 'compras.tolerancia_precio_eur';
