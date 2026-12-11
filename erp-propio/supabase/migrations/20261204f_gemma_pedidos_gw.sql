-- CERRAR EL CÍRCULO DE COMPRAS (Rober, 4/12/2026): «que todos esos Excel se guarden en una carpeta y una, dos o tres veces al día
-- Claude tome el control del ordenador y suba los pedidos a GeminisWin desde los Excel generados en el ERP. Gemma tendría que
-- subirlos desde mi PC», «una carpeta para guardar todos esos Excel junto con las facturas, las plantillas y demás», «Miquelrius
-- debería estar cerrado: ahora factura por medio de Apli» y «los artículos nuevos con la descripción lo más parecida posible a los
-- artículos ya dados de alta».
--
-- 1. FICHA QUE MANDA (compra_proveedor_grupo.pasa_a): una ficha que ya no se usa (Miquelrius) apunta a la que la sustituye (Apli).
--    Lo que llegue a nombre de la vieja (pedido importado, documento de E-milio) se apunta a la nueva. Qué ficha pasa a cuál es un
--    DATO y se carga en la base de datos, no aquí. Dar de baja la ficha se hace en GeminisWin: el espejo copia su fecha de baja.
-- 2. DESCRIPCIONES DE ALTA: las líneas sin artículo de un pedido importado guardan la descripción del proveedor y una propuesta
--    con el estilo de los artículos parecidos (la escribe la IA, expositor-imagen-ia modo «descripciones_pedido»), con familia y
--    marca. Es la que sale en el Excel de GeminisWin, que es con la que se da de alta el artículo al importarlo.
-- 3. COLA DE GEMMA (compra_pedido_gw_envio): cada Excel de GeminisWin que sale de un pedido del ERP se guarda (bucket pedidos_gw)
--    y queda en cola. El programa de copias del PC (scripts/correo/copiar_correo.py) lo deja en la carpeta de pedidos para
--    GeminisWin y en el archivo de compras; Gemma (Cowork del PC de Rober, tarea programada) lo importa en GeminisWin y avisa al
--    ERP con su clave (fn_gemma_pedidos_pendientes / fn_gemma_pedido_subido). Ver docs/GEMMA_SUBIR_PEDIDOS_GEMINISWIN.md.

-- ── 1. Ficha que manda ────────────────────────────────────────────────────────────────────────────────────────────────────
alter table public.compra_proveedor_grupo add column if not exists pasa_a text references public.proveedor(codigo);
comment on column public.compra_proveedor_grupo.pasa_a is 'Ficha que sustituye a esta (ya no se compra con esta): lo que llegue a su nombre se apunta a esa.';

create or replace function public.fn_proveedor_vigente(p_proveedor text)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce((select g.pasa_a from compra_proveedor_grupo g where g.proveedor_codigo = p_proveedor and g.pasa_a is not null), p_proveedor)
$$;
revoke all on function public.fn_proveedor_vigente(text) from public, anon;
grant execute on function public.fn_proveedor_vigente(text) to authenticated, service_role;

-- ── 2. Descripciones de alta de las líneas sin artículo ───────────────────────────────────────────────────────────────────
alter table public.pedido_proveedor_linea_sin_alta
  add column if not exists descripcion_proveedor text,
  add column if not exists familia_codigo text,
  add column if not exists marca_codigo text,
  add column if not exists descripcion_por text not null default 'proveedor' check (descripcion_por in ('proveedor', 'ia', 'manual'));
update public.pedido_proveedor_linea_sin_alta set descripcion_proveedor = descripcion where descripcion_proveedor is null;

create or replace function public.fn_compras_sin_alta_propuesta(p_tienda text, p_numero bigint, p_linea int, p_descripcion text,
                                                               p_familia text default null, p_marca text default null, p_por text default 'manual')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if coalesce(btrim(p_descripcion), '') = '' then raise exception 'Falta la descripción.'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  update pedido_proveedor_linea_sin_alta
     set descripcion = left(upper(btrim(p_descripcion)), 60),
         familia_codigo = case when p_familia is not null and exists (select 1 from familia f where f.codigo = p_familia) then p_familia else familia_codigo end,
         marca_codigo = case when p_marca is not null and exists (select 1 from marca m where m.codigo = p_marca) then p_marca else marca_codigo end,
         descripcion_por = p_por
   where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea
     -- la IA no pisa lo que ya ha corregido una persona
     and not (p_por = 'ia' and descripcion_por = 'manual');
