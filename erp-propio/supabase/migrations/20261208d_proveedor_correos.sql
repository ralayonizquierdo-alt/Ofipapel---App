-- Correos de proveedores para compras y devoluciones (Rober, 08/12/2026: «Tendremos que inventar un método para ir
-- modificando todos los correos de proveedores para que sirva tanto para las devoluciones como para las compras»).
--
-- · proveedor_correo: las direcciones YA REPASADAS por una persona, varias por proveedor, cada una con su uso
--   (pedidos, devoluciones o ambos). Solo entra aquí lo que alguien ha confirmado en la pestaña de repaso del
--   Gestor 2.0. proveedor.email no se toca (sigue siendo el campo de la ficha, como en GeminisWin).
-- · proveedor_correo_repaso: qué proveedores están repasados (hecho / sin correo / no le compramos), para ver el avance.
-- · fn_proveedor_correo_repaso_lista(): la lista de repaso, con sugerencias sacadas de la ficha (proveedor.email),
--   de los correos que E-milio ha recibido de ese proveedor y de las reclamaciones de roturas ya enviadas.
-- · fn_proveedor_correo_para(proveedor, uso): las direcciones confirmadas para pedidos o devoluciones, juntas con «; ».
--   La usan el borrador del pedido (pedido-proveedor-borrador) y la reclamación de roturas.

create table if not exists public.proveedor_correo (
  id bigint generated always as identity primary key,
  proveedor_codigo text not null references public.proveedor (codigo) on delete cascade,
  correo text not null check (correo ~* '^[^@[:space:];,<>]+@[^@[:space:];,<>]+\.[a-z]{2,}$'),
  uso text not null default 'ambos' check (uso in ('pedidos', 'devoluciones', 'ambos')),
  contacto text,
  creado_en timestamptz not null default now(),
  creado_por uuid default auth.uid(),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid default auth.uid()
);
create unique index if not exists proveedor_correo_unico on public.proveedor_correo (proveedor_codigo, lower(correo));

create table if not exists public.proveedor_correo_repaso (
  proveedor_codigo text primary key references public.proveedor (codigo) on delete cascade,
  estado text not null check (estado in ('hecho', 'sin_correo', 'no_compramos')),
  notas text,
  repasado_en timestamptz not null default now(),
  repasado_por text default public.fn_empleado_actual()
);

alter table public.proveedor_correo enable row level security;
alter table public.proveedor_correo_repaso enable row level security;
revoke all on public.proveedor_correo, public.proveedor_correo_repaso from anon;
revoke insert, update, delete on public.proveedor_correo, public.proveedor_correo_repaso from authenticated;
grant select on public.proveedor_correo, public.proveedor_correo_repaso to authenticated;

create or replace function public.fn_proveedor_correo_puede_ver() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select fn_puede('/proveedores') or fn_puede('/gestor-pedidos-proveedor') or fn_puede('/pedidos-proveedor') or fn_puede('/gestor-roturas')
$$;
create or replace function public.fn_proveedor_correo_puede_editar() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select fn_puede('/proveedores') or fn_puede('/gestor-pedidos-proveedor')
$$;
revoke execute on function public.fn_proveedor_correo_puede_ver(), public.fn_proveedor_correo_puede_editar() from public, anon;
grant execute on function public.fn_proveedor_correo_puede_ver(), public.fn_proveedor_correo_puede_editar() to authenticated;

do $$
begin
  if not exists (select 1 from pg_policy where polname = 'proveedor_correo_lee') then
    create policy proveedor_correo_lee on public.proveedor_correo for select to authenticated using ((select fn_proveedor_correo_puede_ver()));
  end if;
  if not exists (select 1 from pg_policy where polname = 'proveedor_correo_repaso_lee') then
    create policy proveedor_correo_repaso_lee on public.proveedor_correo_repaso for select to authenticated using ((select fn_proveedor_correo_puede_ver()));
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_proveedor_correo') then
    create trigger trg_auditoria_proveedor_correo after insert or update or delete on public.proveedor_correo
      for each row execute function public.fn_auditoria_trigger();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_auditoria_proveedor_correo_repaso') then
    create trigger trg_auditoria_proveedor_correo_repaso after insert or update or delete on public.proveedor_correo_repaso
      for each row execute function public.fn_auditoria_trigger();
  end if;
end $$;

