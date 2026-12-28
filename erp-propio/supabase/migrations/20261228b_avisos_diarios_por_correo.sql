-- Avisos diarios por correo, creados a demanda desde NEXA (Rober, 28/12/2026).
-- Antes Virgilio solo sabía tres vigilancias puntuales (llega un pedido, hay stock, compra un cliente) y NEXA no podía
-- montar un aviso diario. Ahora un administrador le dice a NEXA a quién, a qué hora y qué apartados, y sale cada día.
-- Cada cosa se cuenta UNA sola vez (aviso_diario_dado). Los destinatarios no van en el repositorio: se ponen por NEXA.
-- Apartados:
--   articulos_nuevos   artículos dados de alta en los últimos 60 días, con compra LIQUIDADA en GeminisWin y con stock.
--                      Nunca los de código 00003 (sobrepedido) ni los que no tienen compra liquidada (Rober, 28/12/2026).
--   pedidos_liquidados compras que han pasado a Liquidado en GeminisWin.
--   imagenes_nuevas    fotos que el Fotógrafo ha dejado en la carpeta de imágenes.
-- Todo sale de la copia de GeminisWin que tiene el ERP. No se escribe nada en GeminisWin.
create table if not exists public.aviso_diario (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  para text[] not null,
  hora time not null default '08:00',
  secciones text[] not null,
  activo boolean not null default true,
  ultimo_envio date,
  creado_por text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);
create table if not exists public.aviso_diario_dado (
  aviso_id bigint not null references public.aviso_diario(id) on delete cascade,
  seccion text not null,
  clave text not null,
  dado_en timestamptz not null default now(),
  primary key (aviso_id, seccion, clave)
);
alter table public.aviso_diario enable row level security;
alter table public.aviso_diario_dado enable row level security;
drop policy if exists aviso_diario_lee on public.aviso_diario;
create policy aviso_diario_lee on public.aviso_diario for select to authenticated using ((select fn_es_administrador()));
drop policy if exists aviso_diario_dado_lee on public.aviso_diario_dado;
create policy aviso_diario_dado_lee on public.aviso_diario_dado for select to authenticated using ((select fn_es_administrador()));
revoke insert, update, delete, truncate on public.aviso_diario, public.aviso_diario_dado from authenticated, anon;
drop trigger if exists trg_auditoria_aviso_diario on public.aviso_diario;
create trigger trg_auditoria_aviso_diario after insert or update or delete on public.aviso_diario
  for each row execute function fn_auditoria_trigger();

-- Lo nuevo de un apartado para un aviso: clave (para no repetirlo) y la fila ya en HTML.
create or replace function public.fn_aviso_diario_nuevo(p_aviso bigint, p_seccion text)
returns table(clave text, fila text) language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select x.clave, x.fila from (
    select a.codigo_interno as clave, 1 as orden, a.codigo_interno as o2,
           format('<tr><td>%s</td><td>%s</td><td align="right">%s</td><td>%s</td></tr>', a.codigo_interno, replace(replace(coalesce(a.descripcion, ''), '&', '&amp;'), '<', '&lt;'),
                  trim(to_char(s.stock, 'FM999G990D##')), c.pedido) as fila
      from articulo a
      join lateral (select sum(t.cantidad_actual) as stock from articulo_almacen_stock t where t.articulo_codigo = a.codigo_interno) s on s.stock > 0
      join lateral (select min(p.oficina || '-' || p.numero) as pedido from gw_pedido_proveedor_linea l
                      join gw_pedido_proveedor p on p.oficina = l.oficina and p.numero = l.numero
                     where l.articulo_codigo = a.codigo_interno and p.estado_pedido = 7 and not coalesce(p.abono, false)
                       and p.fecha_l >= current_date - 30) c on c.pedido is not null
     where p_seccion = 'articulos_nuevos' and a.fecha_alta >= current_date - 60 and a.codigo_interno not like '00003%'
    union all
    select p.oficina || '-' || p.numero, 2, to_char(p.fecha_l, 'YYYYMMDD') || p.numero,
           format('<tr><td>%s</td><td>%s</td><td>%s</td><td align="right">%s</td><td>%s</td></tr>', p.oficina || '-' || p.numero,
                  replace(coalesce(v.nombre, p.proveedor_codigo, ''), '&', '&amp;'), to_char(p.fecha_l, 'DD/MM/YYYY'),
                  trim(to_char(p.total, 'FM999G999G990D00')), coalesce(p.numero_factura, ''))
      from gw_pedido_proveedor p left join proveedor v on v.codigo = p.proveedor_codigo
     where p_seccion = 'pedidos_liquidados' and p.estado_pedido = 7 and p.fecha_l >= current_date - 7
    union all
    select f.id::text, 3, f.id::text,
           format('<tr><td>%s</td><td>%s</td><td>%s</td><td>%s</td></tr>', coalesce(f.articulo_codigo, f.referencia, ''),
                  replace(replace(coalesce(f.descripcion, ''), '&', '&amp;'), '<', '&lt;'), coalesce(f.fichero, ''),
                  case when f.tipo = 'sustituir' then 'Cambiada' else 'Nueva' end)
      from foto_articulo_nuevo f
     where p_seccion = 'imagenes_nuevas' and f.estado = 'escrita' and f.escrita_en >= now() - interval '7 days') x
   where not exists (select 1 from aviso_diario_dado d where d.aviso_id = p_aviso and d.seccion = p_seccion and d.clave = x.clave)
   order by x.orden, x.o2
