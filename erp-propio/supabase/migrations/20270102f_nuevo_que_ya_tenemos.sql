-- «Ya lo tenemos» (Rober, 2/1/2027): un artículo que sale como nuevo en un pedido y ya tiene código de Ofipapel. Se le pone el código,
-- pasa a línea normal y el ERP recuerda esa referencia del proveedor para los siguientes documentos.
create table if not exists public.compra_referencia_propia (
  proveedor_codigo text not null,
  ref_normal text not null,
  referencia text not null,
  articulo_codigo text not null references public.articulo(codigo_interno),
  creado_por uuid default auth.uid(),
  creado_en timestamptz not null default now(),
  primary key (proveedor_codigo, ref_normal)
);
comment on table public.compra_referencia_propia is 'Referencias de proveedor que no están en GeminisWin y que una persona ha unido a un artículo desde el pedido («Ya lo tenemos»).';
alter table public.compra_referencia_propia enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'compra_referencia_propia' and policyname = 'compra_referencia_propia_lee') then
    create policy compra_referencia_propia_lee on public.compra_referencia_propia for select to authenticated
      using ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')));
  end if;
end $$;
revoke all on public.compra_referencia_propia from anon;
revoke insert, update, delete, truncate on public.compra_referencia_propia from authenticated;
create or replace trigger trg_auditoria_compra_referencia_propia after insert or delete or update on public.compra_referencia_propia
  for each row execute function public.fn_auditoria_trigger();

-- La memoria se mira la última: si GeminisWin conoce la referencia, manda GeminisWin.
create or replace function public.fn_compras_importar_articulo(p_proveedor text, p_ref text, p_ean text) returns text
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  with ref as (select 'RE-' || upper(btrim(p_ref)) r where nullif(btrim(coalesce(p_ref, '')), '') is not null)
  select coalesce(
    case when nullif(btrim(coalesce(p_ref, '')), '') is not null then fn_expositor_articulo(p_proveedor, p_ref, null) end,
    (select ap.articulo_codigo from articulo_proveedor ap, ref
      where ap.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor)) and upper(btrim(ap.codigo_compra)) = ref.r
      order by (ap.proveedor_codigo = p_proveedor) desc, ap.articulo_codigo limit 1),
    (select a.codigo_interno from articulo a, ref
      where coalesce(a.activo, true) and upper(btrim(a.codigo_compra_habitual)) = ref.r
      order by a.codigo_interno limit 1),
    (select fn_articulo_codigo_secundario(p_proveedor, ref.r) from ref),
    case when nullif(p_ean, '') is not null then fn_expositor_articulo(p_proveedor, null, p_ean) end,
    (select m.articulo_codigo from compra_referencia_propia m join articulo a on a.codigo_interno = m.articulo_codigo
      where m.ref_normal = fn_ref_normal(p_ref) and m.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
        and coalesce(a.activo, true) and a.fecha_baja is null
      order by (m.proveedor_codigo = p_proveedor) desc limit 1))
$f$;

