-- «Actualizar desde GeminisWin» en Imprimir Facturas y Albaranes (Rober, 20/12/2026: «si yo modifico una factura ahora y
-- necesito enviarla por mail, no quiero esperar 10 minutos»).
--
-- El ERP no puede leer GeminisWin: solo el espejo del PC de la oficina. El botón deja aquí una petición; el espejo, en
-- modo «--peticiones» (tarea del Programador cada minuto, mirando cada pocos segundos), vuelve a leer SOLO ese
-- documento (factura → sus albaranes → sus líneas; albarán → sus líneas), lo manda por la vía de siempre
-- (espejo-gw-ingesta) y la da por hecha. La pantalla espera mirando el estado.
--
-- El PC entra por PostgREST con la clave del puente (la misma del espejo; en la base solo está su huella,
-- fn_reparto_gw_clave_ok): las dos funciones del PC son para anon pero no hacen nada sin esa clave.
create table if not exists public.gw_actualizar_peticion (
  id bigserial primary key,
  tipo text not null check (tipo in ('factura', 'albaran')),
  oficina text,                       -- null si se pide solo por número (aún no está en la copia)
  id_doc bigint,                      -- IDFACTURA o IDVENTA; null si se pide por número
  numero bigint,                      -- N_FACTURA (facturas) o IDVENTA (albaranes)
  estado text not null default 'pendiente' check (estado in ('pendiente', 'leyendo', 'hecho', 'error')),
  detalle text,
  pedido_por text default public.fn_empleado_actual(),
  creado_en timestamptz not null default now(),
  empezado_en timestamptz,
  hecho_en timestamptz,
  equipo text
);
create index if not exists gw_actualizar_peticion_pend_idx on public.gw_actualizar_peticion (creado_en) where estado in ('pendiente', 'leyendo');
alter table public.gw_actualizar_peticion enable row level security;
revoke all on public.gw_actualizar_peticion from anon;
revoke insert, update, delete on public.gw_actualizar_peticion from authenticated;
grant select on public.gw_actualizar_peticion to authenticated;
do $$ begin
  if not exists (select 1 from pg_policy where polname = 'gw_actualizar_peticion_lee') then
    create policy gw_actualizar_peticion_lee on public.gw_actualizar_peticion for select to authenticated
      using (fn_puede('/facturacion') or fn_es_administrador());
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_gw_actualizar_peticion') then
    create trigger trg_auditoria_gw_actualizar_peticion after insert or update or delete on public.gw_actualizar_peticion
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- Pedir (pantalla). Si ya hay una en marcha para el mismo documento, devuelve esa.
create or replace function public.fn_gw_actualizar_pedir(p_tipo text, p_oficina text, p_id bigint, p_numero bigint default null)
returns bigint language plpgsql security definer set search_path = public, pg_temp as $$
declare v bigint;
begin
  if not (fn_puede('/facturacion') or fn_es_administrador()) then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  if p_tipo not in ('factura', 'albaran') then raise exception 'Tipo de documento desconocido.' using errcode = '22023'; end if;
  if p_id is null and p_numero is null then raise exception 'Falta el documento.' using errcode = '22023'; end if;
  select id into v from gw_actualizar_peticion
   where tipo = p_tipo and estado in ('pendiente', 'leyendo') and creado_en > now() - interval '5 minutes'
     and oficina is not distinct from nullif(p_oficina, '') and id_doc is not distinct from p_id
     and (p_id is not null or numero = p_numero)
   order by id desc limit 1;
  if v is not null then return v; end if;
  insert into gw_actualizar_peticion (tipo, oficina, id_doc, numero) values (p_tipo, nullif(p_oficina, ''), p_id, p_numero)
  returning id into v;
  return v;
end $$;
revoke all on function public.fn_gw_actualizar_pedir(text, text, bigint, bigint) from public, anon;
grant execute on function public.fn_gw_actualizar_pedir(text, text, bigint, bigint) to authenticated;

-- PC: las pendientes, ya marcadas como «leyendo», con lo que el ERP sabe de cada documento (fechas para no leer los
-- ficheros enteros y las líneas que tiene, para quitar las que se hayan borrado en GeminisWin).
create or replace function public.fn_gw_actualizar_pendientes(p_clave text, p_equipo text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not coalesce(fn_reparto_gw_clave_ok(p_clave), false) then raise exception 'Clave del puente incorrecta.' using errcode = '42501'; end if;
  -- Las que se quedaron a medias (el PC se apagó leyendo) o nadie atendió: error, para que la pantalla no espere siempre.
  update gw_actualizar_peticion set estado = 'error', hecho_en = now(),
         detalle = case when estado = 'leyendo' then 'El PC de la oficina no terminó de leerla.' else 'El PC de la oficina no la ha atendido (¿está apagado?).' end
   where (estado = 'pendiente' and creado_en < now() - interval '5 minutes')
      or (estado = 'leyendo' and empezado_en < now() - interval '5 minutes');
  with p as (
    update gw_actualizar_peticion set estado = 'leyendo', empezado_en = now(), equipo = left(p_equipo, 60)
     where estado = 'pendiente' returning *
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'tipo', p.tipo, 'oficina', p.oficina, 'id_doc', p.id_doc, 'numero', p.numero,
           'fecha', case when p.tipo = 'factura' then (select f.fecha from gw_factura f where f.oficina = p.oficina and f.id_factura = p.id_doc)
                         else (select g.fecha from gw_venta g where g.oficina = p.oficina and g.id_venta = p.id_doc) end,
           'desde', (select f.desde from gw_factura f where p.tipo = 'factura' and f.oficina = p.oficina and f.id_factura = p.id_doc),
           'ventas', (select coalesce(jsonb_agg(jsonb_build_object('oficina', g.oficina, 'id', g.id_venta, 'fecha', g.fecha)), '[]'::jsonb)
                        from gw_venta g
                       where (p.tipo = 'factura' and g.factura_oficina = p.oficina and g.factura_id = p.id_doc)
                          or (p.tipo = 'albaran' and g.oficina = p.oficina and g.id_venta = p.id_doc)),
           'lineas', (select coalesce(jsonb_agg(l.oficina || '|' || l.id_venta || '|' || l.linea), '[]'::jsonb)
                        from gw_venta_linea l join gw_venta g on g.oficina = l.oficina and g.id_venta = l.id_venta
                       where (p.tipo = 'factura' and g.factura_oficina = p.oficina and g.factura_id = p.id_doc)
                          or (p.tipo = 'albaran' and g.oficina = p.oficina and g.id_venta = p.id_doc))
         ) order by p.id), '[]'::jsonb)
    into v from p;
  return v;
end $$;
revoke all on function public.fn_gw_actualizar_pendientes(text, text) from public;
grant execute on function public.fn_gw_actualizar_pendientes(text, text) to anon, authenticated, service_role;

-- PC: terminada (bien o mal).
create or replace function public.fn_gw_actualizar_terminar(p_clave text, p_id bigint, p_ok boolean, p_detalle text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(fn_reparto_gw_clave_ok(p_clave), false) then raise exception 'Clave del puente incorrecta.' using errcode = '42501'; end if;
  update gw_actualizar_peticion set estado = case when p_ok then 'hecho' else 'error' end, hecho_en = now(), detalle = left(p_detalle, 500)
   where id = p_id and estado in ('leyendo', 'pendiente');
end $$;
revoke all on function public.fn_gw_actualizar_terminar(text, bigint, boolean, text) from public;
grant execute on function public.fn_gw_actualizar_terminar(text, bigint, boolean, text) to anon, authenticated, service_role;
