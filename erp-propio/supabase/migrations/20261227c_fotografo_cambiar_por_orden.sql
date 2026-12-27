-- El Fotógrafo cambia, por orden de una persona, la foto de un artículo que YA tiene foto (Rober, 27/12/2026:
-- «poder sustituir fotos de artículos a través de NEXA»). Órdenes nuevas de NEXA:
--   cambiar {"articulo": "12345", "como": "texto opcional"}  → busca otra de cero (la de ahora está mal: no se usa
--                                                              para buscar ni se vuelve a traer).
--   copiar  {"articulo": "64008", "desde": "64007"}          → le pone la foto que tiene otro artículo en la web.
-- En los dos casos la foto nueva NUNCA se aprueba sola: queda «para revisar» con «Ahora» y «Nueva», y la carpeta de
-- Imágenes no se toca hasta que una persona la acepta. La anterior se guarda como siempre al escribir.

alter table foto_articulo_nuevo add column if not exists por_orden boolean not null default false;
comment on column foto_articulo_nuevo.por_orden is
  'Cambio pedido por una persona (orden «cambiar» o «copiar»): el Fotógrafo lo busca aunque el artículo no esté en la web y nunca lo aprueba solo.';

-- La fila «sustituir» del artículo, creada o reabierta. p_buscar = false: no busca (la foto la trae «copiar»).
create or replace function public.fn_fotografo_cambiar(p_que text, p_como text default null, p_buscar boolean default true)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_que text := btrim(coalesce(p_que, '')); v_como text := nullif(left(btrim(coalesce(p_como, '')), 200), '');
        v_art text; v_id bigint; v_malas text[]; v_quien text := coalesce(fn_empleado_actual(), 'NEXA');
begin
  select codigo_interno into v_art from articulo where codigo_interno = v_que;
  if v_art is null then
    select f.articulo_codigo into v_art from foto_articulo_nuevo f
     where f.ref_normal = fn_ref_normal(v_que) and f.articulo_codigo is not null order by f.id desc limit 1;
  end if;
  if v_art is null then raise exception 'No encuentro el artículo «%». Dime su código de Ofipapel.', v_que; end if;
  if v_art !~ '^[A-Za-z0-9._-]+$' then raise exception 'El código «%» no vale como nombre de fichero de foto.', v_art; end if;
  if fn_fotografo_no_lleva_foto(v_art) then raise exception 'El artículo % es un código padre o de sobrepedido: no lleva foto.', v_art; end if;

  -- Las fotos que ya tuvo este artículo no se vuelven a traer.
  select coalesce(array_agg(distinct u), '{}') into v_malas from (
    select f.foto_origen_url u from foto_articulo_nuevo f where f.articulo_codigo = v_art and f.foto_origen_url is not null
    union select unnest(f.rechazadas) from foto_articulo_nuevo f where f.articulo_codigo = v_art) z where u is not null;

  select id into v_id from foto_articulo_nuevo where tipo = 'sustituir' and lower(fichero) = lower(v_art || '.jpg') for update;
  if v_id is null then
    insert into foto_articulo_nuevo (tipo, articulo_codigo, fichero, descripcion, marca, foto_actual_url, origen, creado_por,
                                     por_orden, buscar_como, rechazadas, icecat_buscado_en, google_buscado_en, aviso)
    select 'sustituir', a.codigo_interno, a.codigo_interno || '.jpg', a.descripcion, a.marca_codigo, a.imagen_url, 'manual', v_quien,
           true, v_como, v_malas, case when p_buscar then null else now() end, case when p_buscar then null else now() end,
           'Cambio de foto pedido por ' || v_quien || '.'
      from articulo a where a.codigo_interno = v_art
    returning id into v_id;
  else
    update foto_articulo_nuevo f set
      estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null, foto_ancho = null, foto_alto = null,
      revision = null, aprobada_por = null, aprobada_en = null, escrita_en = null,
      descripcion = a.descripcion, marca = a.marca_codigo, foto_actual_url = a.imagen_url,
      por_orden = true, buscar_como = v_como, rechazadas = v_malas, rechazos = 0, rechazo_anterior = null,
      google_fallos = 0, google_repaso = false, tomada_en = null,
      icecat_buscado_en = case when p_buscar then null else now() end, google_buscado_en = case when p_buscar then null else now() end,
      aviso = 'Cambio de foto pedido por ' || v_quien || '.', actualizado_en = now()
     from articulo a where f.id = v_id and a.codigo_interno = v_art;
  end if;
  if v_id is null then raise exception 'No he podido preparar el cambio de foto del artículo %.', v_art; end if;
  return v_id;
