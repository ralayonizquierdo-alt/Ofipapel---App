-- Memoria de correos al reclamar una propuesta (Rober, 18/12/2026: «siempre sale la dirección que está en la ficha del
-- proveedor. Pero debería de tener alguna memoria… que luego me proponga enviar al mismo email»).
-- fn_correo_propuesta_destinos(documento): las direcciones que se proponen, por orden:
--   1) a quién se mandó la última reclamación a ese proveedor, 2) quién mandó este documento, 3) otros remitentes
--   recientes de ese proveedor, 4) correos repasados (Correos de proveedores), 5) la ficha.
-- No se proponen direcciones de nuestro propio dominio (reenvíos internos).
create or replace function public.fn_correo_propuesta_destinos(p_documento bigint)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v correo_proveedor_documento; v_nuestro text; r jsonb;
begin
  if not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.' using errcode = '42501'; end if;
  select * into v from correo_proveedor_documento where id = p_documento;
  if v.id is null then return '[]'::jsonb; end if;
  select lower(split_part(btrim(valor #>> '{}'), '@', 2)) into v_nuestro from parametro where clave = 'roturas.correo_compras';
  with cand as (
    select 1 as orden, c.creado_en as en, btrim(x) as correo, 'Última reclamación' as origen
      from correo_proveedor_documento d join correo_pendiente c on c.id = d.reclamacion_correo,
           regexp_split_to_table(c.para, '\s*[;,]\s*') x
     where d.proveedor_codigo = v.proveedor_codigo and d.reclamacion_correo is not null
    union all
    select 2, v.recibido_en, btrim(v.remitente), 'Quien mandó este documento' where v.remitente is not null
    union all
    select 3, d.recibido_en, btrim(d.remitente), 'Nos ha escrito antes'
      from correo_proveedor_documento d
     where d.proveedor_codigo = v.proveedor_codigo and d.remitente is not null and d.recibido_en > now() - interval '12 months'
    union all
    select 4, p.actualizado_en, p.correo, 'Correo repasado' from proveedor_correo p where p.proveedor_codigo = v.proveedor_codigo
    union all
    select 5, null, btrim(x), 'Ficha del proveedor' from proveedor p, regexp_split_to_table(coalesce(p.email, ''), '\s*[;,]\s*') x where p.codigo = v.proveedor_codigo
  ), limpio as (
    select distinct on (lower(correo)) lower(correo) as correo, origen, orden, en
      from cand
     where correo ~* '^[^@[:space:];,<>]+@[^@[:space:];,<>]+\.[a-z]{2,}$'
       and (coalesce(v_nuestro, '') = '' or lower(split_part(correo, '@', 2)) <> v_nuestro)
     order by lower(correo), orden, en desc nulls last
  )
  select coalesce(jsonb_agg(jsonb_build_object('correo', correo, 'origen', origen, 'en', en) order by orden, en desc nulls last), '[]'::jsonb) into r
    from (select * from limpio order by orden, en desc nulls last limit 8) t;
  return r;
end $$;
revoke all on function public.fn_correo_propuesta_destinos(bigint) from public, anon;
grant execute on function public.fn_correo_propuesta_destinos(bigint) to authenticated;
