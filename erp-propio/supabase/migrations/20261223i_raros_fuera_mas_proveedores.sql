-- Gestor 2.0 → «Raros por decidir» (Rober, 20/12/2026): más proveedores fuera de la lista.
-- Talens, Draeger, Cabero (estacional), Sanoma, Clementoni, Susaeta, Sellografía Cedrés, Artist, Canary Books, Logitur, Safta y Discana (Grefusa).
insert into public.compra_raro_proveedor_fuera (proveedor_codigo, motivo) values
  ('01320', 'Talens (Aliz): no se decide en Raros'),
  ('01930', 'Draeger: no se decide en Raros'),
  ('05610', 'Cabero: estacional, no se decide en Raros'),
  ('05612', 'Cabero: estacional, no se decide en Raros'),
  ('50582', 'Sanoma: no se decide en Raros'),
  ('01455', 'Clementoni: no se decide en Raros'),
  ('50541', 'Susaeta: no se decide en Raros'),
  ('50752', 'Sellografía Cedrés: no se decide en Raros'),
  ('01325', 'Artist (Bellas Artes): no se decide en Raros'),
  ('50596', 'Canary Books: no se decide en Raros'),
  ('50589', 'Logitur: no se decide en Raros'),
  ('01225', 'Safta: no se decide en Raros'),
  ('50305', 'Discana (Grefusa): no se decide en Raros')
on conflict do nothing;
