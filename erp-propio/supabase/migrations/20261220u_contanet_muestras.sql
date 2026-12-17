-- Espejo de ContaNet, paso 1: muestras para sacar el formato de los ficheros (notas 614, 623 y 628, 17/12/2026).
-- La contabilidad de ContaNet no está en SQL Server: está en ficheros propios (pares .NSd/.NSC, registros de
-- longitud fija, importes en double). Para mapear los campos hace falta ver bytes reales junto a los CSV que se
-- exportaron de ContaNet en noviembre. El repositorio es público, así que las muestras vienen aquí:
--  · cn_muestra: un trozo de cada fichero, en base64 (el nombre *_base64 hace que la auditoría guarde solo
--    su longitud, no el contenido).
--  · Solo escribe la función «espejo-cn-ingesta» (clave del puente, como el espejo de GeminisWin).
--  · Solo la lee un administrador. Se vacía cuando el mapa de campos esté hecho.

create table if not exists public.cn_muestra (
  fichero text not null,
  parte integer not null,
  total_partes integer not null,
  desde bigint not null default 0,
  tamano_fichero bigint,
  modificado text,
  datos_base64 text not null,
  equipo text,
  subido_en timestamptz not null default now(),
  primary key (fichero, parte)
);
alter table public.cn_muestra enable row level security;
drop policy if exists cn_muestra_lee on public.cn_muestra;
create policy cn_muestra_lee on public.cn_muestra for select to authenticated using ((select public.fn_es_administrador()));
revoke all on public.cn_muestra from public, anon, authenticated;
grant select on public.cn_muestra to authenticated;
drop trigger if exists trg_auditoria_cn_muestra on public.cn_muestra;
create trigger trg_auditoria_cn_muestra after insert or update or delete on public.cn_muestra
  for each row execute function public.fn_auditoria_trigger();
