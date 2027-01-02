-- Facturas electrónicas por la API de B2Brouter (Rober, 2/1/2027): qué id y estado les da B2Brouter al subirlas.
alter table public.factura_electronica_generada
  add column if not exists b2b_id bigint,
  add column if not exists b2b_estado text,
  add column if not exists b2b_error text,
  add column if not exists b2b_subida_en timestamptz;
