-- Integral / Mándatelo (50403) — Rober, 26/12/2026:
--  1) Sus artículos ya salen en ofipapel.net por el enlace con su web (código «C-» + referencia). Los nuestros NO suben
--     a la web, salvo los obsequios (familia 055050): «el resto no debería de subir».
--  2) El texto de características web de los obsequios se copia de NUESTRA web (el artículo «C-» de esa referencia),
--     que es idéntico al de Mándatelo. Solo lectura de ofipapel.net; nunca se entra en mandatelo.com.
alter table public.pedido_proveedor_linea_sin_alta drop constraint if exists pedido_proveedor_linea_sin_alta_web_observaciones_por_check;
alter table public.pedido_proveedor_linea_sin_alta add constraint pedido_proveedor_linea_sin_alta_web_observaciones_por_check
  check (web_observaciones_por in ('ia', 'manual', 'web'));

-- 1) «Sube a la web» solo si es obsequio: al crear la línea y cuando cambia la familia (en la línea o en la hoja de precios).
create or replace function public.fn_sin_alta_integral_web() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if exists (select 1 from pedido_proveedor p where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero
                and fn_compras_proveedor_sin_ia(p.proveedor_codigo)) then
    new.subir_web := coalesce(new.familia_codigo, '') = '055050';
  end if;
  return new;
end $$;
revoke all on function public.fn_sin_alta_integral_web() from public, anon, authenticated;
drop trigger if exists trg_sin_alta_integral_web on public.pedido_proveedor_linea_sin_alta;
create trigger trg_sin_alta_integral_web before insert or update of familia_codigo on public.pedido_proveedor_linea_sin_alta
  for each row execute function public.fn_sin_alta_integral_web();

create or replace function public.fn_precio_venta_integral_web() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.tipo = 'nuevo' and new.familia_codigo is distinct from old.familia_codigo and exists (
       select 1 from pedido_proveedor p where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero
          and fn_compras_proveedor_sin_ia(p.proveedor_codigo)) then
    update pedido_proveedor_linea_sin_alta s set familia_codigo = new.familia_codigo
     where s.tienda_terminal_codigo = new.tienda_terminal_codigo and s.numero = new.numero
       and fn_ref_normal(s.referencia) = fn_ref_normal(new.referencia) and s.familia_codigo is distinct from new.familia_codigo;
  end if;
  return new;
end $$;
revoke all on function public.fn_precio_venta_integral_web() from public, anon, authenticated;
drop trigger if exists trg_precio_venta_integral_web on public.pedido_proveedor_precio_venta;
create trigger trg_precio_venta_integral_web after update of familia_codigo on public.pedido_proveedor_precio_venta
  for each row execute function public.fn_precio_venta_integral_web();

-- 2) Texto web desde nuestra web. pg_net es asíncrono: se pide y, un minuto después, se recoge.
create table if not exists public.compra_web_texto_peticion (
  id bigint generated always as identity primary key,
  tienda_terminal_codigo text not null, numero bigint not null, linea integer not null,
  sku text not null, peticion_id bigint not null,
  estado text not null default 'pedido' check (estado in ('pedido', 'hecho', 'sin_texto', 'fallo')),
  creado_en timestamptz not null default now(), resuelto_en timestamptz
);
alter table public.compra_web_texto_peticion enable row level security;
revoke all on public.compra_web_texto_peticion from anon, authenticated;

