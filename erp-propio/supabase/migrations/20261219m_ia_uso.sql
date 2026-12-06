-- Cuánto gasta cada agente de IA del ERP (Rober, 6/12/2026: «haz el 1»). La consola de Anthropic solo separa por clave
-- y por modelo, y todos los agentes del ERP comparten la misma clave y casi todos el mismo modelo: no había forma de
-- saber si el gasto es de NEXA, de E-milio o del Fotógrafo. Cada llamada a la IA apunta aquí sus tokens.
-- Solo números: nada del contenido de la conversación ni datos de clientes.

create table if not exists public.ia_uso (
  id bigint generated always as identity primary key,
  creado_en timestamptz not null default now(),
  agente text not null,
  modelo text not null,
  entrada int not null default 0,          -- tokens de entrada cobrados a precio normal
  salida int not null default 0,           -- tokens de salida (incluye el razonamiento)
  cache_lectura int not null default 0,    -- tokens releídos de la caché (se cobran ~10 %)
  cache_escritura int not null default 0,  -- tokens guardados en caché (se cobran ~125 %)
  usuario_id uuid
);
create index if not exists ia_uso_agente_fecha on public.ia_uso (agente, creado_en);
alter table public.ia_uso enable row level security;
-- Sin políticas: nadie lo lee ni lo escribe directamente desde la web; se apunta con fn_ia_uso_apuntar.

create or replace function public.fn_ia_uso_apuntar(p_agente text, p_modelo text, p_uso jsonb)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare
  n_in int := least(greatest(coalesce((p_uso ->> 'input_tokens')::int, 0), 0), 5000000);
  n_out int := least(greatest(coalesce((p_uso ->> 'output_tokens')::int, 0), 0), 5000000);
  n_cr int := least(greatest(coalesce((p_uso ->> 'cache_read_input_tokens')::int, 0), 0), 5000000);
  n_cw int := least(greatest(coalesce((p_uso ->> 'cache_creation_input_tokens')::int, 0), 0), 5000000);
begin
  if p_agente is null or p_agente !~ '^[a-z0-9_-]{2,40}$' then return; end if;
  insert into ia_uso (agente, modelo, entrada, salida, cache_lectura, cache_escritura, usuario_id)
  values (p_agente, left(coalesce(p_modelo, '?'), 60), n_in, n_out, n_cr, n_cw, auth.uid());
end $function$;
revoke all on function public.fn_ia_uso_apuntar(text, text, jsonb) from public, anon;
grant execute on function public.fn_ia_uso_apuntar(text, text, jsonb) to authenticated, service_role;

-- Resumen por día y agente (para consultarlo desde SQL o NEXA).
create or replace view public.v_ia_uso_dia with (security_invoker = true) as
select date_trunc('day', creado_en)::date dia, agente, modelo, count(*) llamadas,
       sum(entrada) entrada, sum(salida) salida, sum(cache_lectura) cache_lectura, sum(cache_escritura) cache_escritura
from public.ia_uso group by 1, 2, 3;
revoke all on public.v_ia_uso_dia from anon, authenticated;
