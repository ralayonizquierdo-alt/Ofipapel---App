# El Fotógrafo, agente de fotos de artículos

Rober, 5/12/2026: un agente nuevo y especializado, en lugar de dar la tarea a uno de los que ya hay («casi prefiero
irse inventando un poquito los agentes… un poquito más especializado»). Nombre puesto por Rober: **Fotógrafo**.

## Qué hace

Cuando se da de alta un **artículo nuevo**, busca su foto y la deja en la carpeta de imágenes del servidor
(`\\Server-ofipapel\e\Imagenes`). **Nada más.** Desde esa carpeta la toman GeminisWin, la web actual y, a través del
espejo, la web nueva, que la recibe ya encuadrada. Así hay una sola carpeta y todos ven la misma foto.

- Solo artículos **nuevos y sin foto**. No sustituye fotos que ya existen: las malas que hay hoy se cambian a mano,
  con el Excel de Lens.
- No escribe en las tablas de GeminisWin ni toca nada más del servidor.

## Cómo funciona (previsto)

Rober, 5/12/2026: las compras se centralizan en el ERP. El ERP saca un Excel con los artículos nuevos, que se sube a
GeminisWin. **El código del artículo no existe hasta que se crea el pedido de compra en GeminisWin**, y GeminisWin
busca la foto **por el código** (`<código>.jpg` en la carpeta). Por eso el Fotógrafo trabaja en dos tiempos:

**Tiempo 1. En la compra, en el ERP, todavía sin código.**
1. Para cada artículo nuevo de la compra, busca la foto con lo que ya se sabe: EAN, proveedor y referencia del
   proveedor, y nombre. Las fuentes, por este orden:
   1. **Corenet**, la base de datos del grupo de compras, si llega a dar fotos. Pendiente: Luis lo habla con el grupo.
   2. **Icecat**, con la cuenta que ya tiene Ofipapel, por EAN o por marca y referencia del fabricante.
   3. **Buscadores de imágenes**, solo en webs de fabricantes y distribuidores, nunca en la competencia.
2. **Revisa** cada candidata con IA: que sea el mismo producto (marca, modelo y color), que tenga al menos 600 px y
   que el fondo sea blanco.
3. **Aprueba**:
   - Corenet o Icecat y pasa la revisión → se aprueba sola.
   - Buscadores → queda en la pantalla «Fotos pendientes» del ERP para aprobarla con un clic. Ahí también salen los
     enlaces a Lens y a Google Imágenes, por si no ha encontrado nada.
4. La foto aprobada queda **esperando código**, guardada con el EAN y con el proveedor y su referencia.

**Tiempo 2. Cuando GeminisWin da el código.**
5. Al crear el pedido en GeminisWin nace el artículo con su código. El espejo lo trae al ERP en unos minutos, con su
   EAN y su referencia de proveedor. Nadie tiene que dar el código a mano.
6. El Fotógrafo lo empareja con la foto que esperaba por **proveedor y referencia del proveedor**, que la importación
   lleva siempre (Rober, 5/12/2026), y por EAN cuando el proveedor lo da, que no siempre.
   Si el emparejamiento no es seguro (dos candidatos, o ninguno), lo deja en «Fotos pendientes» para decidir.
7. El propio Fotógrafo escribe la foto en la carpeta como **`<código>.jpg`**, ya encuadrada, con su «mano» en la
   tienda: un programa pequeño (`fotografo.py`) en el PC de Mónica, con clave propia, que solo hace eso. Desde ahí
   la ven GeminisWin y la web actual, y el espejo la sube a la web nueva.
8. Queda constancia de cada foto: de dónde salió, quién o qué la aprobó, con qué código se emparejó y cuándo se
   escribió. Sirve por si algún día preguntan por los derechos de una foto.

## Permisos

- **Un solo agente** (Rober, 5/12/2026: «¿no lo podría ser el fotógrafo todo?»): el Fotógrafo hace todo, con su
  parte en el ERP y su «mano» en el PC de Mónica. El Sr. Puente solo lo instala una vez y no interviene más.
- **Escribir en la carpeta de imágenes del servidor**: autorizado por Rober el 5/12/2026, solo para
  esto. Solo **añade ficheros nuevos**: si ya existe uno con ese nombre, no lo pisa y avisa. No borra ni cambia
  nada más.
- **Claves de Icecat**: solo como secreto del servidor (Supabase → Edge Functions → Secrets), nunca en el
  repositorio, las notas ni el chat.
- Tabla de propuestas con RLS desde el primer día y auditoría, como toda tabla de negocio.

