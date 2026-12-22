-- 1) Familia sugerida para un sobrepedido cuya ficha está en una familia que no es de producto (052510 «Códigos de
--    Servicios»…). Regla de Rober (20/12/2026): cada sobrepedido lleva la familia del producto. Se propone la de los
--    artículos de descripción más parecida, solo si al menos 2 de los 5 más parecidos coinciden. Si no, nada: no se inventa.
create or replace function public.fn_compras_familia_sugerida(p_descripciones text[])
returns table (descripcion text, familia text, nombre text)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select d.t, g.familia_codigo, (select f.descripcion from familia f where f.codigo = g.familia_codigo)
    from unnest(p_descripciones) d(t)
    left join lateral (
      select c.familia_codigo
        from (select a.familia_codigo, similarity(a.descripcion, d.t) s
                from articulo a
               where fn_familia_fina(a.familia_codigo) and a.descripcion % d.t
               order by similarity(a.descripcion, d.t) desc limit 5) c
       group by c.familia_codigo having count(*) >= 2
       order by count(*) desc, max(c.s) desc limit 1) g on true
   where auth.uid() is null or fn_puede('/gestor-pedidos-proveedor')
$$;
revoke all on function public.fn_compras_familia_sugerida(text[]) from public, anon;
grant execute on function public.fn_compras_familia_sugerida(text[]) to authenticated;

-- 2) Fotos de artículos nuevos: la foto tiene que estar EN LA CARPETA DE IMÁGENES antes de liquidar el pedido en
--    GeminisWin; si no, el producto sube a la web sin imagen (Luis, 22/12/2026). Una foto aprobada pero aún sin copiar
--    a la carpeta ya no cuenta como lista.
create or replace function public.fn_fotografo_estado_fotos(p_proveedor text, p_refs text[])
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare r jsonb;
begin
  if auth.uid() is not null and not fn_puede('/gestor-pedidos-proveedor') then raise exception 'Sin permiso.'; end if;
  perform fn_fotografo_recoger();
  select coalesce(jsonb_agg(jsonb_build_object('ref', x.ref, 'estado', x.estado) order by x.ref), '[]'::jsonb) into r
    from (
      select distinct on (fn_ref_normal(q.ref)) q.ref,
             case
               when f.id is null then 'buscando'
               when f.estado in ('escrita', 'ya_tenia') then 'lista'
               when f.estado in ('aprobada', 'emparejada') then 'sin_copiar'
               when f.estado = 'descartada' then 'sin_foto'
               when f.estado = 'revisar' then 'revisar'
               when f.google_buscado_en is not null then 'falta'
               else 'buscando'
             end estado
        from unnest(p_refs) q(ref)
        left join foto_articulo_nuevo f on f.tipo = 'nuevo' and f.ref_normal = fn_ref_normal(q.ref)
             and f.proveedor_codigo in (select fn_proveedores_hermanos(p_proveedor))
       where fn_ref_normal(q.ref) is not null
       order by fn_ref_normal(q.ref), f.id) x;
  return r;
end $function$;