end $$;
revoke all on function public.fn_compras_sin_alta_propuesta(text, bigint, int, text, text, text, text) from public, anon;
grant execute on function public.fn_compras_sin_alta_propuesta(text, bigint, int, text, text, text, text) to authenticated;

-- Importar pedido: ficha que manda + descripción del proveedor guardada aparte.
create or replace function public.fn_compras_importar_pedido(
  p_proveedor text,
  p_lineas jsonb,
  p_almacen text default null,
  p_observaciones text default null,
  p_tienda text default '01'
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_prov proveedor;
  v_almacen text;
  v_numero bigint;
  v_n int := 0;
  v_s int := 0;
  v_subtotal numeric := 0;
  v_igic numeric := 0;
  v_canon numeric := 0;
  v_sin jsonb := '[]'::jsonb;
  r record;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then
    raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El documento no trae líneas.';
  end if;
  if jsonb_array_length(p_lineas) > 500 then raise exception 'Demasiadas líneas (máximo 500).'; end if;
  p_proveedor := fn_proveedor_vigente(p_proveedor);
  select * into v_prov from proveedor where codigo = p_proveedor;
  if not found then raise exception 'No existe el proveedor %.', p_proveedor; end if;
  v_almacen := coalesce(nullif(p_almacen, ''), (select t.almacen_codigo from tienda_terminal t where t.codigo = p_tienda));
  if v_almacen is null then raise exception 'No se sabe en qué almacén se recibe el pedido: indica el almacén.'; end if;

  v_numero := fn_siguiente_numero(p_tienda, 'pedido_proveedor', '');
  insert into pedido_proveedor (tienda_terminal_codigo, numero, proveedor_codigo, almacen_codigo, estado, observaciones)
  values (p_tienda, v_numero, p_proveedor, v_almacen, 'pendiente',
          coalesce(nullif(btrim(p_observaciones), ''), 'Importado del documento del proveedor'));

  for r in
    select nullif(btrim(l.ref), '') ref, nullif(regexp_replace(coalesce(l.ean, ''), '\D', '', 'g'), '') ean,
           nullif(btrim(l.descripcion), '') descripcion, l.cantidad, l.precio, coalesce(l.descuento, 0) descuento, x.n
      from jsonb_array_elements(p_lineas) with ordinality x(j, n)
      cross join lateral jsonb_to_record(x.j) l(ref text, ean text, descripcion text, cantidad numeric, precio numeric, descuento numeric)
     where coalesce(l.cantidad, 0) > 0 and (nullif(btrim(l.ref), '') is not null or nullif(btrim(l.ean), '') is not null)
     order by x.n
  loop
    declare
      v_art text := fn_expositor_articulo(p_proveedor, r.ref, r.ean);
      a articulo;
      ap articulo_proveedor;
      v_precio numeric;
      v_dto numeric;
      v_canon_u numeric;
      v_sub numeric;
    begin
      if v_art is null then
        v_s := v_s + 1;
        insert into pedido_proveedor_linea_sin_alta (tienda_terminal_codigo, numero, linea, referencia, ean, descripcion, descripcion_proveedor,
                                                     cantidad, precio, descuento_pct)
        values (p_tienda, v_numero, v_s, upper(r.ref), r.ean, left(upper(r.descripcion), 60), r.descripcion, r.cantidad, r.precio, r.descuento);
        v_sin := v_sin || jsonb_build_object('linea', v_s, 'ref', r.ref, 'ean', r.ean, 'descripcion', r.descripcion, 'cantidad', r.cantidad);
        continue;
      end if;
      select * into a from articulo where codigo_interno = v_art;
      select * into ap from articulo_proveedor where articulo_codigo = v_art and proveedor_codigo = p_proveedor;
      if coalesce(r.precio, 0) > 0 then
        v_precio := r.precio;
        v_dto := r.descuento;
      else
        v_precio := coalesce(nullif(ap.coste_puro, 0), a.coste_puro, 0);
        v_dto := coalesce(ap.ultimo_descuento_pct, a.ultimo_descuento_compra_pct, 0);
      end if;
      v_canon_u := case when coalesce(v_prov.no_aplica_impuesto2, false) then 0 else coalesce(a.impuesto2_pct, 0) end;
      v_n := v_n + 1;
      insert into pedido_proveedor_linea (tienda_terminal_codigo, numero, linea, articulo_codigo, codigo_compra, descripcion,
                                          cantidad, total_unidades, total_unidades_bonificadas, unidades_por_caja, cajas_por_bulto,
                                          precio_compra, descuento_pct, coste_neto, igic_pct, canon)
      values (p_tienda, v_numero, v_n, v_art,
              coalesce(nullif(ap.codigo_compra, ''), r.ref, nullif(a.codigo_compra_habitual, ''), a.codigo_interno), a.descripcion,
              r.cantidad, r.cantidad, 0, coalesce(a.unidades_por_caja, 0), coalesce(a.cajas_por_bulto, 0),
              v_precio, v_dto, round(v_precio * (1 - v_dto / 100), 3), coalesce(a.igic_pct, 0), v_canon_u);
      v_sub := round(r.cantidad * v_precio * (1 - v_dto / 100), 3);
      v_subtotal := v_subtotal + v_sub;
      v_igic := v_igic + v_sub * coalesce(a.igic_pct, 0) / 100;
      v_canon := v_canon + v_canon_u * r.cantidad;
    end;
  end loop;

  if v_n + v_s = 0 then raise exception 'Ninguna línea válida (referencia o EAN y cantidad mayor que cero).'; end if;

  v_subtotal := round(v_subtotal, 2);
  v_igic := round(v_igic, 2);
  v_canon := round(v_canon, 2);
  update pedido_proveedor
     set subtotal = v_subtotal, total_descuento = 0, base_imponible = v_subtotal, total_igic = v_igic, total_gastos = 0,
         total_canon = v_canon, total = round(v_subtotal + v_canon + v_igic, 2), total_a_pagar_proveedor = round(v_subtotal + v_canon + v_igic, 2)
   where tienda_terminal_codigo = p_tienda and numero = v_numero;

  return jsonb_build_object('tienda', p_tienda, 'numero', v_numero, 'proveedor', p_proveedor, 'lineas', v_n,
                            'sin_alta', v_sin, 'total', round(v_subtotal + v_canon + v_igic, 2));
end $$;
revoke all on function public.fn_compras_importar_pedido(text, jsonb, text, text, text) from public, anon;
grant execute on function public.fn_compras_importar_pedido(text, jsonb, text, text, text) to authenticated;

-- Excel de GeminisWin: las líneas sin alta llevan su familia y marca propuestas, y dicen si aún no tienen descripción propuesta.
create or replace function public.fn_compras_pedido_excel_gw(p_tienda text, p_numero bigint)
returns jsonb
language sql
stable
set search_path to 'public'
as $function$
  select jsonb_build_object(
    'tienda', p.tienda_terminal_codigo,
    'numero', p.numero,
    'fecha', to_char(p.fecha_hora at time zone 'Atlantic/Canary', 'YYYY-MM-DD'),
    'proveedor', p.proveedor_codigo,
    'proveedor_nombre', pr.nombre,
    'almacen', p.almacen_codigo,
    'estado', p.estado,
    'lineas', coalesce((
      select jsonb_agg(x.j order by x.o, x.linea) from (
        select 0 o, l.linea, jsonb_build_object(
               'ean', coalesce(nullif(a.codigo_barras_principal, ''),
                               (select b.codigo_barras from articulo_codigo_barras b
                                 where b.articulo_codigo = l.articulo_codigo and coalesce(b.unidades_por_codigo, 1) <= 1
                                 order by (b.proveedor_codigo = p.proveedor_codigo) desc nulls last, b.id limit 1), ''),
               'marca', coalesce(a.marca_codigo, ''),
               'ref', coalesce(nullif(l.codigo_compra, ''), ''),
               'descripcion', coalesce(l.descripcion, a.descripcion, ''),
               'cajas', case when coalesce(l.unidades_por_caja, 0) > 1 and mod(l.cantidad, l.unidades_por_caja) = 0
                             then l.cantidad / l.unidades_por_caja end,
               'uds_caja', case when coalesce(l.unidades_por_caja, 0) > 1 then l.unidades_por_caja end,
               'unidades', l.cantidad,
               'precio', l.precio_compra,
               'descuento', coalesce(l.descuento_pct, 0),
               'igic', coalesce(l.igic_pct, 0),
               'importe', round(l.cantidad * l.precio_compra * (1 - coalesce(l.descuento_pct, 0) / 100), 2),
               'familia', coalesce(a.familia_codigo, ''),
               'articulo', l.articulo_codigo) j
          from pedido_proveedor_linea l
          left join articulo a on a.codigo_interno = l.articulo_codigo
         where l.tienda_terminal_codigo = p.tienda_terminal_codigo and l.numero = p.numero
        union all
        select 1, s.linea, jsonb_build_object(
               'ean', coalesce(s.ean, ''), 'marca', coalesce(s.marca_codigo, ''), 'ref', coalesce(s.referencia, ''),
               'descripcion', coalesce(s.descripcion, ''),
               'cajas', null, 'uds_caja', null, 'unidades', s.cantidad, 'precio', s.precio,
               'descuento', s.descuento_pct, 'igic', s.igic_pct,
               'importe', round(s.cantidad * coalesce(s.precio, 0) * (1 - s.descuento_pct / 100), 2),
               'familia', coalesce(s.familia_codigo, ''), 'articulo', null, 'nuevo', true,
               'linea_sin_alta', s.linea, 'sin_propuesta', s.descripcion_por = 'proveedor')
          from pedido_proveedor_linea_sin_alta s
         where s.tienda_terminal_codigo = p.tienda_terminal_codigo and s.numero = p.numero) x), '[]'::jsonb)
  )
  from pedido_proveedor p
  left join proveedor pr on pr.codigo = p.proveedor_codigo
  where p.tienda_terminal_codigo = p_tienda and p.numero = p_numero
$function$;

-- Desglose de expositores: cada componente nuevo dice de qué expositor sale y si aún no tiene descripción propuesta, para que el
-- navegador la pida a la IA antes de montar el Excel.
create or replace function public.fn_compras_desglosar_lineas(p_proveedor text, p_lineas jsonb)
returns jsonb
language sql stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  with provs as (select codigo from fn_proveedores_hermanos(p_proveedor) codigo),
  l as (select x.l, x.n from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) with ordinality x(l, n)),
  ex as (
    select l.n, (select e.id from compra_expositor e
                  where e.proveedor_codigo in (select codigo from provs)
                    and ((nullif(l.l->>'articulo', '') is not null and e.articulo_codigo = l.l->>'articulo')
                         or fn_ref_normal(e.referencia) = fn_ref_normal(l.l->>'ref'))
                    and exists (select 1 from compra_expositor_linea c where c.expositor_id = e.id)
                  order by (e.articulo_codigo = l.l->>'articulo') desc nulls last, e.actualizado_en desc limit 1) id
      from l),
  salida as (
    select l.n, 0 sub, l.l
      from l join ex on ex.n = l.n where ex.id is null
    union all
    select l.n, c.linea,
           jsonb_build_object(
             'ean', coalesce(nullif(a.codigo_barras_principal, ''), c.ean, ''),
             'marca', coalesce(a.marca_codigo, c.marca_propuesta, l.l->>'marca', ''),
             'ref', coalesce(c.referencia, ''),
             'descripcion', coalesce(a.descripcion, c.descripcion_propuesta, c.descripcion, ''),
             'cajas', null, 'uds_caja', null,
             'unidades', c.unidades * (l.l->>'unidades')::numeric,
             'precio', round(coalesce(c.tarifa, 0) * f.factor, 4),
             'descuento', coalesce((l.l->>'descuento')::numeric, 0),
             'igic', coalesce((l.l->>'igic')::numeric, 0),
             'importe', round(c.unidades * (l.l->>'unidades')::numeric * coalesce(c.tarifa, 0) * f.factor
                              * (1 - coalesce((l.l->>'descuento')::numeric, 0) / 100), 2),
             'familia', coalesce(a.familia_codigo, c.familia_propuesta, l.l->>'familia', ''),
             'articulo', c.articulo_codigo,
             'desglose', e.referencia,
             'expositor_id', e.id,
             'nuevo', c.articulo_codigo is null,
             'sin_propuesta', c.articulo_codigo is null and c.descripcion_propuesta is null)
      from l join ex on ex.n = l.n
      join compra_expositor e on e.id = ex.id
      join compra_expositor_linea c on c.expositor_id = e.id
      left join articulo a on a.codigo_interno = c.articulo_codigo
      cross join lateral (select case when coalesce(e.tarifa_total, 0) > 0 and coalesce((l.l->>'precio')::numeric, 0) > 0
                                      then (l.l->>'precio')::numeric / e.tarifa_total else 1 end factor) f)
  select coalesce(jsonb_agg(s.l order by s.n, s.sub), '[]'::jsonb) from salida s
