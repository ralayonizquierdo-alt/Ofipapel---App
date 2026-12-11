-- Tarifas grandes (3/12/2026): el bucket de los documentos de proveedores admitía 15 MB y E-milio cortaba en 12 MB.
-- Las tarifas en Excel/CSV se leen ya por streaming (xlsx_stream.ts), así que el tope sube a 25 MB (los PDF siguen en
-- 12 MB en E-milio: esos los lee la IA).
update storage.buckets set file_size_limit = 25000000 where id = 'correo_proveedores';
