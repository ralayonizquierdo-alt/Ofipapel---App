-- Fotógrafo (Rober, 6/12/2026): la ficha del hub cuenta el orden completo de búsqueda (Icecat → Lens por SerpApi →
-- enlaces para buscar a mano) y la copia en WebP para la web nueva. Solo cambia textos.
update public.agente_funcion set texto = 'Busco la foto en tres pasos. 1) Icecat, por el código de barras del fabricante (catálogo gratuito: Canon, Epson, Brother, Kensington, Dymo…). 2) Si no está, Google Lens a través de SerpApi, y descargo la mejor foto yo solo. 3) Si tampoco sale, os dejo los enlaces de Lens y Google Imágenes para buscarla a mano.'
 where agente = 'fotografo' and clave = 'buscar';
update public.agente_funcion set texto = 'Reviso cada foto: que la marca sea la del artículo y que mida al menos 600 px. Las fotos nuevas que pasan la revisión las apruebo yo; las que sustituyen una foto que ya está en la web, siempre con vuestro clic, viendo la vieja y la nueva.'
 where agente = 'fotografo' and clave = 'revisar';
update public.agente_funcion set texto = 'Dejo la foto en la carpeta de imágenes del servidor como <código>.jpg, ya encuadrada, para que la vean GeminisWin, la web actual y la web nueva. Si sustituyo una, la vieja no se borra: la guardo como .anterior. Además hago una copia en formato WebP en otra carpeta, más ligera, para la web nueva y por si hace falta más adelante.'
 where agente = 'fotografo' and clave = 'escribir';