create or replace function public.fn_html_a_texto(p text) returns text language plpgsql immutable as $$
declare t text := coalesce(p, ''); m text[];
begin
  t := regexp_replace(t, '</(p|li|h[1-6]|div|tr)>|<br\s*/?>', E'\n', 'gi');
  t := regexp_replace(t, '<[^>]+>', '', 'g');
  t := replace(replace(replace(replace(replace(t, '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>');
  loop
    m := regexp_match(t, '&#(\d{2,6});');
    exit when m is null;
    t := replace(t, '&#' || m[1] || ';', chr(m[1]::int));
  end loop;
  t := regexp_replace(t, '[ \t]+', ' ', 'g');
  t := regexp_replace(t, '\s*\n\s*', E'\n', 'g');
  return nullif(btrim(t, E' \n'), '');
end $$;

create or replace function public.fn_sin_alta_texto_web_pedir() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare v_sku text;
begin
  if new.subir_web and new.web_observaciones_por is distinct from 'manual' and new.web_observaciones_por is distinct from 'web'
     and nullif(btrim(coalesce(new.referencia, '')), '') is not null
     and exists (select 1 from pedido_proveedor p where p.tienda_terminal_codigo = new.tienda_terminal_codigo and p.numero = new.numero
                   and fn_compras_proveedor_sin_ia(p.proveedor_codigo))
     and not exists (select 1 from compra_web_texto_peticion q where q.tienda_terminal_codigo = new.tienda_terminal_codigo
                       and q.numero = new.numero and q.linea = new.linea and q.creado_en > now() - interval '1 hour') then
    v_sku := 'C-' || regexp_replace(btrim(new.referencia), '^(C-|RE-)', '', 'i');
    if v_sku ~ '^[A-Za-z0-9._-]+$' then
      insert into compra_web_texto_peticion (tienda_terminal_codigo, numero, linea, sku, peticion_id)
      values (new.tienda_terminal_codigo, new.numero, new.linea, v_sku,
              net.http_get(url := 'https://ofipapel.net/wp-json/wc/store/v1/products?sku=' || v_sku,
                           headers := '{"User-Agent":"Mozilla/5.0 (Ofipapel ERP)"}'::jsonb, timeout_milliseconds := 30000));
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_sin_alta_texto_web_pedir() from public, anon, authenticated;
drop trigger if exists trg_sin_alta_texto_web_pedir on public.pedido_proveedor_linea_sin_alta;
create trigger trg_sin_alta_texto_web_pedir after insert or update of subir_web on public.pedido_proveedor_linea_sin_alta
  for each row execute function public.fn_sin_alta_texto_web_pedir();

create or replace function public.fn_compras_texto_web_recoger() returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare q record; r record; v_txt text; v_n int := 0;
begin
  for q in select * from compra_web_texto_peticion where estado = 'pedido' order by id limit 50 loop
    select * into r from net._http_response where id = q.peticion_id;
    if not found then
      if q.creado_en < now() - interval '30 minutes' then
        update compra_web_texto_peticion set estado = 'fallo', resuelto_en = now() where id = q.id;
      end if;
      continue;
    end if;
    v_txt := null;
    begin
      if r.status_code = 200 and left(ltrim(r.content), 1) = '[' then
        select fn_html_a_texto(coalesce(nullif(e->>'description', ''), e->>'short_description')) into v_txt
          from jsonb_array_elements(r.content::jsonb) e where e->>'sku' = q.sku limit 1;
      end if;
    exception when others then v_txt := null;
    end;
    if v_txt is null then
      update compra_web_texto_peticion set estado = case when r.status_code = 200 then 'sin_texto' else 'fallo' end, resuelto_en = now() where id = q.id;
    else
      update pedido_proveedor_linea_sin_alta
         set web_observaciones = left(v_txt, 2000), web_observaciones_por = 'web'
       where tienda_terminal_codigo = q.tienda_terminal_codigo and numero = q.numero and linea = q.linea
         and web_observaciones_por is distinct from 'manual';
      update compra_web_texto_peticion set estado = 'hecho', resuelto_en = now() where id = q.id;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.fn_compras_texto_web_recoger() from public, anon, authenticated;

select cron.unschedule('erp_texto_web_recoger') where exists (select 1 from cron.job where jobname = 'erp_texto_web_recoger');
select cron.schedule('erp_texto_web_recoger', '* * * * *',
  $c$select public.fn_compras_texto_web_recoger() where exists (select 1 from public.compra_web_texto_peticion where estado = 'pedido')$c$);
