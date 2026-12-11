-- Fotógrafo: marcas de agua (Rober, 6/12/2026: «no se pueden descargar imágenes con marca de agua… habría que revisar
-- las que se autoaceptaron»).
--
-- La Edge Function «fotografo» (v9) pregunta ahora a la IA por la marca de agua APARTE y la foto con marca se tira sin
-- guardarla. Con la acción 'marcas_agua' repasa una vez cada foto ya elegida (para revisar, aprobada, emparejada o ya
-- escrita en la carpeta) y apunta aquí el resultado:
--   - revision.marca_agua_revision = { hay, detalle, en }  → no se vuelve a mirar.
--   - Con marca: aviso «Posible marca de agua: …». Si todavía no está en la carpeta, vuelve a «Para revisar» (y pierde la
--     aprobación) para que no se escriba. Si ya está escrita, solo el aviso: cambiarla se decide aparte.
-- Solo la llama el Fotógrafo (clave de servicio).

create or replace function public.fn_fotografo_marca_agua(p_id bigint, p_hay boolean, p_detalle text default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  update foto_articulo_nuevo set
    revision = coalesce(revision, '{}'::jsonb) || jsonb_build_object('marca_agua_revision',
      jsonb_build_object('hay', p_hay, 'detalle', left(coalesce(p_detalle, ''), 300), 'en', now())),
    aviso = case when p_hay then left('Posible marca de agua: ' || coalesce(nullif(p_detalle, ''), 'mírala'), 300) else aviso end,
    estado = case when p_hay and estado in ('aprobada', 'emparejada') then 'revisar' else estado end,
    aprobada_por = case when p_hay and estado in ('aprobada', 'emparejada') then null else aprobada_por end,
    aprobada_en = case when p_hay and estado in ('aprobada', 'emparejada') then null else aprobada_en end,
    actualizado_en = now()
  where id = p_id;
end $function$;

revoke all on function public.fn_fotografo_marca_agua(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.fn_fotografo_marca_agua(bigint, boolean, text) to service_role;