end $$;
revoke all on function public.fn_fotografo_cambiar(text, text, boolean) from public, anon, authenticated;

-- Lo pedido por una persona le toca siempre, esté o no el artículo en la web.
create or replace function public.fn_fotografo_le_toca(f foto_articulo_nuevo)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select f.por_orden
      or (f.tipo = 'nuevo' and f.origen = 'manual')
      or (nullif(f.articulo_codigo, '') is not null and exists (
            select 1 from articulo a
              left join web_articulo w on w.articulo_codigo = a.codigo_interno
             where a.codigo_interno = f.articulo_codigo and a.fecha_baja is null
               and (a.web_fecha_baja is null or a.web_fecha_baja > current_date)
               and (coalesce(a.web_publicado, false) or coalesce(w.publicar, false))))
      or (f.tipo = 'nuevo' and f.origen = 'compra' and nullif(f.articulo_codigo, '') is null and exists (
            select 1 from pedido_proveedor_linea_sin_alta s
              join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
             where p.proveedor_codigo = f.proveedor_codigo and fn_ref_normal(s.referencia) = f.ref_normal
               and s.subir_web and p.estado in ('confirmado', 'recepcionado', 'liquidado')))
$$;

-- Y va lo primero de la tanda.
create or replace function public.fn_fotografo_tomar(p_limite integer default 6, p_con_google boolean default true)
returns table(id bigint, tipo text, fase text, eans text[], marca text, descripcion text, referencia text, foto_actual_url text, articulo_codigo text, buscar_como text)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if auth.uid() is null and not exists (select 1 from agente a where a.codigo = 'fotografo' and a.activo) then return; end if;

  update foto_articulo_nuevo f set icecat_buscado_en = now(), google_buscado_en = now(),
         aviso = 'Foto de galería: buscarla a mano con los enlaces.', actualizado_en = now()
   where f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null and f.estado = 'sin_foto' and f.google_buscado_en is null;

  return query
  with t as (
    select f.id from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (p_con_google and f.google_buscado_en is null))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and fn_fotografo_le_toca(f)
     order by f.por_orden desc, (f.buscar_como is not null and f.google_buscado_en is null) desc, (f.tipo = 'nuevo') desc, f.id
     limit least(greatest(coalesce(p_limite, 6), 1), 25)
     for update skip locked),
  u as (update foto_articulo_nuevo f set tomada_en = now() from t where f.id = t.id returning f.*)
  select u.id, u.tipo, case when u.icecat_buscado_en is null then 'icecat' else 'google' end,
         case when u.tipo = 'nuevo' then array_remove(array[u.ean], null)
              else (select array_agg(distinct e) from (
                      select a.codigo_barras_principal e from articulo a where a.codigo_interno = u.articulo_codigo
                      union select b.codigo_barras from articulo_codigo_barras b where b.articulo_codigo = u.articulo_codigo) z
                    where e ~ '^\d{12,14}$' and e !~ '^84000') end,
         u.marca, u.descripcion, u.referencia, u.foto_actual_url, u.articulo_codigo, u.buscar_como
    from u order by u.id;
end $$;

