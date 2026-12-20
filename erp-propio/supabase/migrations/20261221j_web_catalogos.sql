-- Web nueva: catálogos en PDF gestionados desde ERP → Web → Contenidos (Rober, 19/12/2026).
-- Bloque nuevo «catalogo» (nombre, etiqueta, portada y enlace al PDF) y el bucket «web» admite PDF (hasta 20 MB).
alter table public.web_bloque drop constraint if exists web_bloque_tipo_check;
alter table public.web_bloque add constraint web_bloque_tipo_check check (tipo = any (array['hero','banner','destacados','categorias','marcas','testimonio','faq','texto','cta','estadistica','novedades','catalogo']));
update storage.buckets set file_size_limit = 20971520,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/svg+xml','image/gif','application/pdf']
 where id = 'web';

-- Catálogos de partida: los cinco propios (el PDF va con la web, en /catalogos/) y los dos de DOS Office que ya enlazaba la plantilla.
insert into public.web_bloque (zona, tipo, orden, titulo, subtitulo, imagen_url, enlace_url, datos, publicado)
select 'portada', 'catalogo', v.orden, v.titulo, v.subtitulo, v.imagen, v.enlace, jsonb_build_object('etiqueta', v.etiqueta), true
from (values
  (10, 'Máquinas de oficina 2026', 'Ofipapel · Ofimática, equipamiento y consumibles', 'img/catalogo-maquinas-oficina-2026.webp', 'catalogos/catalogo-ofipapel-maquinas-oficina-2026.pdf', 'Oficina'),
  (15, 'Sillas de oficina 2026', 'Ofipapel · Gama Senior Cromad, de la básica a la ergonómica', 'img/catalogo-sillas-2026.webp', 'catalogos/catalogo-ofipapel-sillas-2026.pdf', 'Mobiliario'),
  (20, 'Equipamiento de hostelería 2026', 'Ofipapel · Cocina y sala, equipamiento profesional', 'img/catalogo-hosteleria-2026.webp', 'catalogos/catalogo-ofipapel-hosteleria-2026.pdf', 'Hostelería'),
  (30, 'Higiene y limpieza 2026', 'Ofipapel · Tarifa profesional de consumible y utillaje', 'img/catalogo-higiene-limpieza-2026.webp', 'catalogos/catalogo-ofipapel-higiene-limpieza-2026.pdf', 'Limpieza'),
  (35, 'Impresión gestionada Brother 2026', 'Ofipapel · Distribuidor oficial Brother en Canarias', 'img/catalogo-impresion-gestionada-2026.webp', 'catalogos/catalogo-ofipapel-impresion-gestionada-2026.pdf', 'Impresión'),
  (40, 'Catálogo General 2026', 'DOS Office Group · Edición 26 · General', 'img/imagen-66-2df9794d.webp', 'https://dosoffice.es/catalogos/catalogogeneral2026/mobile.html', 'Oficina'),
  (50, 'Catálogo Escolar 2026', 'DOS Office Group · Edición 26 · Escolar', 'img/imagen-67-d69fc41a.webp', 'https://dosoffice.es/catalogos/escolar2026/mobile.html', 'Escolar')
) v(orden, titulo, subtitulo, imagen, enlace, etiqueta)
where not exists (select 1 from public.web_bloque where tipo = 'catalogo');
