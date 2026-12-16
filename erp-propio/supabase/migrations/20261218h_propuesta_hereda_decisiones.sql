-- Una propuesta nueva del mismo pedido hereda lo ya decidido en la anterior (Rober, 16/12/2026).
-- Solo en las diferencias que vienen IGUALES (misma línea del pedido, misma cantidad, mismo precio): las que cambian
-- o son nuevas quedan «Sin decidir». Nunca pisa decisiones que el documento ya tenga.
create or replace function public.fn_correo_hereda_decisiones()
returns trigger
language plpgsql
set search_path to 'public', 'pg_temp'
as $$
declare
  ant record;
  k text;
  grupo text;
  n_linea text;
  viejo jsonb;
  nuevo jsonb;
  heredadas jsonb := '{}'::jsonb;
begin
  if new.comprobacion is null or new.pedido_numero is null or new.propuesta_aplicada_en is not null
     or coalesce(new.decisiones, '{}'::jsonb) <> '{}'::jsonb then
    return new;
  end if;
  select d.comprobacion, d.decisiones into ant
    from correo_proveedor_documento d
   where d.id is distinct from new.id
     and d.tipo = new.tipo
     and d.pedido_origen is not distinct from new.pedido_origen
     and d.pedido_tienda is not distinct from new.pedido_tienda
     and d.pedido_numero = new.pedido_numero
     and d.comprobacion is not null
     and coalesce(d.decisiones, '{}'::jsonb) <> '{}'::jsonb
   order by d.recibido_en desc nulls last, d.id desc
   limit 1;
  if not found then return new; end if;
  for k in select jsonb_object_keys(ant.decisiones) loop
    grupo := case split_part(k, ':', 1) when 'anadido' then 'anadidos' else split_part(k, ':', 1) end;
    n_linea := split_part(k, ':', 2);
    select e - 'descripcion' into viejo from jsonb_array_elements(coalesce(ant.comprobacion -> grupo, '[]'::jsonb)) e where e ->> 'n' = n_linea limit 1;
    select e - 'descripcion' into nuevo from jsonb_array_elements(coalesce(new.comprobacion -> grupo, '[]'::jsonb)) e where e ->> 'n' = n_linea limit 1;
    if viejo is not null and nuevo is not null and viejo = nuevo then
      heredadas := heredadas || jsonb_build_object(k, ant.decisiones -> k);
    end if;
  end loop;
  if heredadas <> '{}'::jsonb then new.decisiones := heredadas; end if;
  return new;
end $$;

revoke all on function public.fn_correo_hereda_decisiones() from public, anon, authenticated;

drop trigger if exists trg_correo_hereda_decisiones on public.correo_proveedor_documento;
create trigger trg_correo_hereda_decisiones
  before insert or update of comprobacion, pedido_numero on public.correo_proveedor_documento
  for each row execute function public.fn_correo_hereda_decisiones();