-- La foto de un cambio pedido nunca se aprueba sola (ni la de la web ni con la IA conforme).
create or replace function public.fn_fotografo_foto(p_id bigint, p_ruta text, p_fuente text, p_origen_url text default null, p_ancho integer default null, p_alto integer default null, p_revision jsonb default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_auto boolean; v_tipo text; v_ok boolean; v_ia boolean; v_rech int; v_ruta text; v_orden boolean;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if p_ruta !~ ('^' || p_id || '/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$') then raise exception 'Ruta de foto no válida.'; end if;
  select tipo, rechazos, foto_ruta, por_orden into v_tipo, v_rech, v_ruta, v_orden from foto_articulo_nuevo where id = p_id;
  if auth.uid() is null and v_ruta is not null then return; end if;
  v_ok := coalesce((p_revision ->> 'ok')::boolean, false);
  v_ia := coalesce((p_revision ->> 'ia')::boolean, false);
  v_auto := auth.uid() is null and v_ok and not coalesce(v_orden, false) and (
              (v_tipo = 'sustituir' and p_fuente = 'web')
              or (coalesce(v_rech, 0) = 0
                  and ((v_tipo = 'nuevo' and (p_fuente in ('icecat', 'corenet') or v_ia)) or (v_tipo = 'sustituir' and v_ia))));
  update foto_articulo_nuevo set
    foto_ruta = p_ruta, foto_fuente = p_fuente, foto_origen_url = nullif(p_origen_url, ''), foto_ancho = p_ancho, foto_alto = p_alto,
    revision = p_revision,
    aviso = case when v_auto then null when coalesce((p_revision ->> 'ok')::boolean, true) then null else left(p_revision ->> 'motivo', 300) end,
    estado = case when v_auto then (case when articulo_codigo is null then 'aprobada' else 'emparejada' end) else 'revisar' end,
    aprobada_por = case when v_auto then 'Fotógrafo (' || p_fuente || (case when v_ia then ' + IA' else '' end) || ')' end,
    aprobada_en = case when v_auto then now() end,
    rechazo_anterior = null,
    tomada_en = null,
    actualizado_en = now()
  where id = p_id and estado in ('sin_foto', 'revisar', 'aprobada', 'emparejada', 'descartada');
  if not found then raise exception 'Esta foto ya no se puede cambiar (ya está en la carpeta o el artículo ya tenía foto).'; end if;
end $$;

-- Un cambio pedido no se cierra solo porque el artículo ya tenga foto.
create or replace function public.fn_fotografo_articulo_ya_con_foto()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if nullif(trim(new.imagen_url), '') is not null then
    update foto_articulo_nuevo f
       set estado = 'ya_tenia', aviso = 'El artículo ya tiene foto (puesta a mano en la carpeta de Imágenes).', actualizado_en = now()
     where f.articulo_codigo = new.codigo_interno and f.tipo = 'sustituir' and f.foto_actual_url is null and not f.por_orden
       and f.foto_ruta is null and f.estado in ('sin_foto', 'revisar');
  end if;
  return new;
end $$;

-- Las órdenes de NEXA.
create or replace function public.fn_fotografo_orden_preparar()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_que text := btrim(coalesce(new.parametros->>'articulo', new.parametros->>'referencia', ''));
        v_como text := btrim(coalesce(new.parametros->>'como', ''));
        v_desde text := btrim(coalesce(new.parametros->>'desde', ''));
        n int; v_id bigint;
begin
  if new.agente <> 'fotografo' or new.orden not in ('pasar_ahora', 'buscar', 'cambiar', 'copiar') then return new; end if;
  if not exists (select 1 from agente where codigo = 'fotografo' and activo) then
    raise exception 'El Fotógrafo está parado: dile primero «reanudar».';
  end if;
  if new.orden = 'pasar_ahora' then return new; end if;

  if new.orden = 'cambiar' then
    if v_que = '' then raise exception 'Para «cambiar» hace falta el artículo: {"articulo": "132755", "como": "texto para buscarla (opcional)"}.'; end if;
    if v_como <> '' and length(v_como) < 4 then raise exception 'El texto para buscar la foto es demasiado corto.'; end if;
    v_id := fn_fotografo_cambiar(v_que, v_como, true);
    new.parametros := new.parametros || jsonb_build_object('foto_id', v_id);
    return new;
  end if;

  if new.orden = 'copiar' then
    if v_que = '' or v_desde = '' then raise exception 'Para «copiar» hacen falta los dos artículos: {"articulo": "64008", "desde": "64007"}.'; end if;
    if not exists (select 1 from articulo where codigo_interno = v_desde and nullif(trim(imagen_url), '') is not null) then
      raise exception 'El artículo «%» no tiene foto que copiar.', v_desde;
    end if;
    v_id := fn_fotografo_cambiar(v_que, null, false);
    new.parametros := new.parametros || jsonb_build_object('foto_id', v_id);
    return new;
  end if;

  if v_que = '' or length(v_como) < 4 then
    raise exception 'Para «buscar» hace falta el artículo (o la referencia del proveedor) y cómo buscarlo: {"articulo": "132755", "como": "Kingston pendrive 512GB"}.';
  end if;
  update foto_articulo_nuevo f set
         estado = 'sin_foto', foto_ruta = null, foto_fuente = null, foto_origen_url = null, foto_ancho = null, foto_alto = null,
         revision = null, aprobada_por = null, aprobada_en = null,
         buscar_como = left(v_como, 200), icecat_buscado_en = null, google_buscado_en = null, tomada_en = null,
         aviso = null, actualizado_en = now()
   where (f.articulo_codigo = v_que or f.ref_normal = fn_ref_normal(v_que))
     and f.estado in ('sin_foto', 'revisar', 'descartada', 'aprobada', 'emparejada');
  get diagnostics n = row_count;
  if n = 0 then
    if exists (select 1 from foto_articulo_nuevo f where (f.articulo_codigo = v_que or f.ref_normal = fn_ref_normal(v_que)))
       or exists (select 1 from articulo where codigo_interno = v_que) then
      raise exception 'La foto de «%» ya está en la carpeta. Si está mal, pídeme «cambiar» y busco otra.', v_que;
    end if;
    raise exception 'No tengo «%» en mi lista de fotos (Gestor de Pedidos 2.0 → Fotos).', v_que;
  end if;
  new.parametros := new.parametros || jsonb_build_object('fotos', n);
  return new;
end $$;

update agente set
  ordenes = array['pasar_ahora', 'buscar', 'cambiar', 'copiar', 'pausar', 'reanudar'],
  que_hace = 'El Fotógrafo busca la foto de los artículos nuevos de las compras, la revisa y, cuando GeminisWin da el código del artículo, la deja en la carpeta de imágenes del servidor como <código>.jpg. Una foto que ya existe solo la cambia si se lo pide una persona, y entonces nunca la pone él solo: la enseña junto a la de ahora para que la acepten. No escribe en GeminisWin.',
  actualizado_en = now()
 where codigo = 'fotografo';

update agente_funcion set
  texto = 'Lo dejo todo en el Gestor de Pedidos 2.0 → «Fotos», y las que dudo también en el móvil («Aprobar fotos»: aceptar, rechazar o saltar con el dedo). Guardo de dónde salió cada foto y quién la aprobó. Me manda NEXA: le podéis pedir «pasa ahora», «busca otra vez la foto de tal artículo como…», «cambia la foto del 12345, está mal» (busco otra y os enseño «Ahora» y «Nueva»; no toco la carpeta hasta que la aceptéis), «ponle al 64008 la foto del 64007», «para» o «sigue».',
  actualizado_en = now()
 where agente = 'fotografo' and orden = 7 and activa;

-- usuario_id no puede ir vacío y en una migración no hay sesión: el mismo dueño que las demás notas globales.
insert into nexa_memoria (usuario_id, ambito, texto)
select (select usuario_id from nexa_memoria where ambito = 'global' order by id limit 1), 'global', 'FOTÓGRAFO, órdenes (proponer_cambio con fn_agente_ordenar(''fotografo'', orden, parámetros)): «cambiar» {"articulo":"12345","como":"texto opcional para buscarla"} = cambiar la foto de un artículo que YA tiene foto porque está mal; «copiar» {"articulo":"64008","desde":"64007"} = ponerle la foto de otro artículo; «buscar» {"articulo":"…","como":"…"} = volver a buscar una que todavía NO está en la carpeta; «pasar_ahora», «pausar», «reanudar». Con «cambiar» y «copiar» el Fotógrafo NUNCA pone la foto solo: la deja en Gestor de Pedidos 2.0 → Fotos (y en «Aprobar fotos» del móvil) con «Ahora» y «Nueva» para que una persona la acepte; hasta entonces la carpeta no se toca. Dilo así al proponerlo. Para saber cómo va una foto, consulta foto_articulo_nuevo (articulo_codigo, tipo, estado, aviso, por_orden). La búsqueda en Google tiene cupo mensual: si no queda, espera a que se renueve. Subir una foto desde el ordenador o rechazar una se hace en la pantalla Fotos: ofrece abrirla.'
 where not exists (select 1 from nexa_memoria where texto like 'FOTÓGRAFO, órdenes%');