## Pendiente de aclarar antes de construir

- ~~Cómo encuentra GeminisWin la foto~~: **por el código del artículo** (`<código>.jpg`). Lo confirmó Rober el
  5/12/2026.
- ~~Emparejar foto y código~~: la importación lleva siempre la referencia del proveedor, y el EAN cuando el proveedor
  lo da (Rober, 5/12/2026).
- **Icecat**: cuenta gratuita (Open Icecat). Solo trae las marcas del catálogo abierto, que son sobre todo de
  informática y consumibles (HP, Canon, Epson, Brother…). Busca por EAN o por marca y referencia del fabricante: sin
  EAN y con solo la referencia del proveedor, muchas veces no encontrará nada. Para eso están los buscadores y
  «Fotos pendientes».

## Fases

1. Pantalla «Fotos pendientes» y tabla de propuestas.
2. Fotógrafo con Icecat y revisión con IA.
3. La «mano» del Fotógrafo en el PC de Mónica escribiendo las aprobadas en la carpeta (el Sr. Puente la instala una vez).
4. Corenet, cuando el grupo de compras lo permita.

## Estado

- 5/12/2026: diseño acordado con Rober.
- 5/12/2026: **fase 1 hecha** (migración `20261205_agente_fotografo.sql`):
  - Agente `fotografo` dado de alta con sus funciones; sale «esperando conexión» hasta que tenga la clave de Icecat.
  - Tabla `foto_articulo_nuevo` (RLS, sin acceso anónimo, auditoría) y bucket privado `fotografo` para las candidatas.
  - Funciones `fn_fotografo_anadir`, `fn_fotografo_foto`, `fn_fotografo_decidir` y `fn_fotografo_emparejar` (cron
    `erp_fotografo_emparejar` cada 10 minutos). Empareja por proveedor (y fichas hermanas) + referencia; si no, por EAN;
    si hay varios candidatos, avisa y se elige a mano. Si el artículo ya tenía foto, queda «ya tenía» y no se toca.
  - Pantalla Gestor de Pedidos 2.0 → «Fotos de artículos nuevos» (`FotosNuevas.tsx`), con su Operativa.
  - Ficha del hub: rama `fotografo` en `fn_agente_resumen_publico`.
  - Pendiente: que el ERP añada solo los artículos nuevos al crear la compra (hoy se añaden a mano en la pantalla).
- 5/12/2026: **fase 2 hecha** (migración `20261206_fotografo_sustituir_icecat.sql` + Edge Function `fotografo`):
  - Icecat con la cuenta pública y gratuita `openIcecat-live` (sin clave). Busca por EAN de fabricante de
    `articulo_codigo_barras`; los `84000…` son internos de GeminisWin y se descartan. Solo descarga de `images.icecat.biz`.
  - Revisión automática: la marca de Icecat tiene que coincidir con la de GeminisWin y la foto medir ≥ 600 px.
  - Filas de tipo «sustituir»: las 232 fotos malas del Excel de Lens, cargadas. Llevan artículo y fichero
    (`101777.jpg` o `101777/foto2.jpg`). Una sustitución nunca se aprueba sola: la pantalla enseña «Ahora» y «Nueva».
  - Sondeo previo: de 213 artículos, 183 tienen EAN real y Icecat da foto de 84 (Canon, Epson, Brother, Kensington,
    Dymo). APLI, OKI, Staedtler, Maped, Edding, Faber-Castell, Pilot, Milan… solo están en el Icecat de pago.
  - EAN mal en GeminisWin (Icecat los da de Kingston): 125225 (SanDisk) y 132755 (Kensington).
  - El resto irá por Lens con SerpApi (plan gratuito, 250 búsquedas/mes) cuando esté el secreto `SERPAPI_KEY`.
  - Pendiente: fase 3, la «mano» que escribe las aprobadas en `\\Server-ofipapel\e\Imagenes` y renombra la vieja a
    `.anterior` (nunca borra).
- 6/12/2026 (Rober): orden de búsqueda acordado: 1) Icecat, 2) Google Lens por SerpApi con descarga automática,
  3) enlaces para buscar a mano. La «mano» (fase 3) hará además una copia WebP en otra carpeta para la web nueva.
  Textos de la ficha actualizados (migración `20261207_fotografo_textos_lens_webp.sql`).
