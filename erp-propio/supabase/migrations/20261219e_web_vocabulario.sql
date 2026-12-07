-- Buscador de la web: las palabras del catálogo publicado, guardadas para el corrector (20261219d tardaba ~4 s
-- porque las sacaba de las 8.000 fichas en cada búsqueda con faltas). Se rehace cada noche (pg_cron) y se puede
-- rehacer a mano con select fn_web_vocabulario_rehacer();
-- Solo palabras de nombres, familias y marcas de artículos ya publicados: nada que no se vea ya en la web.

create table if not exists public.web_vocabulario (
  palabra text primary key,
  veces int not null
);
comment on table public.web_vocabulario is 'Palabras de los artículos publicados en la web (nombre, familia, marca) y cuántas veces salen. La usa el corrector del buscador. Se rehace cada noche.';
alter table public.web_vocabulario enable row level security;
-- Sin políticas: solo la leen las funciones del buscador (security definer).
revoke all on public.web_vocabulario from anon, authenticated;

create or replace function public.fn_web_vocabulario_rehacer()
returns int language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  delete from web_vocabulario;
  insert into web_vocabulario (palabra, veces)
  select w, count(*)
  from v_web_articulo_publico v,
       regexp_split_to_table(web_norm(v.nombre || ' ' || coalesce(v.familia_nombre, '') || ' ' || coalesce(v.marca, '')), '[^a-z0-9]+') w
  where length(w) >= 3 and w !~ '^[0-9]+$'
  group by w;
  get diagnostics n = row_count;
  return n;
end $function$;
revoke all on function public.fn_web_vocabulario_rehacer() from public, anon, authenticated;

create or replace function public.web_busca_corregir(p_pal text[])
returns text[] language sql stable set search_path to 'public', 'extensions' as $function$
  select coalesce(array_agg(coalesce(m.palabra, t) order by o), '{}')
  from unnest(p_pal) with ordinality u(t, o)
  left join lateral (
    select voc.palabra from web_vocabulario voc
    where t !~ '[0-9]' and length(t) >= 3
      and not exists (select 1 from web_vocabulario v2 where starts_with(v2.palabra, web_busca_raiz(t)))
      and abs(length(voc.palabra) - length(t)) <= 2
      and levenshtein(t, voc.palabra) <= case when length(t) <= 5 then 1 else 2 end
    order by levenshtein(t, voc.palabra), voc.veces desc, voc.palabra
    limit 1
  ) m on true
$function$;

select fn_web_vocabulario_rehacer();

select cron.unschedule(jobid) from cron.job where jobname = 'web_vocabulario';
select cron.schedule('web_vocabulario', '17 3 * * *', 'select public.fn_web_vocabulario_rehacer()');
