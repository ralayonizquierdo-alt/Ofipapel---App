-- Fotos rechazadas ANTES de que existiera «al rechazar, busca otra» (Rober, 6/12/2026: «si yo las descarto, tiene que
-- volver a buscar otras… era lo que habíamos dicho»). Rober descartó 12 entre las 16:04 y las 16:06 UTC; la regla
-- (20261217_fotografo_segunda_busqueda) entró a las 16:19, así que se quedaron en «descartada» para siempre.
-- Se les aplica ahora el 1.er rechazo tal cual lo haría fn_fotografo_decidir: vuelven a «sin_foto», la foto rechazada
-- se apunta en «rechazadas» (no la vuelve a traer) y en «rechazo_anterior» (se puede deshacer), y el Fotógrafo busca
-- otra. Lo que traiga nunca se aprueba sola (rechazos = 1). Solo filas descartadas sin ningún rechazo apuntado y con
-- foto, del 6/12 antes de las 16:19 UTC: las que se descarten desde ahora ya van por la regla nueva.
update public.foto_articulo_nuevo set
  rechazo_anterior = jsonb_build_object('foto_ruta', foto_ruta, 'foto_fuente', foto_fuente, 'foto_origen_url', foto_origen_url,
    'foto_ancho', foto_ancho, 'foto_alto', foto_alto, 'revision', revision,
    'icecat_buscado_en', icecat_buscado_en, 'google_buscado_en', google_buscado_en),
  rechazadas = case when foto_origen_url is null or foto_origen_url = any(rechazadas) then rechazadas else rechazadas || foto_origen_url end,
  rechazos = 1, estado = 'sin_foto',
  foto_ruta = null, foto_fuente = null, foto_origen_url = null, foto_ancho = null, foto_alto = null, revision = null,
  aprobada_por = null, aprobada_en = null,
  icecat_buscado_en = null, google_buscado_en = null, tomada_en = null,
  aviso = 'Rechazada: el Fotógrafo está buscando otra.', actualizado_en = now()
where estado = 'descartada' and rechazos = 0 and foto_ruta is not null
  and not (tipo = 'sustituir' and fichero ~ '/' and buscar_como is null)
  and actualizado_en < '2026-12-06 16:19:59+00';

select public.fn_fotografo_lanzar();
