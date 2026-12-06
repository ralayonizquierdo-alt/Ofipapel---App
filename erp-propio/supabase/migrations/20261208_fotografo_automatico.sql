-- El FOTÓGRAFO trabaja SOLO (Rober, 6/12/2026): «todo el proceso debe ser automático. Yo no tengo que darle al botón
-- de buscar en Icecat ni buscar en el otro lado. Él tiene que, como agente, cumplir sus funciones y seguir todos los
-- procesos hasta completar todas las fotos que pueda. Si al final le faltan 4 o 5 fotos, que ponga el enlace».
--
-- · Cada 10 minutos pg_cron llama a la Edge Function «fotografo» (accion «auto»), que por cada fila sin foto:
--     1) Icecat por EAN de fabricante;  2) si no, Google por SerpApi (Lens con la foto de ahora en las sustituciones;
--     Google Imágenes por marca + referencia + EAN en los artículos nuevos);  3) si tampoco, deja el aviso y los
--     enlaces para buscarla a mano (los enlaces ya salen siempre en la pantalla).
-- · La IA mira cada foto encontrada: que sea el mismo producto (en las sustituciones, comparándola con la de ahora) y
--   que sea una foto limpia de producto. Si la IA lo confirma y mide ≥ 600 px, queda aprobada sola; si duda, «para
--   revisar». Las sustituciones aprobadas solas no pierden nada: la «mano» guardará la vieja como .anterior.
-- · SerpApi, plan gratuito (250 búsquedas al mes): tope de 200 al mes contado aquí (fn_fotografo_google_mes).
-- · Seguridad: la llamada del cron no lleva sesión. La función trabaja con la clave de servicio, pero solo sobre filas
--   pendientes, cada una se busca una vez (fn_fotografo_tomar reserva con skip locked), y el gasto de SerpApi tiene
--   tope: llamarla de más no hace daño (mismo criterio que correo-proveedores).

alter table public.foto_articulo_nuevo
  add column if not exists google_buscado_en timestamptz,
  add column if not exists tomada_en timestamptz;

-- Reserva las siguientes filas que buscar y dice en qué paso va cada una. Solo el cron (sin sesión) o quien tenga
-- permiso. Las fotos de galería (fichero con subcarpeta) no se buscan solas: se quedan con aviso y enlaces.
create or replace function public.fn_fotografo_tomar(p_limite int default 6, p_con_google boolean default true)
returns table (id bigint, tipo text, fase text, eans text[], marca text, descripcion text, referencia text, foto_actual_url text)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;

  update foto_articulo_nuevo f set icecat_buscado_en = now(), google_buscado_en = now(),
         aviso = 'Foto de galería: buscarla a mano con los enlaces.', actualizado_en = now()
   where f.tipo = 'sustituir' and f.fichero ~ '/' and f.estado = 'sin_foto' and f.google_buscado_en is null;

  return query
  with t as (
    select f.id from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (p_con_google and f.google_buscado_en is null))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
     order by (f.tipo = 'nuevo') desc, f.id
     limit least(greatest(coalesce(p_limite, 6), 1), 25)
     for update skip locked),
  u as (update foto_articulo_nuevo f set tomada_en = now() from t where f.id = t.id returning f.*)
  select u.id, u.tipo, case when u.icecat_buscado_en is null then 'icecat' else 'google' end,
         case when u.tipo = 'nuevo' then array_remove(array[u.ean], null)
              else (select array_agg(distinct e) from (
                      select a.codigo_barras_principal e from articulo a where a.codigo_interno = u.articulo_codigo
                      union select b.codigo_barras from articulo_codigo_barras b where b.articulo_codigo = u.articulo_codigo) z
                    where e ~ '^\d{12,14}$' and e !~ '^84000') end,
         u.marca, u.descripcion, u.referencia, u.foto_actual_url
    from u order by u.id;
end $$;

-- Apunta que se terminó un paso (icecat | google) de una fila, con el aviso si no hubo foto, y la suelta.
drop function if exists public.fn_fotografo_buscado(bigint, text);
create or replace function public.fn_fotografo_buscado(p_id bigint, p_aviso text default null, p_fase text default 'icecat')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_fase not in ('icecat', 'google') then raise exception 'Paso no válido.'; end if;
  update foto_articulo_nuevo set
    icecat_buscado_en = coalesce(icecat_buscado_en, now()),
    google_buscado_en = case when p_fase = 'google' then now() else google_buscado_en end,
    aviso = coalesce(left(p_aviso, 300), aviso), tomada_en = null, actualizado_en = now()
   where id = p_id;
