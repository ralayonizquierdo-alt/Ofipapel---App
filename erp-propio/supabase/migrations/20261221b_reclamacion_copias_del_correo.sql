-- La reclamación va por defecto a los mismos destinatarios del correo que trajo el documento (Rober, 18/12/2026):
-- remitente + los que iban en Para/CC (copia_a, que rellena la Edge Function «correo-destinatarios» leyendo el buzón).
-- Si el documento no vino por correo de fuera, se propone a quién se reclamó la última vez.
alter table public.correo_proveedor_documento add column if not exists copia_a text[];

create or replace function public.fn_correo_propuesta_destinos(p_documento bigint)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v correo_proveedor_documento; v_nuestro text; r jsonb;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  select * into v from correo_proveedor_documento where id = p_documento;
  if v.id is null then return '[]'::jsonb; end if;
  select lower(split_part(btrim(valor #>> '{}'), '@', 2)) into v_nuestro from parametro where clave = 'roturas.correo_compras';
  with cand as (
    select 1 as orden, v.recibido_en as en, btrim(v.remitente) as correo, 'Quien mandó este documento' as origen where v.remitente is not null
    union all
    select 2, v.recibido_en, btrim(x), 'Iba en copia en ese correo' from unnest(coalesce(v.copia_a, '{}')) x
    union all
    select 3, c.creado_en, btrim(x), 'Última reclamación'
      from correo_proveedor_documento d join correo_pendiente c on c.id = d.reclamacion_correo,
           regexp_split_to_table(c.para, '\s*[;,]\s*') x
     where d.proveedor_codigo = v.proveedor_codigo and d.reclamacion_correo is not null
    union all
    select 4, d.recibido_en, btrim(d.remitente), 'Nos ha escrito antes'
      from correo_proveedor_documento d
     where d.proveedor_codigo = v.proveedor_codigo and d.remitente is not null and d.recibido_en > now() - interval '12 months'
    union all
    select 5, p.actualizado_en, p.correo, 'Correo repasado' from proveedor_correo p where p.proveedor_codigo = v.proveedor_codigo
    union all
    select 6, null, btrim(x), 'Ficha del proveedor' from proveedor p, regexp_split_to_table(coalesce(p.email, ''), '\s*[;,]\s*') x where p.codigo = v.proveedor_codigo
  ), limpio as (
    select distinct on (lower(correo)) lower(correo) as correo, origen, orden, en
      from cand
     where correo ~* '^[^@[:space:];,<>]+@[^@[:space:];,<>]+\.[a-z]{2,}$'
       and (coalesce(v_nuestro, '') = '' or lower(split_part(correo, '@', 2)) <> v_nuestro)
     order by lower(correo), orden, en desc nulls last
  ), top as (
    select *, min(orden) over () as primero from (select * from limpio order by orden, en desc nulls last limit 12) t
  )
  -- Por defecto: remitente y copias si el documento vino de fuera; si no, la primera dirección conocida.
  select coalesce(jsonb_agg(jsonb_build_object('correo', correo, 'origen', origen,
           'defecto', case when primero <= 2 then orden <= 2 else rn = 1 end) order by orden, en desc nulls last), '[]'::jsonb) into r
    from (select *, row_number() over (order by orden, en desc nulls last) rn from top) t;
  return r;
end $$;
revoke all on function public.fn_correo_propuesta_destinos(bigint) from public, anon;
grant execute on function public.fn_correo_propuesta_destinos(bigint) to authenticated;