$function$;

-- ── 3. Cola de Gemma ──────────────────────────────────────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pedidos_gw', 'pedidos_gw', false, 5242880, array['application/vnd.ms-excel'])
on conflict (id) do nothing;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'pedidos_gw_lee') then
    create policy pedidos_gw_lee on storage.objects for select to authenticated
      using (bucket_id = 'pedidos_gw' and (select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'pedidos_gw_sube') then
    create policy pedidos_gw_sube on storage.objects for insert to authenticated
      with check (bucket_id = 'pedidos_gw' and (select public.fn_puede('/gestor-pedidos-proveedor')));
  end if;
end $$;

create table if not exists public.compra_pedido_gw_envio (
  id bigserial primary key,
  tienda_terminal_codigo text not null,
  numero bigint not null,
  proveedor_codigo text not null references public.proveedor(codigo),
  archivo text not null,                  -- ruta en el bucket pedidos_gw
  nombre text not null,                   -- nombre del fichero en la carpeta
  lineas int not null,                    -- líneas del Excel (ya con los expositores desglosados): Gemma las comprueba
  total numeric not null,                 -- suma de importes sin IGIC (fila TOTAL del Excel): Gemma la comprueba
  nuevos int not null default 0,          -- artículos que GeminisWin dará de alta al importar
  estado text not null default 'pendiente' check (estado in ('pendiente', 'subido', 'error', 'sustituido', 'repetido')),
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  copiado_en timestamptz,
  copia_ruta text,
  subido_en timestamptz,
  compra_gw text,                         -- nº de la compra en GeminisWin
  resultado text,
  foreign key (tienda_terminal_codigo, numero) references public.pedido_proveedor (tienda_terminal_codigo, numero) on delete cascade
);
create index if not exists compra_pedido_gw_envio_pedido on public.compra_pedido_gw_envio (tienda_terminal_codigo, numero);
create index if not exists compra_pedido_gw_envio_pendiente on public.compra_pedido_gw_envio (estado) where estado = 'pendiente';
comment on table public.compra_pedido_gw_envio is 'Excel de GeminisWin de pedidos del ERP en cola para que Gemma los importe en GeminisWin.';
alter table public.compra_pedido_gw_envio enable row level security;
revoke all on public.compra_pedido_gw_envio from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_pedido_gw_envio_lee') then
    create policy compra_pedido_gw_envio_lee on public.compra_pedido_gw_envio for select to authenticated
      using ((select public.fn_puede('/gestor-pedidos-proveedor')) or (select public.fn_puede('/pedidos-proveedor')));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_pedido_gw_envio') then
    create trigger trg_auditoria_compra_pedido_gw_envio after insert or update or delete on public.compra_pedido_gw_envio
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- Encolar (desde el navegador, al sacar el Excel). Si el pedido ya tenía un Excel en cola sin subir, este lo sustituye; si ya
-- está subido a GeminisWin, se guarda (va al archivo) pero como «repetido»: Gemma no lo vuelve a importar.
create or replace function public.fn_compras_gw_encolar(p_tienda text, p_numero bigint, p_archivo text, p_nombre text,
                                                       p_lineas int, p_total numeric, p_nuevos int default 0)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_prov text; v_id bigint; v_estado text := 'pendiente';
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  select proveedor_codigo into v_prov from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero;
  if v_prov is null then raise exception 'No existe el pedido %.', p_numero; end if;
  if p_archivo !~ '^\d{4}-\d{2}/[0-9a-f-]{36}\.xls$' then raise exception 'Ruta de fichero no válida.'; end if;
  if exists (select 1 from compra_pedido_gw_envio where tienda_terminal_codigo = p_tienda and numero = p_numero and estado = 'subido') then
    v_estado := 'repetido';
  else
    update compra_pedido_gw_envio set estado = 'sustituido', resultado = 'Sustituido por un Excel más reciente del mismo pedido.'
     where tienda_terminal_codigo = p_tienda and numero = p_numero and estado in ('pendiente', 'error');
  end if;
  insert into compra_pedido_gw_envio (tienda_terminal_codigo, numero, proveedor_codigo, archivo, nombre, lineas, total, nuevos, estado)
  values (p_tienda, p_numero, v_prov, p_archivo, left(regexp_replace(p_nombre, '[\\/:*?"<>|]+', '-', 'g'), 120),
          greatest(coalesce(p_lineas, 0), 0), round(coalesce(p_total, 0), 2), greatest(coalesce(p_nuevos, 0), 0), v_estado)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'estado', v_estado);
