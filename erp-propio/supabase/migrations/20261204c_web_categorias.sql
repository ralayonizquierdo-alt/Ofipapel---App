-- Web nueva: CATEGORÍAS reales (4/12/2026). Las de la plantilla eran de la maqueta y buscaban texto, así que
-- salían vacías. Las familias de GeminisWin ya forman un árbol por el principio del código:
--   nivel1 (65 Clasificación y archivo) → nivel2 (6501 Archivadores) → familia (650102), que es la de los artículos.
-- web_publica_categorias() da ese árbol con solo lo que tiene artículos publicados (lectura pública, sin precios
-- de coste ni nada interno). web_publica_catalogo acepta ahora varias familias separadas por comas en p_familia
-- (subcategorías que se llaman igual se juntan en una).

create or replace function public.web_nombre_bonito(t text) returns text
language sql immutable set search_path = pg_catalog, public as $$
  -- «ARCHIVADORES» o «BLOCS y CUADERNOS» → «Archivadores», «Blocs y cuadernos» (si casi todo va en mayúsculas);
  -- lo que ya viene escrito normal se deja. ACTIU es marca y se queda en mayúsculas.
  select case when t is null or btrim(t) = '' then null
              when length(regexp_replace(t, '[^A-ZÁÉÍÓÚÑÜ]', '', 'g')) * 10 >= length(regexp_replace(t, '[^A-Za-zÁÉÍÓÚÑÜáéíóúñü]', '', 'g')) * 6
                then regexp_replace(upper(left(btrim(t), 1)) || lower(substr(btrim(t), 2)), '\mactiu\M', 'ACTIU', 'gi')
              else btrim(t) end
$$;

create or replace function public.web_publica_categorias() returns jsonb
language sql stable security definer set search_path = public as $$
  with arts as (
    select v.familia, count(*) n from v_web_articulo_publico v where v.familia is not null group by v.familia
  ), fam as (
    select f.nivel1, f.nivel2, a.n from arts a join familia f on f.codigo = a.familia
  ), n1 as (
    select f.codigo, web_nombre_bonito(coalesce(nullif(f.web_descripcion, ''), f.descripcion)) nombre
    from familia f where f.codigo = f.nivel1 and coalesce(f.web_publicada, false)
  ), n2 as (
    select fam.nivel1, web_nombre_bonito(coalesce(nullif(g.web_descripcion, ''), g.descripcion, fam.nivel2)) nombre,
           string_agg(distinct fam.nivel2, ',' order by fam.nivel2) codigos, sum(fam.n)::int total
    from fam left join familia g on g.codigo = fam.nivel2
    group by fam.nivel1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object('c', n1.codigo, 'n', n1.nombre, 't', t.total, 's', t.subs) order by n1.nombre), '[]'::jsonb)
  from n1
  join lateral (
    select sum(n2.total)::int total,
           jsonb_agg(jsonb_build_object('c', n2.codigos, 'n', n2.nombre, 't', n2.total) order by n2.nombre) subs
    from n2 where n2.nivel1 = n1.codigo
  ) t on t.total > 0
  where n1.nombre !~ '^[<\-_*]'
$$;

revoke all on function public.web_publica_categorias() from public;
grant execute on function public.web_publica_categorias() to anon, authenticated;

-- p_familia: una o varias familias (prefijos) separadas por comas.
do $$
declare d text; viejo text := 'where (p_familia is null or starts_with(v.familia, p_familia))';
begin
  d := pg_get_functiondef('public.web_publica_catalogo(text,text,text,text,integer,integer,boolean)'::regprocedure);
  if position(viejo in d) = 0 then raise exception 'web_publica_catalogo ha cambiado: revisar a mano'; end if;
  d := replace(d, viejo, 'where (p_familia is null or exists (select 1 from unnest(string_to_array(left(p_familia, 400), '','')) pf where pf <> '''' and starts_with(v.familia, btrim(pf))))');
  execute d;
end $$;
