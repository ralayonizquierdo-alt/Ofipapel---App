-- Pendrives (Rober, 6/12/2026, corrigiendo lo anterior): el 132755 es KINGSTON (en GeminisWin está mal como
-- Kensington; sus EAN 0740617… sí son de Kingston) y el 125225 es SanDisk, el de doble punta. Solo datos.
update public.foto_articulo_nuevo set buscar_como = 'Kingston pendrive 512GB USB 3.2', marca = 'KINGSTON', actualizado_en = now()
 where articulo_codigo = '132755' and estado = 'sin_foto' and foto_ruta is null;
update public.foto_articulo_nuevo set buscar_como = 'SanDisk Dual Drive USB Type-C 64GB pendrive doble punta', actualizado_en = now()
 where articulo_codigo = '125225' and estado = 'sin_foto' and foto_ruta is null;
