-- Rober, 19/12/2026: quien hace el catálogo o la oferta tiene que poder cambiar el título, la llamada a la acción,
-- la fecha de caducidad y el precio de oferta de cada artículo.
alter table public.oferta_demanda add column if not exists llamada text;
alter table public.catalogo_impreso add column if not exists llamada text;
alter table public.catalogo_impreso add column if not exists valida_hasta date;
alter table public.catalogo_impreso_linea add column if not exists precio_oferta numeric(12, 2) check (precio_oferta is null or precio_oferta > 0);

-- Precio de oferta de una línea del catálogo (vacío = se quita y vuelve a salir el del Excel).
-- Al subir el Excel del año siguiente las líneas se rehacen y los precios de oferta se pierden: es lo que toca.
create or replace function public.fn_catalogo_precio_oferta(p_id bigint, p_orden integer, p_precio numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or not fn_puede('/catalogos-impresos') then raise exception 'Sin permiso para los catálogos impresos.' using errcode = '42501'; end if;
  if p_precio is not null and p_precio <= 0 then raise exception 'El precio de oferta tiene que ser mayor que cero. Déjalo vacío para quitarlo.' using errcode = '22023'; end if;
  update catalogo_impreso_linea set precio_oferta = round(p_precio, 2) where catalogo_id = p_id and orden = p_orden;
  if not found then raise exception 'Esa línea ya no está en el catálogo. Vuelve a abrirlo.' using errcode = '22023'; end if;
  update catalogo_impreso set actualizado_en = now() where id = p_id;
end $$;
revoke all on function public.fn_catalogo_precio_oferta(bigint, integer, numeric) from public, anon;
grant execute on function public.fn_catalogo_precio_oferta(bigint, integer, numeric) to authenticated;

-- Las secciones ya no salen de la familia (quedaban mezcladas): salen del orden del propio Excel, en la pantalla.
create or replace function public.fn_catalogo_datos(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not fn_puede('/catalogos-impresos') then raise exception 'Sin permiso para los catálogos impresos.' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'orden', l.orden, 'codigo', l.codigo, 'precio', l.precio, 'precio_oferta', l.precio_oferta,
      'nombre', coalesce(nullif(btrim(a.descripcion), ''), l.descripcion),
      'encontrado', a.codigo_interno is not null,
      'de_baja', a.fecha_baja is not null,
      'imagen', nullif(a.imagen_url, '')
    ) order by l.orden)
    from catalogo_impreso_linea l
    left join articulo a on a.codigo_interno = l.articulo_codigo
    where l.catalogo_id = p_id), '[]'::jsonb);
end $$;

-- Portada propia del catálogo (una imagen A4 que sube gerencia). Vacía = la portada verde que hace el ERP.
alter table public.catalogo_impreso add column if not exists portada_url text;