end $$;
revoke all on function public.fn_compras_gw_encolar(text, bigint, text, text, int, numeric, int) from public, anon;
grant execute on function public.fn_compras_gw_encolar(text, bigint, text, text, int, numeric, int) to authenticated;

create or replace function public.fn_gemma_clave_ok(p_clave text)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select length(coalesce(p_clave, '')) >= 32 and exists (
    select 1 from agente_clave where agente = 'geminis_pc' and huella = encode(sha256(convert_to(p_clave, 'UTF8')), 'hex'))
$$;
revoke all on function public.fn_gemma_clave_ok(text) from public, anon, authenticated;

-- Lo que Gemma tiene que subir: ya copiado a la carpeta y sin subir. Sin importes de clientes (no los hay: son compras).
create or replace function public.fn_gemma_pedidos_pendientes(p_clave text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_gemma_clave_ok(p_clave) then raise exception 'Clave del agente incorrecta.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
           'envio', e.id, 'pedido', e.numero, 'proveedor', e.proveedor_codigo, 'proveedor_nombre', pr.nombre,
           'fichero', e.nombre, 'rutas', e.copia_ruta, 'lineas', e.lineas, 'base', e.total, 'nuevos', e.nuevos,
           'almacen', p.almacen_codigo, 'creado', e.creado_en) order by e.id)
      from compra_pedido_gw_envio e
      join pedido_proveedor p on p.tienda_terminal_codigo = e.tienda_terminal_codigo and p.numero = e.numero
      left join proveedor pr on pr.codigo = e.proveedor_codigo
     where e.estado = 'pendiente' and e.copiado_en is not null), '[]'::jsonb);