- 6/12/2026: **el Fotógrafo trabaja solo** (Rober: «todo el proceso debe ser automático… si al final le faltan 4 o 5
  fotos, que ponga el enlace»). Migración `20261208_fotografo_automatico.sql` + Edge Function `fotografo` v3
  (verify_jwt = false, como correo-proveedores; sin sesión usa la clave de servicio, solo sobre filas pendientes, una vez
  cada una, con tope de SerpApi de 200 al mes). Cron `erp_fotografo_buscar` cada 10 minutos, 6 filas por pasada:
  Icecat → Google por SerpApi (Lens con la foto de ahora en las sustituciones, Google Imágenes por texto en las nuevas)
  → aviso con enlaces. La IA (Claude, `FOTOGRAFO_MODEL`) comprueba mismo producto y foto limpia; con ≥ 600 px se aprueba
  sola, si duda queda «para revisar». Fuera de la pantalla los botones «Buscar en Icecat». Primera pasada: 6 de 6 aprobadas.
  Las 41 fotos de galería no se buscan solas.
- 6/12/2026: migración `20261209_fotografo_compras_excel.sql` + Edge Function v4:
  - Los artículos nuevos le llegan solos: `fn_fotografo_recoger()` copia las líneas de `pedido_proveedor_linea_sin_alta`
    (últimos 60 días) a su lista, origen «compra»; la llama el cron antes de cada pasada.
  - El Excel para GeminisWin añade la hoja «INFORME» (antes «FOTOS») con el resumen de fotos de los artículos nuevos del pedido y su
    detalle (`fn_fotografo_estado_fotos`). Al principio el resumen iba también en la celda A1 de la hoja «fichero»; Rober
    (6/12/2026): «cualquier informe de fotos, en la hoja adicional», para no arriesgar la importación. Pendiente:
    comprobar una vez que GeminisWin importa bien un Excel con la segunda hoja.
  - «Buscar como» (`buscar_como`): texto que manda sobre la búsqueda (sin Icecat, Google Imágenes). Pendrive 132755:
    primero se dijo Kensington; Rober lo corrigió: es KINGSTON (en GeminisWin la marca está mal). El 125225 es SanDisk
    (doble punta). Migración `20261211_fotografo_pendrives.sql`.
- 6/12/2026 (Rober: «no debe activarse cada 10 minutos sino cuando detecte que se genera un pedido nuevo»): migración
  `20261210_fotografo_por_aviso.sql`. Trigger en `pedido_proveedor_linea_sin_alta` → recoge; trigger en
  `foto_articulo_nuevo` → `fn_fotografo_lanzar()` (pg_net, asíncrono). La Edge Function (v5) se vuelve a lanzar sola
  mientras quede trabajo y la tanda haya avanzado. Fuera el cron de 10 minutos; queda `erp_fotografo_noche` (03:17 UTC)
  como red de seguridad. `erp_fotografo_emparejar` sigue cada 10 minutos, pero solo si hay fotos aprobadas esperando
  código (depende del espejo de GeminisWin).
- 6/12/2026 (Rober: «si el fotógrafo falla Virgilio debe avisarnos y apuntarse en su ficha del hub»): migración
  `20261212_fotografo_virgilio_corenet.sql` + Edge Function v6. Cada tanda llama a `fn_fotografo_latido(p_error)`:
  si Google/SerpApi, la IA o guardar fotos fallan, queda en `agente.ultimo_error` (ficha del hub «con error»); una tanda
  buena lo borra. Virgilio avisa (tarea + correo) si el Fotógrafo tiene fallo apuntado o si tiene trabajo y lleva más
  de 1 h sin pasar. Ficha: función «corenet» añadida, desactivada.

### 6/12/2026 — NEXA manda al Fotógrafo (migración 20261213, Edge Function v7)
Rober: «Y NEXA es quien manda al Fotógrafo también». Como a E-milio y a Virgilio, con `fn_agente_ordenar` (NEXA propone, la persona dice «sí»; queda en `agente_orden` con auditoría):
- `pasar_ahora`: hace una tanda ya y sigue sola si queda trabajo.
- `buscar {"articulo"|"referencia", "como"}`: vuelve a buscar esa foto con ese texto (lo mismo que se hizo a mano con los pendrives). Va primera en la cola. Una foto que ya está en la carpeta no se toca.
- `pausar` / `reanudar`: ahora de verdad. Antes «pausar» lo marcaba parado pero los pedidos lo seguían despertando; ya no (`fn_fotografo_hay_trabajo` y `fn_fotografo_tomar` miran `agente.activo`).
- La Edge Function cierra la orden al acabar la tanda con lo que hizo («Tanda hecha: X buscadas, Y encontradas…»).

