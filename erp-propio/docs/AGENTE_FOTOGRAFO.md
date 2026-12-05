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
6. El Fotógrafo lo empareja con la foto que esperaba: primero por EAN y, si no hay EAN, por proveedor y referencia.
   Si el emparejamiento no es seguro (dos candidatos, o ninguno), lo deja en «Fotos pendientes» para decidir.
7. El Sr. Puente (PC de Mónica) escribe la foto en la carpeta como **`<código>.jpg`**, ya encuadrada. Él es el único
   que está dentro de la red de la tienda. Desde ahí la ven GeminisWin y la web actual, y el espejo la sube a la
   web nueva.
8. Queda constancia de cada foto: de dónde salió, quién o qué la aprobó, con qué código se emparejó y cuándo se
   escribió. Sirve por si algún día preguntan por los derechos de una foto.

## Permisos

- **Sr. Puente, escribir en la carpeta de imágenes del servidor**: autorizado por Rober el 5/12/2026, solo para
  esto. Solo **añade ficheros nuevos**: si ya existe uno con ese nombre, no lo pisa y avisa. No borra ni cambia
  nada más.
- **Claves de Icecat**: solo como secreto del servidor (Supabase → Edge Functions → Secrets), nunca en el
  repositorio, las notas ni el chat.
- Tabla de propuestas con RLS desde el primer día y auditoría, como toda tabla de negocio.

## Pendiente de aclarar antes de construir

- ~~Cómo encuentra GeminisWin la foto~~: **por el código del artículo** (`<código>.jpg`). Lo confirmó Rober el
  5/12/2026.
- Que el Excel de compra del ERP lleve el EAN y la referencia del proveedor de cada artículo nuevo, y que GeminisWin
  los guarde al importarlo. Sin eso no se puede emparejar la foto con el código.
- **Icecat**: qué tipo de cuenta es (Open Icecat gratuita o completa). Según eso, la clave es una u otra.

## Fases

1. Pantalla «Fotos pendientes» y tabla de propuestas.
2. Fotógrafo con Icecat y revisión con IA.
3. Sr. Puente escribiendo las aprobadas en la carpeta.
4. Corenet, cuando el grupo de compras lo permita.

## Estado

- 5/12/2026: diseño acordado con Rober. Sin construir.