end $$;
revoke all on function public.fn_gemma_pedidos_pendientes(text) from public;
grant execute on function public.fn_gemma_pedidos_pendientes(text) to anon, authenticated;

-- Gemma avisa de cada pedido: subido (con el nº de compra de GeminisWin) o error (con el motivo; queda pendiente de revisar).
create or replace function public.fn_gemma_pedido_subido(p_clave text, p_envio bigint, p_ok boolean, p_compra_gw text default null,
                                                        p_resultado text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_numero bigint;
begin
  if not fn_gemma_clave_ok(p_clave) then raise exception 'Clave del agente incorrecta.' using errcode = '42501'; end if;
  update compra_pedido_gw_envio
     set estado = case when p_ok then 'subido' else 'error' end, subido_en = case when p_ok then now() end,
         compra_gw = left(nullif(btrim(p_compra_gw), ''), 20), resultado = left(p_resultado, 500)
   where id = p_envio and estado in ('pendiente', 'error')
  returning numero into v_numero;
  if v_numero is null then raise exception 'El envío % no está pendiente.', p_envio; end if;
  insert into agente_actividad (agente, tarea, resumen, ok, detalle)
  values ('geminis_pc', 'subir_pedido_erp',
          left(case when p_ok then format('Pedido %s del ERP subido a GeminisWin (compra %s)', v_numero, coalesce(p_compra_gw, '?'))
                    else format('Pedido %s del ERP sin subir: %s', v_numero, coalesce(p_resultado, 'sin motivo')) end, 500),
          coalesce(p_ok, false), jsonb_build_object('envio', p_envio));
  update agente set ultima_pasada = now(), actualizado_en = now(),
                    ultimo_error = case when p_ok then ultimo_error else left(coalesce(p_resultado, 'Pedido sin subir'), 500) end
   where codigo = 'geminis_pc';
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_gemma_pedido_subido(text, bigint, boolean, text, text) from public;
grant execute on function public.fn_gemma_pedido_subido(text, bigint, boolean, text, text) to anon, authenticated;