### 6/12/2026 — Fase 3: la «mano» (migración 20261214, Edge Function fotografo-mano, scripts/geminiswin/fotografo.py)
Rober autoriza que el Sr. Puente instale el programa y que se **sustituyan** las fotos anteriores sin renombrarlas
(cambia el permiso del 5/12, que era «solo añadir, no pisar»). Red de seguridad que no deja nada en la carpeta: la
foto vieja se sube antes al bucket privado `fotografo` (`<id>/anterior.<ext>`); si no se puede subir, no se sustituye.
Se identifica con la clave del puente que ya tiene el PC de Mónica (huella en `fn_reparto_gw_clave_ok`). Copia WebP en
`\\Server-ofipapel\e\Imagenes_webp`. Instrucciones de instalación en `scripts/geminiswin/README.md`.

### 6/12/2026 — Rechazar = buscar otra, una vez (migraciones 20261217 y 20261217b, Edge Function v8)
Rober: «sí, hazlo». Al rechazar una foto propuesta (móvil o escritorio), la fila vuelve a «sin foto», se apunta la
dirección rechazada (`rechazadas`, el Fotógrafo no la vuelve a traer) y se despierta al Fotógrafo. La que traiga
**nunca se aprueba sola** (`rechazos` > 0). Si también se rechaza → «Descartadas», con el aviso de buscarla a mano.
Mientras busca, Aceptar o Deshacer sobre la rechazada la recupera tal cual (`rechazo_anterior`); si ya ha traído otra,
avisa de recargar (la pantalla manda `p_ruta`, la foto que tenía delante). Descartar una ficha sin foto no cuenta
como rechazo. **Depende del cupo de Google (SerpApi, tope 200/mes):** con el cupo agotado, la segunda búsqueda solo
prueba Icecat y espera al mes siguiente.

Pantalla del móvil (Rober: «no debería dejarte ir atrás y entrar al ERP»): fuera el enlace «ERP», en su lugar
«Salir» (cierra la sesión), y cierre por inactividad como en el escritorio.

### 6/12/2026 — Marcas de agua (migración 20261218, Edge Function v9)
Rober: «no se pueden descargar imágenes con marca de agua». La IA responde ahora `marca_agua` aparte (estricta: logos o
textos de tiendas/webs superpuestos, aunque sean tenues; lo impreso en el envase no cuenta) y una foto con marca se
tira sin guardarla. Acción `marcas_agua`: repasa una vez cada foto ya elegida (`revision.marca_agua_revision`). Repaso
de las 186 escritas: 7 con posible marca (5 aprobadas a mano, 2 por el Fotógrafo); quedan con el aviso «Posible marca
de agua». Pendiente de decidir con Rober cómo cambiarlas.

### 6/12/2026 — Primero fabricante o distribuidor (Edge Function v10)
Rober: «primero tiene que agotar las posibilidades de distribuidor o fabricante y luego, si no queda otra, tirar de
Google, competencia o Amazon». Los resultados de Google se ordenan por la web: 0) ofipapel.net y la del fabricante
(la marca va en el dominio), 1) distribuidores y fabricantes de la lista `DISTRIBUIDORES` (ampliable), 2) el resto
(Amazon, eBay, tiendas). No se descarta ninguna por la web: solo se prueban antes las mejores. Icecat sigue primero.

### 27/12/2026 — Cambiar por NEXA una foto que ya está puesta (migración 20261227c)
Rober: «poder sustituir fotos de artículos a través de NEXA». Dos órdenes nuevas de `fn_agente_ordenar('fotografo', …)`:

- **`cambiar`** `{"articulo": "12345", "como": "texto opcional"}` — la foto de ahora está mal. Busca otra de cero:
  no usa la de ahora para buscar parecidas ni para comparar, no vuelve a coger la de la web actual y no repite
  ninguna foto que ese artículo haya tenido (`rechazadas`).
- **`copiar`** `{"articulo": "64008", "desde": "64007"}` — le pone la foto que tiene otro artículo.

En los dos casos la fila lleva `por_orden = true`: el Fotógrafo la trabaja aunque el artículo no esté en la web, va la
primera de la tanda y **nunca se aprueba sola** (`fn_fotografo_foto`). Queda «para revisar» en Fotos con «Ahora» y
«Nueva»; la carpeta de Imágenes no se toca hasta que una persona la acepta, y la anterior se guarda al escribir, como
siempre. `buscar` sigue siendo para las que aún no están en la carpeta. Lo que sabe NEXA de esto está en
`nexa_memoria` («FOTÓGRAFO, órdenes…»).
