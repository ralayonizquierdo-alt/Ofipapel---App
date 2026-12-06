-- FOTÓGRAFO (Rober, 6/12/2026):
-- 1) Los artículos nuevos le llegan SOLOS de los pedidos a proveedor: cada línea «sin alta»
--    (pedido_proveedor_linea_sin_alta) entra en su lista (origen «compra»). Ya no hay que añadirlos a mano.
-- 2) El Excel para GeminisWin avisa, en letra pequeña, de si las fotos de los artículos nuevos del pedido están listas
--    o cuáles faltan (fn_fotografo_estado_fotos).
-- 3) «Buscar como»: un texto que manda sobre la búsqueda (sin Icecat, Google Imágenes con ese texto). Primer uso: los
--    pendrives llevan foto de Kensington, que es la marca con la que se trabaja (los EAN de GeminisWin son de Kingston).

alter table public.foto_articulo_nuevo add column if not exists buscar_como text;

-- Recoge los artículos sin alta de los pedidos a proveedor de los últimos 60 días. No pisa los que ya están.
create or replace function public.fn_fotografo_recoger()
returns int language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  insert into foto_articulo_nuevo (tipo, proveedor_codigo, referencia, ean, descripcion, marca, origen, creado_por)
  select distinct on (p.proveedor_codigo, fn_ref_normal(s.referencia))
         'nuevo', p.proveedor_codigo, s.referencia,
         case when s.ean ~ '^\d{12,14}$' and s.ean !~ '^84000' then s.ean end,
         nullif(coalesce(s.descripcion, s.descripcion_proveedor), ''), nullif(s.marca_codigo, ''), 'compra', 'Fotógrafo (pedido ' || s.numero || ')'
    from pedido_proveedor_linea_sin_alta s
    join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
   where fn_ref_normal(s.referencia) is not null and p.proveedor_codigo is not null
     and p.fecha_hora > now() - interval '60 days'
   order by p.proveedor_codigo, fn_ref_normal(s.referencia), s.numero desc
  on conflict (proveedor_codigo, ref_normal) where tipo = 'nuevo' do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Cómo van las fotos de unas referencias de un proveedor (para el aviso del Excel). Recoge antes lo que falte.
create or replace function public.fn_fotografo_estado_fotos(p_proveedor text, p_refs text[])
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare r jsonb;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  perform fn_fotografo_recoger();
  select coalesce(jsonb_agg(jsonb_build_object('ref', x.ref, 'estado', x.estado) order by x.ref), '[]'::jsonb) into r
    from (
      select distinct on (fn_ref_normal(q.ref)) q.ref,
             case
               when f.id is null then 'buscando'
               when f.estado in ('aprobada', 'emparejada', 'escrita', 'ya_tenia') then 'lista'
               when f.estado = 'descartada' then 'sin_foto'
               when f.estado = 'revisar' then 'revisar'
               when f.google_buscado_en is not null then 'falta'
               else 'buscando'
             end estado
        from unnest(p_refs) q(ref)
        left join foto_articulo_nuevo f on f.tipo = 'nuevo' and f.ref_normal = fn_ref_normal(q.ref)
             and f.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
       where fn_ref_normal(q.ref) is not null
       order by fn_ref_normal(q.ref), f.id) x;
  return r;
end $$;

-- fn_fotografo_tomar devuelve también el código del artículo y el «buscar como»; las de galería se buscan solas si
-- llevan «buscar como».
drop function if exists public.fn_fotografo_tomar(int, boolean);
create or replace function public.fn_fotografo_tomar(p_limite int default 6, p_con_google boolean default true)
returns table (id bigint, tipo text, fase text, eans text[], marca text, descripcion text, referencia text,
               foto_actual_url text, articulo_codigo text, buscar_como text)
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;

  update foto_articulo_nuevo f set icecat_buscado_en = now(), google_buscado_en = now(),
         aviso = 'Foto de galería: buscarla a mano con los enlaces.', actualizado_en = now()
   where f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null and f.estado = 'sin_foto' and f.google_buscado_en is null;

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
         u.marca, u.descripcion, u.referencia, u.foto_actual_url, u.articulo_codigo, u.buscar_como
    from u order by u.id;
end $$;

revoke all on function public.fn_fotografo_recoger() from public, anon;
revoke all on function public.fn_fotografo_estado_fotos(text, text[]) from public, anon;
revoke all on function public.fn_fotografo_tomar(int, boolean) from public, anon;
grant execute on function public.fn_fotografo_recoger() to authenticated, service_role;
grant execute on function public.fn_fotografo_estado_fotos(text, text[]) to authenticated, service_role;
grant execute on function public.fn_fotografo_tomar(int, boolean) to authenticated, service_role;

-- El reloj recoge primero los artículos nuevos de los pedidos y luego llama al Fotógrafo si hay algo pendiente.
select cron.unschedule('erp_fotografo_buscar') where exists (select 1 from cron.job where jobname = 'erp_fotografo_buscar');
select cron.schedule('erp_fotografo_buscar', '5-59/10 * * * *', $c$
  select public.fn_fotografo_recoger();
  select net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/fotografo',
         body := '{"accion":"auto"}'::jsonb, timeout_milliseconds := 180000,
         headers := '{"Content-Type": "application/json"}'::jsonb)
  where exists (select 1 from public.foto_articulo_nuevo
                 where estado = 'sin_foto' and foto_ruta is null and (icecat_buscado_en is null or google_buscado_en is null));
$c$);

-- Pendrive Kensington 512 GB (132755): sus dos fotos de galería, con foto de Kensington.
update public.foto_articulo_nuevo set buscar_como = 'Kensington pendrive 512GB USB 3.2', icecat_buscado_en = null,
       google_buscado_en = null, aviso = null, actualizado_en = now()
 where tipo = 'sustituir' and articulo_codigo = '132755' and estado = 'sin_foto';

update public.agente_funcion set texto = 'Los artículos nuevos me llegan solos de los pedidos a proveedor. Cada 10 minutos busco su foto en tres pasos: 1) Icecat, por el código de barras del fabricante; 2) si no está, Google (Lens o Imágenes) a través de SerpApi, y descargo la mejor; 3) si tampoco sale, os dejo los enlaces para buscarla a mano. El Excel para GeminisWin dice qué fotos faltan.'
 where agente = 'fotografo' and clave = 'buscar';
