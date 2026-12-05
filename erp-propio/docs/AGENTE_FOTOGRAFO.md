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

1. **Detecta** los artículos nuevos sin foto. Hoy los artículos entran desde GeminisWin por el espejo; mañana se darán
   de alta en el ERP. En los dos casos, el disparo es un artículo nuevo en `articulo` sin foto.
2. **Busca** la foto, por este orden:
   1. **Corenet**, la base de datos del grupo de compras, si llega a dar fotos. Pendiente: Luis lo habla con el grupo.
   2. **Icecat**, con la cuenta que ya tiene Ofipapel. Busca por EAN o por marca y referencia del fabricante.
   3. **Buscadores de imágenes**, solo en webs de fabricantes y distribuidores, nunca en la competencia.
3. **Revisa** cada candidata con IA: que sea el mismo producto (marca, modelo y color), que tenga al menos 600 px y
   que el fondo sea blanco.
4. **Aprueba**:
   - Corenet o Icecat y pasa la revisión → se aprueba sola.
   - Buscadores → queda en la pantalla «Fotos pendientes» del ERP para aprobarla con un clic. Ahí también salen los
     enlaces a Lens y a Google Imágenes, por si no ha encontrado nada.
5. **Guarda**: el Sr. Puente (PC de Mónica) recoge las aprobadas y las escribe en la carpeta, encuadradas y con el
   nombre que use GeminisWin. Él es el único que está dentro de la red de la tienda. El ERP no llega a esa carpeta
   desde internet.
6. **Deja constancia** de cada foto: de dónde salió, quién o qué la aprobó y cuándo se escribió. Sirve por si algún
   día preguntan por los derechos de una foto.

## Permisos

- **Sr. Puente, escribir en la carpeta de imágenes del servidor**: autorizado por Rober el 5/12/2026, solo para
  esto. Solo **añade ficheros nuevos**: si ya existe uno con ese nombre, no lo pisa y avisa. No borra ni cambia
  nada más.
- **Claves de Icecat**: solo como secreto del servidor (Supabase → Edge Functions → Secrets), nunca en el
  repositorio, las notas ni el chat.
- Tabla de propuestas con RLS desde el primer día y auditoría, como toda tabla de negocio.

## Pendiente de aclarar antes de construir

- **Cómo encuentra GeminisWin la foto de un artículo**: buscando un fichero con el nombre del código, o solo la que
  pone el campo IMAGEN de la ficha. Si es lo segundo, ese campo se rellena a mano al dar de alta el artículo, porque
  no escribimos en las tablas de GeminisWin. Preguntado a Gemma en la nota 344.
- **Icecat**: qué tipo de cuenta es (Open Icecat gratuita o completa). Según eso, la clave es una u otra.

## Fases

1. Pantalla «Fotos pendientes» y tabla de propuestas.
2. Fotógrafo con Icecat y revisión con IA.
3. Sr. Puente escribiendo las aprobadas en la carpeta.
4. Corenet, cuando el grupo de compras lo permita.

## Estado

- 5/12/2026: diseño acordado con Rober. Sin construir.
