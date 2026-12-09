# SEO y GEO de Ofipapel: aparecer en Google y en las recomendaciones de las IAs

Revisión del 9/12/2026 sobre ofipapel.net, solo leyendo la web pública. El ERP y los agentes no escriben en ofipapel.net:
los cambios técnicos los aplica quien administra la web, y los de Google, Bing y directorios los hace Rober.

## Cómo está hoy

| Punto | Estado |
|---|---|
| Robots de las IAs (ChatGPT, Claude, Perplexity, Gemini) | Entran (responde 200) |
| robots.txt | **Error**: «Disallow: / *?» con un espacio. Algunos robots lo leen como «Disallow: /», es decir, toda la web cerrada |
| llms.txt (resumen de la empresa para las IAs) | No existe (404) |
| Datos de las tiendas para Google y las IAs (LocalBusiness) | No hay. Solo «Organization» genérica de Yoast: sin direcciones, horarios ni teléfonos de las 3 tiendas |
| Ficha de producto (Product + Offer + marca) | Sí, la pone Yoast. Falta el código de barras (GTIN/EAN) |
| Peso de las páginas | Portada 2 MB de HTML y ficha de producto 1 MB. Muy pesadas: los robots pueden cortar la lectura |
| Sitemaps | Sí (sitemap_index.xml, 20+ de productos) |

## Qué hacer, por orden de impacto

### 1. Quien administra la web (1-2 horas)
1. Sustituir el robots.txt por `robots.txt` de esta carpeta.
2. Subir `llms.txt` a la raíz (https://ofipapel.net/llms.txt).
3. Pegar `schema-tiendas.html` en la cabecera de la portada y de la página de contacto. Hay que cambiar 2 marcas «PONER-AQUÍ»: la URL del logo y los enlaces a Google, Facebook e Instagram.
4. Comprobar que la protección antirrobots del hosting no bloquea a Googlebot, Bingbot, OAI-SearchBot, PerplexityBot ni ClaudeBot. Ya bloqueó al bot de WhatsApp: ver WHATSAPP_SETUP.md.
5. Yoast WooCommerce: rellenar el GTIN con el EAN de cada producto, que está en GeminisWin.
6. Aligerar la web: caché de página y quitar los scripts que no se usan. El objetivo es menos de 300 KB de HTML.

### 2. Rober, fuera de la web (lo que más pesa para las IAs locales)
1. **Google Business Profile**: una ficha por tienda (3), completa: categorías «Papelería» y «Tienda de material de oficina», horarios, fotos, productos y servicios (reprografía, sellos, placas VV).
2. **Bing Places + Bing Webmaster Tools**: ChatGPT y Copilot buscan con Bing. Dar de alta la web y el sitemap.
3. **Reseñas**: pedirlas siempre. El bot de WhatsApp puede mandar el enlace de reseña al cerrar un pedido. Hace falta el enlace de reseña de cada ficha.
4. **Mismo nombre, dirección y teléfono en todas partes**: Apple Maps, Páginas Amarillas, Cylex, QDQ, Facebook e Instagram.

### 3. Contenido que las IAs citan (después)
- Páginas de preguntas con respuesta directa: «papelería en Los Cristianos», «material escolar en Tenerife Sur», «dónde imprimir en A3 en Los Cristianos», «placas de vivienda vacacional en Tenerife».
- **«Qué cartucho lleva mi impresora»**: ya tenemos el índice impresora → cartucho (data/consumibles-impresora.json, el que usa el bot). Publicado como páginas por modelo de impresora, es justo lo que la gente pregunta a las IAs.