end $$;

-- Búsquedas de SerpApi gastadas este mes (tope 200 en la Edge Function).
create or replace function public.fn_fotografo_google_mes()
returns int language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select count(*)::int from foto_articulo_nuevo
   where (auth.uid() is null or fn_puede('/gestor-pedidos-proveedor'))
     and google_buscado_en >= date_trunc('month', now()) and coalesce(aviso, '') not like 'Foto de galería%'
$$;

-- fn_fotografo_foto: aprobada sola si la pone el agente (sin sesión) y la revisión es buena. Artículo nuevo: Icecat o
-- Corenet con marca y tamaño bien, o cualquier fuente con la IA conforme. Sustitución: solo con la IA conforme.
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null,
  p_ancho int default null, p_alto int default null, p_revision jsonb default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_auto boolean; v_tipo text; v_ok boolean; v_ia boolean;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  select tipo into v_tipo from foto_articulo_nuevo where id = p_id;
  v_ok := coalesce((p_revision ->> 'ok')::boolean, false);
  v_ia := coalesce((p_revision ->> 'ia')::boolean, false);
  v_auto := auth.uid() is null and v_ok
            and ((v_tipo = 'nuevo' and (p_fuente in ('icecat', 'corenet') or v_ia)) or (v_tipo = 'sustituir' and v_ia));
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    aviso = case when coalesce((p_revision ->> 'ok')::boolean, true) then null else left(p_revision ->> 'motivo', 300) end,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || (case when v_ia then ' + IA' else '' end) || ')' end,
    aprobada_en = case when v_auto then now() end,
    tomada_en = null,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $$;

-- Ya no hace falta: la sustituye fn_fotografo_tomar.
drop function if exists public.fn_fotografo_para_icecat(int);

revoke all on function public.fn_fotografo_tomar(int, boolean) from public, anon;
revoke all on function public.fn_fotografo_buscado(bigint, text, text) from public, anon;
revoke all on function public.fn_fotografo_google_mes() from public, anon;
grant execute on function public.fn_fotografo_tomar(int, boolean) to authenticated, service_role;
grant execute on function public.fn_fotografo_buscado(bigint, text, text) to authenticated, service_role;
grant execute on function public.fn_fotografo_google_mes() to authenticated, service_role;

-- El reloj: cada 10 minutos, solo si hay algo pendiente.
select cron.unschedule('erp_fotografo_buscar') where exists (select 1 from cron.job where jobname = 'erp_fotografo_buscar');
select cron.schedule('erp_fotografo_buscar', '5-59/10 * * * *', $c$
  select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/fotografo',
         body := '{"accion":"auto"}'::jsonb, timeout_milliseconds := 180000,
         headers := '{"Content-Type": "application/json"}'::jsonb)
  where exists (select 1 from public.foto_articulo_nuevo
                 where estado = 'sin_foto' and foto_ruta is null and (icecat_buscado_en is null or google_buscado_en is null))
$c$);

-- Ficha del hub: su trabajo de verdad son los artículos nuevos, y lo hace solo. Las 232 de la web, un encargo puntual.
update public.agente_funcion set texto = 'Cada 10 minutos busco yo solo la foto de cada artículo nuevo, en tres pasos: 1) Icecat, por el código de barras del fabricante; 2) si no está, Google (Lens o Imágenes) a través de SerpApi, y descargo la mejor; 3) si tampoco sale, os dejo los enlaces para buscarla a mano.'
 where agente = 'fotografo' and clave = 'buscar';
update public.agente_funcion set texto = 'Reviso cada foto con IA: que sea el mismo artículo (marca, modelo) y una foto limpia de producto de al menos 600 px. Si está bien, la apruebo yo; si dudo, os la dejo para revisar.'
 where agente = 'fotografo' and clave = 'revisar';
update public.agente_funcion set texto = 'Dejo la foto en la carpeta de imágenes del servidor como <código>.jpg, ya encuadrada, para que la vean GeminisWin, la web actual y la web nueva. Además hago una copia en formato WebP en otra carpeta, más ligera, para la web nueva y por si hace falta más adelante.'
 where agente = 'fotografo' and clave = 'escribir';
update public.agente_funcion set texto = 'Lo dejo todo en el Gestor de Pedidos 2.0 → «Fotos». Guardo de dónde salió cada foto y quién la aprobó. Encargo puntual: cambiar las 232 fotos malas de la web; la vieja nunca se borra, se guarda como .anterior.'
 where agente = 'fotografo' and clave is null;