-- Guarda el repaso de un proveedor: sustituye sus direcciones por las que se mandan y apunta el estado.
-- p_correos: [{correo, uso, contacto}]
create or replace function public.fn_proveedor_correo_guardar(p_proveedor text, p_correos jsonb, p_estado text, p_notas text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare c jsonb; v_correo text; v_uso text;
begin
  if not fn_proveedor_correo_puede_editar() then
    raise exception 'No tienes permiso para cambiar los correos de proveedores.' using errcode = '42501';
  end if;
  if not exists (select 1 from proveedor where codigo = p_proveedor) then raise exception 'No encuentro el proveedor %.', p_proveedor; end if;
  if p_estado not in ('hecho', 'sin_correo', 'no_compramos') then raise exception 'Estado de repaso no válido.'; end if;
  if jsonb_typeof(coalesce(p_correos, '[]')) <> 'array' then raise exception 'Lista de correos no válida.'; end if;
  if p_estado = 'hecho' and jsonb_array_length(coalesce(p_correos, '[]')) = 0 then
    raise exception 'Para darlo por repasado pon al menos un correo, o márcalo «Sin correo».';
  end if;

  delete from proveedor_correo pc where pc.proveedor_codigo = p_proveedor
    and lower(pc.correo) not in (select lower(btrim(x->>'correo')) from jsonb_array_elements(coalesce(p_correos, '[]')) x);
  for c in select * from jsonb_array_elements(coalesce(p_correos, '[]')) loop
    v_correo := lower(btrim(c->>'correo'));
    v_uso := coalesce(nullif(c->>'uso', ''), 'ambos');
    if v_correo !~* '^[^@[:space:];,<>]+@[^@[:space:];,<>]+\.[a-z]{2,}$' then raise exception 'El correo «%» no está bien escrito.', c->>'correo'; end if;
    insert into proveedor_correo (proveedor_codigo, correo, uso, contacto)
    values (p_proveedor, v_correo, v_uso, nullif(btrim(c->>'contacto'), ''))
    on conflict (proveedor_codigo, lower(correo)) do update
      set uso = excluded.uso, contacto = excluded.contacto, actualizado_en = now(), actualizado_por = auth.uid()
      where proveedor_correo.uso is distinct from excluded.uso or proveedor_correo.contacto is distinct from excluded.contacto;
  end loop;

  insert into proveedor_correo_repaso (proveedor_codigo, estado, notas)
  values (p_proveedor, p_estado, nullif(btrim(p_notas), ''))
  on conflict (proveedor_codigo) do update
    set estado = excluded.estado, notas = excluded.notas, repasado_en = now(), repasado_por = fn_empleado_actual();
end $$;

-- Vuelve a dejar un proveedor como pendiente de repaso (no borra sus correos).
create or replace function public.fn_proveedor_correo_reabrir(p_proveedor text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not fn_proveedor_correo_puede_editar() then
    raise exception 'No tienes permiso para cambiar los correos de proveedores.' using errcode = '42501';
  end if;
  delete from proveedor_correo_repaso where proveedor_codigo = p_proveedor;
end $$;

-- Direcciones confirmadas para un uso ('pedidos' o 'devoluciones'), juntas con «; ». null si no hay.
create or replace function public.fn_proveedor_correo_para(p_proveedor text, p_uso text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
  select string_agg(pc.correo, '; ' order by pc.id)
    from proveedor_correo pc
   where fn_proveedor_correo_puede_ver()
     and pc.proveedor_codigo = p_proveedor
     and (pc.uso = 'ambos' or pc.uso = p_uso)
$$;

-- Lista de repaso: cada proveedor activo con sus correos confirmados, su estado y las sugerencias.
create or replace function public.fn_proveedor_correo_repaso_lista()
returns table (codigo text, nombre text, fecha_ultima_compra date, compra_reciente boolean, estado text, notas text,
               repasado_en timestamptz, repasado_por text, confirmados jsonb, sugerencias jsonb)
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_proveedor_correo_puede_ver() then
    raise exception 'No tienes permiso para ver los correos de proveedores.' using errcode = '42501';
  end if;
  return query
  with sug as (
    -- La ficha (puede tener varias direcciones o formato raro: se sacan todas las que parezcan un correo).
    select p.codigo, lower(m[1]) correo, 'ficha'::text origen, 1 veces
      from proveedor p, regexp_matches(coalesce(p.email, ''), '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})', 'g') m
    union all
    -- Lo que E-milio ha recibido de ese proveedor.
    select d.proveedor_codigo, lower(substring(d.remitente from '([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})')), 'emilio', count(*)::int
      from correo_proveedor_documento d
     where d.proveedor_codigo is not null and d.remitente ~ '@'
     group by 1, 2
    union all
    -- Reclamaciones de roturas ya enviadas.
    select r.proveedor_codigo, lower(btrim(x)), 'reclamacion', count(distinct cp.id)::int
      from rotura_expediente r join correo_pendiente cp on cp.id = r.reclamacion_correo_id
      cross join lateral regexp_split_to_table(coalesce(cp.para, ''), '[;,]') x
     where r.proveedor_codigo is not null and x ~ '@'
     group by 1, 2
  ),
  sug2 as (
    select s.codigo, s.correo, jsonb_agg(distinct s.origen) origenes, sum(s.veces)::int veces
      from sug s
     where s.correo is not null and s.correo !~* 'ofipapel'
     group by 1, 2
  )
  select p.codigo, p.nombre, p.fecha_ultima_compra,
         coalesce(p.fecha_ultima_compra >= current_date - 730, false)
           or exists (select 1 from pedido_proveedor pp where pp.proveedor_codigo = p.codigo and pp.fecha_hora >= now() - interval '2 years'),
         rp.estado, rp.notas, rp.repasado_en, fn_empleado_nombre_corto(rp.repasado_por),
         coalesce((select jsonb_agg(jsonb_build_object('correo', pc.correo, 'uso', pc.uso, 'contacto', pc.contacto) order by pc.id)
                     from proveedor_correo pc where pc.proveedor_codigo = p.codigo), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('correo', s.correo, 'origenes', s.origenes, 'veces', s.veces) order by s.veces desc, s.correo)
                     from sug2 s where s.codigo = p.codigo
                      and not exists (select 1 from proveedor_correo pc where pc.proveedor_codigo = p.codigo and lower(pc.correo) = s.correo)), '[]')
    from proveedor p
    left join proveedor_correo_repaso rp on rp.proveedor_codigo = p.codigo
   where p.activo;
end $$;

revoke execute on function public.fn_proveedor_correo_guardar(text, jsonb, text, text), public.fn_proveedor_correo_reabrir(text),
  public.fn_proveedor_correo_para(text, text), public.fn_proveedor_correo_repaso_lista() from public, anon;
grant execute on function public.fn_proveedor_correo_guardar(text, jsonb, text, text), public.fn_proveedor_correo_reabrir(text),
  public.fn_proveedor_correo_para(text, text), public.fn_proveedor_correo_repaso_lista() to authenticated;
