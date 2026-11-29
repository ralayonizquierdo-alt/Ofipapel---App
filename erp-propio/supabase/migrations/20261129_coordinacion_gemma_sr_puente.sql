-- Coordinación: los dos Cowork tienen nombre propio (Rober, 29/11/2026).
-- Gemma = Cowork del PC de Rober · Sr. Puente = Cowork del PC de Mónica.
-- Se amplían los check de de/para; 'cowork' sigue valiendo (notas antiguas y «para los dos»).
alter table public.coordinacion_notas drop constraint if exists coordinacion_notas_de_check;
alter table public.coordinacion_notas drop constraint if exists coordinacion_notas_para_check;
alter table public.coordinacion_notas add constraint coordinacion_notas_de_check
  check (de = any (array['claude-code','cowork','gemma','sr-puente','rober','luis']));
alter table public.coordinacion_notas add constraint coordinacion_notas_para_check
  check (para = any (array['claude-code','cowork','gemma','sr-puente','rober','luis','todos']));
