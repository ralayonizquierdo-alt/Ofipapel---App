-- Un agente puede tener más de una clave a la vez (cambio de PC de Gemma, 30/12/2026): mientras se monta el equipo nuevo,
-- la clave del viejo tiene que seguir valiendo. Las comprobaciones ya miran agente + huella, así que no cambia nada más.
-- Las huellas se dan de alta a mano en la base de datos, nunca en el repositorio.
alter table public.agente_clave drop constraint agente_clave_pkey;
alter table public.agente_clave add primary key (agente, huella);
