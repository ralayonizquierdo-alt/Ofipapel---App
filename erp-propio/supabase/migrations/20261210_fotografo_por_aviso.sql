-- FOTÓGRAFO: trabaja cuando hay trabajo, no cada 10 minutos (Rober, 6/12/2026: «no debe activarse cada 10 minutos
-- sino cuando detecte que se genera un pedido nuevo en el ERP»).
--
-- · Pedido nuevo con artículos sin alta → trigger en pedido_proveedor_linea_sin_alta → los recoge en su lista.
-- · Fila nueva en su lista (de un pedido, añadida a mano o del encargo de las 232) → trigger → lo despierta al momento.
-- · Si al acabar una tanda (6 fotos) queda trabajo, la Edge Function vuelve a llamar a fn_fotografo_lanzar y sigue sola
--   hasta terminar. Solo encadena si la tanda avanzó algo, así que no puede quedarse dando vueltas.
-- · Red de seguridad: una pasada cada noche (03:17 UTC: 03:17 en invierno y 04:17 en verano en Canarias) por si alguna tanda se cortó. Si no hay nada, no hace nada.
-- · Los triggers nunca estorban al pedido: cualquier fallo del Fotógrafo se traga y se apunta como aviso del agente.
-- · Emparejar con el código de GeminisWin sigue mirando cada 10 minutos (depende del espejo, que trae los artículos
--   nuevos cada 10 minutos), pero solo si hay fotos aprobadas esperando código.

-- ¿Hay algo que el Fotógrafo pueda hacer ahora? (mismo criterio que fn_fotografo_tomar)
create or replace function public.fn_fotografo_hay_trabajo()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (
    select 1 from foto_articulo_nuevo f
     where f.estado = 'sin_foto' and f.foto_ruta is null
       and (f.icecat_buscado_en is null or (f.google_buscado_en is null and fn_fotografo_google_mes() < 200))
       and (f.tomada_en is null or f.tomada_en < now() - interval '15 minutes')
       and not (f.tipo = 'sustituir' and f.fichero ~ '/' and f.buscar_como is null))
$$;

-- Despierta al Fotógrafo si hay trabajo (llamada asíncrona: vuelve al momento).
create or replace function public.fn_fotografo_lanzar()
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  if not fn_fotografo_hay_trabajo() then return false; end if;
  perform net.http_post(url := 'https://sufxvpiwcncnyltrvoun.supabase.co/functions/v1/fotografo',
          body := '{"accion":"auto"}'::jsonb, timeout_milliseconds := 180000,
          headers := '{"Content-Type": "application/json"}'::jsonb);
  return true;
end $$;

-- Triggers (por sentencia, no por fila: un pedido de 40 líneas lo despierta una vez).
create or replace function public.fn_fotografo_trg_pedido()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  begin
    perform fn_fotografo_recoger();
  exception when others then
    update agente set ultimo_error = left('No pude recoger los artículos nuevos de un pedido: ' || sqlerrm, 300), actualizado_en = now()
     where codigo = 'fotografo';
  end;
  return null;
end $$;

create or replace function public.fn_fotografo_trg_lista()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  begin
    perform fn_fotografo_lanzar();
  exception when others then
    update agente set ultimo_error = left('No me pude poner en marcha: ' || sqlerrm, 300), actualizado_en = now()
     where codigo = 'fotografo';
  end;
  return null;
end $$;

drop trigger if exists trg_fotografo_pedido on public.pedido_proveedor_linea_sin_alta;
create trigger trg_fotografo_pedido after insert or update on public.pedido_proveedor_linea_sin_alta
  for each statement execute function public.fn_fotografo_trg_pedido();

drop trigger if exists trg_fotografo_lista on public.foto_articulo_nuevo;
create trigger trg_fotografo_lista after insert on public.foto_articulo_nuevo
  for each statement execute function public.fn_fotografo_trg_lista();

revoke all on function public.fn_fotografo_hay_trabajo() from public, anon;
revoke all on function public.fn_fotografo_lanzar() from public, anon;
revoke all on function public.fn_fotografo_trg_pedido() from public, anon, authenticated;
revoke all on function public.fn_fotografo_trg_lista() from public, anon, authenticated;
grant execute on function public.fn_fotografo_hay_trabajo() to authenticated, service_role;
grant execute on function public.fn_fotografo_lanzar() to authenticated, service_role;

-- Fuera el reloj de cada 10 minutos; queda la pasada de la noche como red de seguridad.
select cron.unschedule('erp_fotografo_buscar') where exists (select 1 from cron.job where jobname = 'erp_fotografo_buscar');
select cron.unschedule('erp_fotografo_noche') where exists (select 1 from cron.job where jobname = 'erp_fotografo_noche');
select cron.schedule('erp_fotografo_noche', '17 3 * * *',
  $c$ select public.fn_fotografo_recoger(); select public.fn_fotografo_lanzar(); $c$);

-- Emparejar: solo si hay fotos aprobadas esperando su código.
select cron.unschedule('erp_fotografo_emparejar') where exists (select 1 from cron.job where jobname = 'erp_fotografo_emparejar');
select cron.schedule('erp_fotografo_emparejar', '7-59/10 * * * *', $c$
  select public.fn_fotografo_emparejar() where exists (select 1 from public.foto_articulo_nuevo where estado = 'aprobada')
$c$);

update public.agente_funcion set texto = 'Me pongo a trabajar en cuanto entra un pedido a proveedor con artículos nuevos (o cuando me añadís uno a mano), y sigo hasta acabar. Busco su foto en tres pasos: 1) Icecat, por el código de barras del fabricante; 2) si no está, Google (Lens o Imágenes) a través de SerpApi, y descargo la mejor; 3) si tampoco sale, os dejo los enlaces para buscarla a mano. El Excel para GeminisWin dice qué fotos faltan.'
 where agente = 'fotografo' and clave = 'buscar';