$$;
revoke all on function public.fn_aviso_diario_nuevo(bigint, text) from public, anon, authenticated;

-- Monta el correo y lo deja en la cola de envío. Con p_marcar, apunta lo contado para no repetirlo mañana.
create or replace function public.fn_aviso_diario_enviar(p_aviso bigint, p_marcar boolean, p_para text[] default null)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a aviso_diario; s text; v_html text := ''; v_filas text; v_n integer; v_total integer := 0; v_local timestamp := now() at time zone 'Atlantic/Canary'; v_dest text;
begin
  select * into a from aviso_diario where id = p_aviso;
  if not found then raise exception 'No existe ese aviso.'; end if;
  foreach s in array a.secciones loop
    select string_agg(n.fila, ''), count(*) into v_filas, v_n from fn_aviso_diario_nuevo(a.id, s) n;
    v_total := v_total + v_n;
    v_html := v_html || format('<h3 style="margin:18px 0 6px;color:#1b5e20">%s (%s)</h3>',
      case s when 'articulos_nuevos' then 'Artículos nuevos, liquidados y con stock' when 'pedidos_liquidados' then 'Pedidos liquidados en GeminisWin' else 'Imágenes nuevas de producto' end, v_n);
    if v_n = 0 then v_html := v_html || '<p style="color:#666">Nada nuevo.</p>';
    else v_html := v_html || '<table cellpadding="5" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#ccc;font-size:13px"><tr style="background:#eef5ee">' ||
      case s when 'articulos_nuevos' then '<th>Código</th><th>Descripción</th><th>Stock</th><th>Compra</th>'
             when 'pedidos_liquidados' then '<th>Compra</th><th>Proveedor</th><th>Liquidado</th><th>Total</th><th>Factura</th>'
             else '<th>Artículo</th><th>Descripción</th><th>Fichero</th><th>Foto</th>' end || '</tr>' || v_filas || '</table>';
    end if;
    if p_marcar then
      insert into aviso_diario_dado (aviso_id, seccion, clave) select a.id, s, n.clave from fn_aviso_diario_nuevo(a.id, s) n on conflict do nothing;
    end if;
  end loop;
  v_html := '<div style="font-family:Arial,sans-serif;font-size:14px;color:#222"><p>Buenos días. Esto es lo nuevo desde el último aviso.</p>' || v_html ||
            '<p style="color:#888;font-size:12px;margin-top:18px">Aviso diario «' || a.nombre || '» de Virgilio (ERP de Ofipapel). Los datos salen de la copia de GeminisWin que tiene el ERP. Para cambiarlo o quitarlo, pídeselo a NEXA.</p></div>';
  foreach v_dest in array coalesce(p_para, a.para) loop
    insert into correo_pendiente (para, asunto, cuerpo_html, origen, remitente)
    values (v_dest, a.nombre || ' · ' || to_char(v_local, 'DD/MM') || ' · ' || case when v_total = 0 then 'sin novedades' else v_total || ' novedades' end, v_html, 'aviso_diario',
            coalesce((select valor #>> '{}' from parametro where clave = 'presupuestos.remitente'), 'compras@ofipapelsl.com'));
  end loop;
  return v_total;
end $$;
revoke all on function public.fn_aviso_diario_enviar(bigint, boolean, text[]) from public, anon, authenticated;

-- Cada 10 minutos: manda los avisos a los que les ha llegado la hora (hora de Canarias), una vez al día, de lunes a sábado.
create or replace function public.fn_aviso_diario_pasada()
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_local timestamp := now() at time zone 'Atlantic/Canary'; r record; n integer := 0;
begin
  if extract(isodow from v_local) = 7 then return 0; end if;
  for r in select id from aviso_diario where activo and coalesce(ultimo_envio, date '2000-01-01') < v_local::date
              and v_local::time >= hora and v_local::time < hora + interval '3 hours' loop
    update aviso_diario set ultimo_envio = v_local::date where id = r.id;
    perform fn_aviso_diario_enviar(r.id, true);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.fn_aviso_diario_pasada() from public, anon, authenticated;

-- Lo que usa NEXA (solo administradores).
create or replace function public.fn_aviso_diario_poner(p_nombre text, p_para text, p_secciones text[], p_hora text default '08:00')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_para text[]; v_id bigint; v_nuevo boolean; v_mal text;
begin
  if not fn_es_administrador() then raise exception 'Solo un administrador puede crear avisos diarios por correo.' using errcode = '42501'; end if;
  if nullif(btrim(p_nombre), '') is null then raise exception 'Dale un nombre al aviso.'; end if;
  select array_agg(lower(btrim(x))) into v_para from regexp_split_to_table(coalesce(p_para, ''), '[,; ]+') x where btrim(x) <> '';
  select x into v_mal from unnest(v_para) x where x !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' limit 1;
  if v_para is null or v_mal is not null then raise exception 'Dime a qué correo va (el que has puesto no vale: %).', coalesce(v_mal, 'ninguno'); end if;
  select x into v_mal from unnest(p_secciones) x where x not in ('articulos_nuevos', 'pedidos_liquidados', 'imagenes_nuevas') limit 1;
  if coalesce(cardinality(p_secciones), 0) = 0 or v_mal is not null then
    raise exception 'Apartados que sé mandar: articulos_nuevos, pedidos_liquidados, imagenes_nuevas. «%» no lo sé todavía: hay que pedírselo a Claude Code.', coalesce(v_mal, '(ninguno)');
  end if;
  insert into aviso_diario (nombre, para, secciones, hora, creado_por)
  values (btrim(p_nombre), v_para, p_secciones, p_hora::time, fn_empleado_actual())
  on conflict (nombre) do update set para = excluded.para, secciones = excluded.secciones, hora = excluded.hora, activo = true, actualizado_en = now()
  returning id, (xmax = 0) into v_id, v_nuevo;
  if v_nuevo then  -- lo de antes de hoy no se cuenta como nuevo: el primer correo no trae un mes entero
    insert into aviso_diario_dado (aviso_id, seccion, clave)
    select v_id, 'pedidos_liquidados', p.oficina || '-' || p.numero from gw_pedido_proveedor p where p.estado_pedido = 7 and p.fecha_l < current_date
    union select v_id, 'imagenes_nuevas', f.id::text from foto_articulo_nuevo f where f.estado = 'escrita' and f.escrita_en < current_date
    union select v_id, 'articulos_nuevos', l.articulo_codigo from gw_pedido_proveedor_linea l join gw_pedido_proveedor p on p.oficina = l.oficina and p.numero = l.numero
           where p.estado_pedido = 7 and p.fecha_l < current_date and l.articulo_codigo is not null
             and exists (select 1 from articulo_almacen_stock t where t.articulo_codigo = l.articulo_codigo and t.cantidad_actual > 0)
    on conflict do nothing;
  end if;
  return jsonb_build_object('ok', true, 'aviso', format('Hecho: «%s» saldrá cada día a las %s (de lunes a sábado) para %s.', btrim(p_nombre), to_char(p_hora::time, 'HH24:MI'), array_to_string(v_para, ', ')));
end $$;

create or replace function public.fn_aviso_diario_quitar(p_nombre text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_es_administrador() then raise exception 'Solo un administrador puede quitar avisos diarios.' using errcode = '42501'; end if;
  update aviso_diario set activo = false, actualizado_en = now() where lower(nombre) = lower(btrim(p_nombre)) and activo;
  if not found then raise exception 'No hay ningún aviso diario activo que se llame «%».', p_nombre; end if;
  return jsonb_build_object('ok', true, 'aviso', 'Quitado: ya no se manda.');
end $$;

create or replace function public.fn_aviso_diario_probar(p_nombre text, p_para text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_id bigint; v_n integer;
begin
  if not fn_es_administrador() then raise exception 'Solo un administrador puede probar avisos diarios.' using errcode = '42501'; end if;
  select id into v_id from aviso_diario where lower(nombre) = lower(btrim(p_nombre));
  if v_id is null then raise exception 'No hay ningún aviso diario que se llame «%».', p_nombre; end if;
  v_n := fn_aviso_diario_enviar(v_id, false, case when nullif(btrim(p_para), '') is null then null else array[lower(btrim(p_para))] end);
  return jsonb_build_object('ok', true, 'aviso', format('Enviada una prueba con %s novedades. No cuenta: mañana volverán a salir.', v_n));
end $$;

create or replace function public.fn_avisos_diarios()
returns table(nombre text, para text, hora text, secciones text, activo boolean, ultimo_envio date)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select a.nombre, array_to_string(a.para, ', '), to_char(a.hora, 'HH24:MI'), array_to_string(a.secciones, ', '), a.activo, a.ultimo_envio
    from aviso_diario a where fn_es_administrador() order by a.activo desc, a.nombre
$$;
revoke all on function public.fn_aviso_diario_poner(text, text, text[], text), public.fn_aviso_diario_quitar(text), public.fn_aviso_diario_probar(text, text), public.fn_avisos_diarios() from public, anon;
grant execute on function public.fn_aviso_diario_poner(text, text, text[], text), public.fn_aviso_diario_quitar(text), public.fn_aviso_diario_probar(text, text), public.fn_avisos_diarios() to authenticated;

insert into nexa_operacion (codigo, descripcion, tipo, objeto, accion, nivel, bloqueada, notas) values
 ('funcion:fn_aviso_diario_poner', 'Crear o cambiar un aviso diario por correo (Virgilio)', 'funcion', 'fn_aviso_diario_poner', '*', 2, false, 'p_nombre, p_para (correos separados por coma), p_secciones {articulos_nuevos,pedidos_liquidados,imagenes_nuevas}, p_hora HH:MM. Solo administradores.'),
 ('funcion:fn_aviso_diario_quitar', 'Quitar un aviso diario por correo', 'funcion', 'fn_aviso_diario_quitar', '*', 2, false, null),
 ('funcion:fn_aviso_diario_probar', 'Mandar ahora una prueba de un aviso diario', 'funcion', 'fn_aviso_diario_probar', '*', 2, false, 'p_para opcional: otro correo solo para la prueba.'),
 ('funcion:fn_avisos_diarios', 'Avisos diarios por correo que hay montados', 'funcion', 'fn_avisos_diarios', '*', 1, false, null)
on conflict (codigo) do update set descripcion = excluded.descripcion, notas = excluded.notas, nivel = excluded.nivel;

insert into nexa_memoria (ambito, texto, usuario_id)
select 'global', 'VIRGILIO, avisos diarios por correo: si un administrador pide «manda cada día a X un aviso de…», usa proponer_cambio con fn_aviso_diario_poner(p_nombre, p_para, p_secciones, p_hora). Apartados que hay: articulos_nuevos (alta reciente, compra liquidada en GeminisWin y con stock; nunca código 00003), pedidos_liquidados, imagenes_nuevas. Ver: fn_avisos_diarios(); quitar: fn_aviso_diario_quitar(nombre); prueba ya: fn_aviso_diario_probar(nombre). Si piden otro apartado, di que hay que pedírselo a Claude Code: no digas que no se puede.',
       (select usuario_id from nexa_memoria where ambito = 'global' order by id limit 1)
where not exists (select 1 from nexa_memoria where texto like 'VIRGILIO, avisos diarios por correo%');

select cron.unschedule('erp_aviso_diario') where exists (select 1 from cron.job where jobname = 'erp_aviso_diario');
select cron.schedule('erp_aviso_diario', '2-59/10 * * * *', 'select public.fn_aviso_diario_pasada()');
