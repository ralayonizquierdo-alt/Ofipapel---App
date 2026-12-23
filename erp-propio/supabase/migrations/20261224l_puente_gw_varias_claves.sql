-- APLICADA el 23/12/2026 (Rober, mudanza al PC de Gemma). reparto_privado.puente_gw admitía UNA sola clave (fila única).
-- Ahora admite una por equipo: la de MONICA sigue y se añade la del PC de Gemma. Solo se guarda la huella (sha256).
-- La huella nueva se dio de alta a mano en la base; no va en el repositorio.
alter table reparto_privado.puente_gw drop constraint puente_gw_pkey, drop constraint puente_gw_id_check;
alter table reparto_privado.puente_gw drop column id, add column equipo text, add column creado_en timestamptz not null default now();
update reparto_privado.puente_gw set equipo = 'MONICA';
alter table reparto_privado.puente_gw alter column equipo set not null, alter column clave_sha256 set not null, add primary key (clave_sha256);