create or replace function public.fn_compras_nuevo_a_articulo(p_tienda text, p_numero bigint, p_linea integer, p_articulo text) returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare p pedido_proveedor; s pedido_proveedor_linea_sin_alta; a articulo; ap articulo_proveedor; v_linea int; v_canon numeric; v_sin_canon boolean;
begin
  if not (fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor')) then
    raise exception 'No tienes permiso de Pedidos a Proveedores.' using errcode = '42501';
  end if;
  select * into p from pedido_proveedor where tienda_terminal_codigo = p_tienda and numero = p_numero for update;
  if not found then raise exception 'No encuentro el pedido %-%.', p_tienda, p_numero; end if;
  if coalesce(p.stock_movido, false) then raise exception 'El pedido ya está recibido: no se pueden cambiar sus líneas.'; end if;
  select * into s from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea for update;
  if not found then raise exception 'Ese artículo nuevo ya no está en el pedido.'; end if;
  select * into a from articulo where codigo_interno = btrim(coalesce(p_articulo, ''));
  if not found then raise exception 'No existe el artículo %.', p_articulo; end if;
  if a.fecha_baja is not null or not coalesce(a.activo, true) then raise exception 'El artículo % está dado de baja.', a.codigo_interno; end if;
  select * into ap from articulo_proveedor where articulo_codigo = a.codigo_interno and proveedor_codigo = p.proveedor_codigo;
  select coalesce(no_aplica_impuesto2, false) into v_sin_canon from proveedor where codigo = p.proveedor_codigo;
  v_canon := coalesce(nullif(s.canon, 0), case when v_sin_canon then 0 else coalesce(a.impuesto2_pct, 0) end);
  select coalesce(max(linea), 0) + 1 into v_linea from pedido_proveedor_linea where tienda_terminal_codigo = p_tienda and numero = p_numero;
  insert into pedido_proveedor_linea (tienda_terminal_codigo, numero, linea, articulo_codigo, codigo_compra, descripcion,
                                      cantidad, total_unidades, total_unidades_bonificadas, unidades_por_caja, cajas_por_bulto,
                                      precio_compra, descuento_pct, coste_neto, igic_pct, canon, orden_documento)
  values (p_tienda, p_numero, v_linea, a.codigo_interno, coalesce(nullif(ap.codigo_compra, ''), s.referencia, nullif(a.codigo_compra_habitual, ''), a.codigo_interno), a.descripcion,
          s.cantidad, s.cantidad, 0, coalesce(a.unidades_por_caja, 0), coalesce(a.cajas_por_bulto, 0),
          coalesce(s.precio, 0), coalesce(s.descuento_pct, 0), round(coalesce(s.precio, 0) * (1 - coalesce(s.descuento_pct, 0) / 100), 3),
          coalesce(a.igic_pct, 0), v_canon, s.orden_documento);
  delete from pedido_proveedor_linea_sin_alta where tienda_terminal_codigo = p_tienda and numero = p_numero and linea = p_linea;
  if fn_ref_normal(s.referencia) is not null then
    delete from pedido_proveedor_precio_venta where tienda_terminal_codigo = p_tienda and numero = p_numero and articulo_codigo is null
       and fn_ref_normal(referencia) = fn_ref_normal(s.referencia);
    -- No es nuevo: el Fotógrafo deja de buscarle foto.
    update foto_articulo_nuevo set estado = 'descartada'
     where tipo = 'nuevo' and proveedor_codigo = p.proveedor_codigo and ref_normal = fn_ref_normal(s.referencia) and estado in ('sin_foto', 'revisar', 'aprobada');
    insert into compra_referencia_propia (proveedor_codigo, ref_normal, referencia, articulo_codigo)
    values (p.proveedor_codigo, fn_ref_normal(s.referencia), s.referencia, a.codigo_interno)
    on conflict (proveedor_codigo, ref_normal) do update set articulo_codigo = excluded.articulo_codigo, referencia = excluded.referencia, creado_por = auth.uid(), creado_en = now();
  end if;
  return v_linea;
end $f$;
revoke all on function public.fn_compras_nuevo_a_articulo(text, bigint, integer, text) from public, anon;
grant execute on function public.fn_compras_nuevo_a_articulo(text, bigint, integer, text) to authenticated, service_role;

-- Propuestas para «Ya lo tenemos»: la misma referencia con otro proveedor, o una que contiene la misma parte principal (CF244A, 25373…). Solo propone.
create or replace function public.fn_pedido_nuevos_sugeridos(p_tienda text, p_numero bigint)
returns table (linea integer, articulo text, descripcion text, codigo_compra text, coste numeric)
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  with s as materialized (
    select s.linea, fn_ref_normal(s.referencia) ref, substring(s.referencia from '[0-9]{5,}') num, s.precio * (1 - coalesce(s.descuento_pct, 0) / 100) neto, p.proveedor_codigo,
           (select m[1] from regexp_matches(upper(s.referencia), '([A-Z]*[0-9]{3,}[A-Z]*)', 'g') m where length(m[1]) >= 5 order by length(m[1]) desc limit 1) parte
      from pedido_proveedor_linea_sin_alta s join pedido_proveedor p on p.tienda_terminal_codigo = s.tienda_terminal_codigo and p.numero = s.numero
     where s.tienda_terminal_codigo = p_tienda and s.numero = p_numero
       and ((select fn_puede('/gestor-pedidos-proveedor')) or (select fn_puede('/pedidos-proveedor')))
  ), h as materialized (
    select distinct x cod from (select distinct proveedor_codigo from s) q, lateral fn_proveedores_hermanos(q.proveedor_codigo) x
  ), k as materialized (
    select a.codigo_interno art, a.codigo_compra_habitual cod from articulo a where a.proveedor_habitual_codigo in (select cod from h)
    union select ap.articulo_codigo, ap.codigo_compra from articulo_proveedor ap where ap.proveedor_codigo in (select cod from h)
    union select gw_t(c.datos, 'COD_INTERN'), gw_t(c.datos, 'COD_COMPRA') from carga_dbf c where c.tabla = 'ARTPROV' and gw_t(c.datos, 'COD_PROV') in (select cod from h)
  ), n as materialized (select art, cod, fn_ref_normal(cod) ref from k where cod is not null),
  c as (
    select s.linea, s.neto, ap.articulo_codigo art, ap.codigo_compra cod from s join articulo_proveedor ap on fn_ref_normal(ap.codigo_compra) = s.ref where length(s.ref) >= 5
    union all
    select s.linea, s.neto, n.art, n.cod from s join n
        on (length(s.ref) >= 5 and length(n.ref) >= 5 and (starts_with(n.ref, s.ref) or starts_with(s.ref, n.ref)))
        or position(s.num in n.ref) > 0 or position(s.parte in n.ref) > 0
  ), u as (
    select distinct on (c.linea, a.codigo_interno) c.linea, a.codigo_interno, a.descripcion, btrim(regexp_replace(c.cod, '\s+', ' ', 'g')) cod, a.coste_puro, c.neto
      from c join articulo a on a.codigo_interno = c.art where a.fecha_baja is null and coalesce(a.activo, true)
     order by c.linea, a.codigo_interno, length(c.cod)
  ), r as (
    -- Primero el que cuesta lo más parecido a lo que cobra el proveedor.
    select u.*, row_number() over (partition by u.linea order by abs(coalesce(u.coste_puro, 0) - coalesce(u.neto, 0)), u.codigo_interno) pos from u
  )
  select r.linea::integer, r.codigo_interno, r.descripcion, r.cod, r.coste_puro from r where r.pos <= 3 order by r.linea, r.pos
$f$;
revoke all on function public.fn_pedido_nuevos_sugeridos(text, bigint) from public, anon;
grant execute on function public.fn_pedido_nuevos_sugeridos(text, bigint) to authenticated, service_role;
