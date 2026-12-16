-- Excel para GeminisWin de un pedido hecho en GeminisWin: las líneas con el código 00002 «ALTA NUEVA» salen como ARTÍCULO
-- NUEVO (Rober, 16/12/2026): con su referencia (lo que va antes de «->» o «>» en la descripción), sin código nuestro —así el
-- Excel las pinta en amarillo y GeminisWin las da de alta al importar— y con la descripción propuesta al estilo de la casa.
-- La propuesta (IA o corregida a mano) se guarda aquí, porque en las tablas copiadas de GeminisWin no se escribe.

create table if not exists public.compra_gw_alta_propuesta (
  oficina text not null,
  numero bigint not null,
  linea int not null,
  referencia text not null,
  descripcion text not null,
  familia_codigo text,
  marca_codigo text,
  descripcion_por text not null default 'ia' check (descripcion_por in ('ia', 'manual')),
  actualizado_en timestamptz not null default now(),
  primary key (oficina, numero, linea)
);
comment on table public.compra_gw_alta_propuesta is
  'Descripción, familia y marca propuestas para las líneas «ALTA NUEVA» (código 00002) de los pedidos a proveedor hechos en GeminisWin.';
alter table public.compra_gw_alta_propuesta enable row level security;
revoke all on public.compra_gw_alta_propuesta from anon;
do $$
begin
  if not exists (select 1 from pg_policy where polname = 'compra_gw_alta_propuesta_lee') then
    create policy compra_gw_alta_propuesta_lee on public.compra_gw_alta_propuesta for select to authenticated
      using (fn_puede('/gestor-pedidos-proveedor'));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_compra_gw_alta_propuesta') then
    create trigger trg_auditoria_compra_gw_alta_propuesta after insert or update or delete on public.compra_gw_alta_propuesta
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- Referencia y descripción de una línea «ALTA NUEVA»: «REF->texto», «REF> texto».
create or replace function public.fn_gw_alta_nueva_partes(p_descripcion text)
returns text[] language sql immutable set search_path to 'public' as $$
  select regexp_match(p_descripcion, '^\s*(\S+?)\s*(?:->|>|\x02)\s*(.*)$')
$$;

-- Líneas «ALTA NUEVA» de un pedido de GeminisWin que aún no tienen descripción propuesta (las pide la IA al sacar el Excel).
create or replace function public.fn_compras_gw_altas_pendientes(p_oficina text, p_numero bigint)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  return (
    select jsonb_build_object('proveedor', g.proveedor_codigo, 'lineas', coalesce((
      select jsonb_agg(jsonb_build_object('linea', l.linea, 'referencia', (fn_gw_alta_nueva_partes(l.descripcion))[1],
                                          'descripcion', nullif(btrim((fn_gw_alta_nueva_partes(l.descripcion))[2]), '')) order by l.linea)
        from gw_pedido_proveedor_linea l
       where l.oficina = g.oficina and l.numero = g.numero and ltrim(l.articulo_codigo, '0') = '2'
         and fn_ref_normal((fn_gw_alta_nueva_partes(l.descripcion))[1]) is not null
         and not exists (select 1 from compra_gw_alta_propuesta pp where pp.oficina = l.oficina and pp.numero = l.numero and pp.linea = l.linea)), '[]'::jsonb))
      from gw_pedido_proveedor g where g.oficina = p_oficina and g.numero = p_numero);
end $$;
revoke all on function public.fn_compras_gw_altas_pendientes(text, bigint) from public, anon;
grant execute on function public.fn_compras_gw_altas_pendientes(text, bigint) to authenticated;

create or replace function public.fn_compras_gw_alta_propuesta(p_oficina text, p_numero bigint, p_linea int, p_descripcion text,
                                                               p_familia text default null, p_marca text default null, p_por text default 'manual')
returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_ref text;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'No tienes permiso del Gestor de Pedidos a Proveedores.' using errcode = '42501'; end if;
  if coalesce(btrim(p_descripcion), '') = '' then raise exception 'Falta la descripción.'; end if;
  if p_por not in ('ia', 'manual') then raise exception 'Origen no válido: %', p_por; end if;
  select (fn_gw_alta_nueva_partes(l.descripcion))[1] into v_ref
    from gw_pedido_proveedor_linea l
   where l.oficina = p_oficina and l.numero = p_numero and l.linea = p_linea and ltrim(l.articulo_codigo, '0') = '2';
  if fn_ref_normal(v_ref) is null then raise exception 'Esa línea no es un alta nueva con referencia.'; end if;
  insert into compra_gw_alta_propuesta (oficina, numero, linea, referencia, descripcion, familia_codigo, marca_codigo, descripcion_por)
  values (p_oficina, p_numero, p_linea, v_ref, left(upper(btrim(p_descripcion)), 60),
          (select f.codigo from familia f where f.codigo = p_familia), (select m.codigo from marca m where m.codigo = p_marca), p_por)
  on conflict (oficina, numero, linea) do update
     set descripcion = excluded.descripcion, referencia = excluded.referencia,
         familia_codigo = coalesce(excluded.familia_codigo, compra_gw_alta_propuesta.familia_codigo),
         marca_codigo = coalesce(excluded.marca_codigo, compra_gw_alta_propuesta.marca_codigo),
         descripcion_por = excluded.descripcion_por, actualizado_en = now()
   -- la IA no pisa lo que ya ha corregido una persona
   where not (excluded.descripcion_por = 'ia' and compra_gw_alta_propuesta.descripcion_por = 'manual');
end $$;
revoke all on function public.fn_compras_gw_alta_propuesta(text, bigint, int, text, text, text, text) from public, anon;
grant execute on function public.fn_compras_gw_alta_propuesta(text, bigint, int, text, text, text, text) to authenticated;

-- El Excel: las «ALTA NUEVA» con referencia salen como artículo nuevo (sin código nuestro).
do $$
declare d text := pg_get_functiondef('public.fn_correo_pedido_excel_gw(text, text, bigint)'::regprocedure);
        viejo text := $v$                 'ean', coalesce(nullif(a.codigo_barras_principal, ''), ''),
                 'marca', coalesce(a.marca_codigo, ''),
                 'ref', coalesce(x.codigo_compra, ''),
                 'descripcion', coalesce(x.descripcion, a.descripcion, ''),$v$;
        nuevo text := $n$                 'ean', case when x.ref2 is not null then '' else coalesce(nullif(a.codigo_barras_principal, ''), '') end,
                 'marca', case when x.ref2 is not null then coalesce(pp.marca_codigo, '') else coalesce(a.marca_codigo, '') end,
                 'ref', coalesce(x.ref2, x.codigo_compra, ''),
                 'descripcion', case when x.ref2 is not null then coalesce(pp.descripcion, nullif(btrim(x.des2), ''), x.descripcion, '')
                                     else coalesce(x.descripcion, a.descripcion, '') end,
                 'nuevo', x.ref2 is not null, 'sin_propuesta', x.ref2 is not null and pp.linea is null,$n$;
begin
  if position('ref2' in d) > 0 then return; end if;
  if position(viejo in d) = 0 then raise exception 'fn_correo_pedido_excel_gw ha cambiado: revisar el parche.'; end if;
  d := replace(d, viejo, nuevo);
  d := replace(d, $v$                 'familia', coalesce(a.familia_codigo, ''),
                 'articulo', x.articulo_codigo$v$, $n$                 'familia', case when x.ref2 is not null then coalesce(pp.familia_codigo, '') else coalesce(a.familia_codigo, '') end,
                 'articulo', case when x.ref2 is not null then null else x.articulo_codigo end$n$);
  d := replace(d, $v$          from (select l.*, row_number() over (order by l.linea) as n
                  from gw_pedido_proveedor_linea l
                 where l.oficina = p.oficina and l.numero = p.numero) x
          left join articulo a on a.codigo_interno = x.articulo_codigo)$v$,
    $n$          from (select l.*, row_number() over (order by l.linea) as n,
                       case when ltrim(l.articulo_codigo, '0') = '2' and fn_ref_normal((fn_gw_alta_nueva_partes(l.descripcion))[1]) is not null
                            then (fn_gw_alta_nueva_partes(l.descripcion))[1] end as ref2,
                       (fn_gw_alta_nueva_partes(l.descripcion))[2] as des2
                  from gw_pedido_proveedor_linea l
                 where l.oficina = p.oficina and l.numero = p.numero) x
          left join articulo a on a.codigo_interno = x.articulo_codigo
          left join compra_gw_alta_propuesta pp on pp.oficina = x.oficina and pp.numero = x.numero and pp.linea = x.linea)$n$);
  if position('compra_gw_alta_propuesta' in d) = 0 or position('then null else x.articulo_codigo' in d) = 0 then raise exception 'El parche del Excel no ha entrado entero.'; end if;
  execute d;
end $$;
