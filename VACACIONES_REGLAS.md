# Cuadrante de vacaciones — reglas aplicadas en el prototipo

Documento de referencia para revisar con el equipo. Recoge lo acordado hasta ahora sobre plantilla y
reglas, más una lista de posibles reglas adicionales a valorar. Los puntos marcados **[pendiente]** son
los que aún faltan por cerrar.

## 1. Empleados y unidades (plantilla real, 36 personas)

La plantilla ya no vive en el código: se edita desde la propia app (botón **👤 Empleados**), con una ficha
por persona (unidad, antigüedad, días, particularidades, activo/baja). Esto es importante porque la
plantilla cambia con el tiempo — dar de baja a alguien no borra su historial, solo lo oculta del cuadrante.

| Grupo | Unidad | Nº personas |
|---|---|---|
| Reparto | Repartidores | 9 |
| Comerciales | Comerciales (vendedores) | 7 |
| Dependientas | Ofipapel · Detalle | 5 |
| Oficina | Oficina | 3 |
| Dependientas | Aliz 1 | 3 |
| Dependientas | Aliz 2 | 2 |
| Dependientas | Ofipapel · Informática | 2 |
| Pedidos | Pedidos | 2 |
| Almacén | Almacén | 2 |
| Limpieza | Limpieza | 1 |
| **Total** | | **36** |

Los 5 apellidos que faltaban se han resuelto cruzando con el Excel real (hoja "Turno SABADOS"):
**Manu → Morales Álvarez, Manuel**; **Walter → Mendoza Acevedo, Walter**; **Fran → Herrera Martín,
Francisco Javier**; **Natalia → García Reina, Natalia**; **Jose → García Vargas, José Manuel**. Su
antigüedad sigue pendiente (no la heredan de quien sustituyen, son personas distintas).

Se dio de alta a **Ávila Ovando, Gladys Lastenia** (Limpieza), que aparecía en el Excel pero no en la
plantilla anterior.

Se dio de baja permanente a Infante Santana, María Carmen — ya no aparece en el listado. Los tres Alayón
de la tabla de antigüedad (Luis David, Roberto y Luis Melo) son gerencia/propiedad y no participan de este
cuadrante.

## 2. Fechas bloqueadas para todos (no se puede pedir vacaciones)

Aplican a toda la plantilla, se repiten cada año, y son editables por si cambian:

- **Vuelta al cole**: 1–30 de septiembre.
- **Campaña de Navidad**: 20 de diciembre – 6 de enero.

Regla dura: no se permite crear un periodo de vacaciones que incluya ningún día bloqueado.

## 3. Cobertura mínima por unidad

Cada unidad tiene un número máximo de personas que pueden estar de vacaciones **a la vez**:

- Valor por defecto: **máximo 1 persona fuera al mismo tiempo por unidad** (nadie debe coincidir de
  vacaciones con otro compañero del mismo puesto).
- Ese máximo puede cambiar según la época del año mediante excepciones por unidad y rango de fechas.
- Es un aviso, no un bloqueo duro: si se supera el máximo, la app avisa pero permite guardar igualmente
  (a veces será inevitable forzarlo, sobre todo en unidades pequeñas como Almacén o Aliz 2).
- **[pendiente]** Definir los rangos de fechas y el valor exacto por temporada para cada unidad.

## 4. Parejas que nunca pueden coincidir (regla dura, nueva)

Algunas personas se cubren mutuamente un puesto o una cartera de clientes, así que **nunca pueden estar de
vacaciones a la vez** — si lo intentas, la app lo bloquea directamente (no es un aviso, es un tope):

- **Natalia ↔ Dunia Delgado Valido** — fotocopiadora: siempre debe quedar una de las dos.
- **María Luz Gómez Rufiangel ↔ Roberto Correa Hernández** — se cubren mutuamente los clientes.
- **Haridian Fumero Benítez ↔ Javier Iguarán Martínez** — se cubren mutuamente los clientes.

### Pareja que sí debe coincidir (regla contraria, nueva)

Al contrario que las anteriores, hay una pareja que **siempre debe salir de vacaciones junta**:

- **Javier Iguarán Martínez ↔ Rosa María Brito Morales** — 💑 en el nombre de ambos en la cuadrícula, el
  listado de empleados y la hoja impresa.

Esta regla no bloquea nada (no impide guardar fechas distintas), pero:
- Al crear o editar un periodo para uno de los dos, si las fechas no coinciden con las que ya tiene su pareja
  la app muestra un aviso informativo (azul) recordándolo — no impide guardar.
- El **generador automático** intenta primero repetir para cada uno las fechas ya asignadas a su pareja antes
  de mirar sus preferencias propias o buscar hueco libre; si sobran días por asignar tras eso, sigue con el
  reparto habitual.
- Se ve también en el "Registro de reglas activas" del panel lateral, en su propio apartado ("Parejas que
  salen juntas 💑"), separado del de parejas incompatibles.

Además, tres comerciales están marcados como **"sin sustituto"** (nadie cubre su cartera si faltan):
**Felipe García Padrón**, **María Paz Rodríguez Deniz** y **Miguel Ramos Delgado**. De momento esto es solo
informativo (icono 🚫 en el nombre) — la protección real sigue siendo el límite de cobertura de
Comerciales (máx. 1 fuera a la vez), que ya evita que dos falten el mismo día.

## 5. Rotación de fechas solicitadas (ej. verano)

- Quien disfrutó de una fecha concreta el año anterior pasa a la cola para esa misma fecha este año, dando
  preferencia a quien no la tuvo. En empate, prioridad para quien tenga más antigüedad.
- Es una sugerencia de apoyo a la decisión (panel "Prioridad rotación"), no una asignación automática.
- El panel enseña, por persona, lo que tuvo el año del cuadrante y una propuesta para el siguiente, calculada
  con las mismas reglas que el generador pero sin guardar nada. La lista va por fechas, de enero a diciembre, y
  los nombres de quien tiene fechas fijas salen en rojo. La casilla "Marcar" se quitó (Luis, 03/11/2026).
- Las **fechas fijas** se colocan antes que nadie, en el generador y en la propuesta. Chincheta azul = fija ese
  año (`fixedByYear`, se guarda aparte por año porque la ficha solo sabe las de ahora); chincheta roja = fija en
  la propuesta. Si una fija no cumple las reglas ese año, sale en rojo «no cabe» para revisarla a mano.
- El generador evita repetir las fechas que la persona tuvo el año anterior, y generar o borrar un año ya no
  toca las vacaciones de los demás años.

## 6. Duración y días de vacaciones

- Habitualmente se reparten en periodos de **15 días**, varios a lo largo del año.
- Días totales por empleado: **30 días naturales** para todos (confirmado).
- **Regla dura sobre el día de la semana**: un periodo no puede **empezar ni terminar en sábado**. Terminar
  en domingo sí está permitido (así se reincorpora el lunes). Se aplica siempre — al crear, editar,
  arrastrar/estirar un periodo, y también en el generador automático.
- **Separación entre los periodos de una misma persona**: el generador automático intenta dejar al menos
  ~45 días entre dos periodos de la misma persona (no los deja pegados uno detrás de otro), aunque prioriza
  igualmente evitar coincidir con compañeros — en las pruebas la separación real ha sido de 43 a más de 300
  días según el hueco disponible. Es una preferencia del generador, no un bloqueo duro: si editas a mano dos
  periodos seguidos para la misma persona, la app lo sigue permitiendo.

## 7. Particularidades individuales (ficha por empleado)

- **Comodines** 🔁: **Sonia Cabrera Pérez** (asignada a Aliz 1) y **María Ángeles Afonso García** (asignada
  a Ofipapel · Detalle) son las dos personas que con más frecuencia cambian de tienda según necesidad del
  negocio. Se cuentan en su unidad de referencia; si hace falta que cuenten en más de una a la vez, hay que
  decidir cómo afecta eso al cálculo de cobertura.
- Cualquier otra particularidad (restricción médica, acuerdo previo, etc.) se añade directamente en el
  campo "Particularidades / notas" de la ficha de cada persona — ya no hace falta tocar código.
- **Vacaciones fijas cada año** 📌: **María Candelaria García Fumero** (Ofipapel · Informática) coge todos
  los años del **1 al 15 de julio** fijo; los otros 15 días son a convenir cada año. Se ha precargado en su
  ficha como "fecha preferida" marcada como **fija** (checkbox 📌 junto al campo de fechas preferidas): a
  diferencia de una preferencia normal, el generador automático nunca la desplaza ni un día — o entra exacta
  del 1 al 15 de julio, o se deja sin asignar y avisa en el informe para revisarlo a mano (una preferencia
  normal sí se puede correr unos días si hay conflicto). El resto de sus 15 días se reparten igual que a
  cualquier otra persona. Esta misma casilla "fecha fija" se puede usar para cualquier otro empleado que
  tenga una fecha de vacaciones invariable año tras año.

## 8. Reglas de texto y generador automático (nuevo)

Para no depender de que yo edite el código cada vez, ahora hay dos herramientas en el propio panel
**Reglas / Filtros**:

- **Reglas de texto**: un cuadro donde escribes una regla simple por línea y se aplica de verdad (no es
  solo una nota). Formatos reconocidos:
  - `BLOQUEO: 10/05-20/05 Feria` → añade un bloqueo de fechas.
  - `PAREJA: Nombre1 / Nombre2 - Motivo` → añade una pareja que no puede coincidir.
  - `COBERTURA: Unidad max 2` → cambia el máximo de esa unidad (o de una fecha concreta si añades un rango).
  - `DIAS: Nombre 30` → cambia los días de una persona.
  - Cualquier línea que no encaje en ese formato se guarda igualmente, pero solo como nota informativa (no
    se aplica), y se avisa de que no se ha reconocido.
- **Registro de reglas activas**: un resumen siempre actualizado (bloqueos, cobertura, parejas, comodines,
  sin sustituto) para poder comprobar de un vistazo que lo cargado es correcto antes de generar nada.
- **Generador automático**: crea un borrador de vacaciones para quien no tenga ya periodos asignados,
  usando la antigüedad, si tuvo esa época el año pasado, y las "fechas preferidas" que se guarden en la
  ficha de cada empleado (mismo formato `DD/MM-DD/MM`). Respeta todas las reglas duras (bloqueos, cobertura,
  parejas incompatibles) — si no encuentra hueco cerca de la fecha preferida, lo avisa para revisión manual
  en vez de forzarlo. Se puede lanzar para toda la plantilla o solo para la unidad seleccionada en el
  filtro. El resultado siempre queda editable a mano después, como cualquier otro periodo.

## 9. Festivos trabajados (nuevo)

Basado en la hoja "FESTIVOS LABORABLES" del Excel: en ciertos festivos nacionales/locales, Aliz-1 (a veces
las 3 tiendas) abre en horario reducido y necesita a 1-2 personas concretas trabajando.

- **Cada festivo trabajado suma automáticamente 1 día** a los días de vacaciones totales de quien lo
  trabaje ese año (compensación). Se ve reflejado al momento en el cuadrante, el resumen, la ficha y la
  hoja impresa (ej. "0/31 días" en vez de "0/30" si esa persona tiene un festivo asignado).
- Se han precargado las **7 fechas de 2026** que aparecían en la revisión más reciente del Excel (21/01/26):
  La Candelaria (2 feb), Carnaval (17 feb), Jueves Santo (2 abr), Día de Canarias (30 may), Fiesta de Arona
  (5 oct), Hispanidad (12 oct) e Inmaculada Concepción (8 dic) — **sin nadie asignado todavía**, porque el
  Excel tenía nombres ambiguos entre dos "Cande" distintas y preferí dejarlo en blanco antes que adivinar
  mal quién trabajó cada uno. Se asignan desde el botón **🎉 Festivos**.
- Navidad (24 dic) y Fin de Año (31 dic) no se han incluido como festivo "compensable" porque en el Excel
  son de "todos trabajan en horario reducido", no una asignación de 1-2 personas concretas — si querías que
  también compensen, dímelo y los añado.
- **Dónde va el día (Luis, 05/11/2026)**: los días por festivo trabajado se suman al 1.º y al 2.º turno, uno a cada
  uno, de enero a agosto; a partir de agosto, solo para quien no los haya podido disfrutar. El generador ya no crea
  tramos de un día por festivo, y el planning señala con una rayita roja el turno que lleva ese día.
- **Registro de compensaciones (nuevo)**: dentro del mismo panel de Festivos, cada festivo trabajado se
  puede marcar como **Compensado** o dejarlo en **Pendiente**, por cada persona que lo trabajó. Al marcarlo
  compensado se indica si se lo llevó como **día de vacaciones** o **día de permiso**, en qué fecha, y una
  nota opcional. Debajo de la lista de festivos hay un resumen ("Registro de compensaciones") con todo esto
  de un vistazo, para comprobar rápidamente qué festivos ya se han compensado, cuándo y cómo, y evitar dar
  el mismo día dos veces. Esto es solo un registro informativo — no bloquea nada ni cambia el total de días
  (ese +1 día ya se suma automáticamente en cuanto se asigna a la persona el festivo trabajado).

## 10. Turnos de sábado (nuevo, panel aparte)

Basado en la hoja "Turno SABADOS": una clasificación de apoyo (no un calendario semana a semana) para saber
quién cubre qué puesto los sábados.

- El panel es una **tabla/cuadrícula** (Empleado · Puesto a cubrir · Grupo A · Grupo B), agrupada por
  puesto igual que en el Excel original — marcar la casilla de un grupo desmarca automáticamente la del
  otro. Se abre desde el botón **🔄 Turnos sábado**.
- Recordatorio del Excel, incluido como nota en el propio panel: no se pueden cambiar turnos con quien
  encabeza cada tienda, y cualquier cambio de turno solo se admite por urgencia avisando con 15 días de
  antelación.
- Se han precargado las **29 asignaciones reales** de Grupo A/B y puesto que aparecían en el Excel
  (Reparto, Comercial, Ofipapel, Oficina, Aliz-1, Aliz-2, Almacén, Pedidos). Quedan sin asignar quienes no
  aparecían en esa hoja (algunos comerciales, Dunia, María Pedrido, Gladys de Limpieza) — rellénalo desde
  la app si también hacen turno de sábado.
- **Responsable de cada grupo** (Luis, 11/12/2026): David y Rober capitanean los grupos. Bajo «Grupo A» y
  «Grupo B» hay un desplegable (David / Rober) que se guarda en `state.sabadoCapitanes` {A, B} y sale en la
  hoja impresa, en WhatsApp y en la tarjeta del sábado de la pantalla principal.
- **Cuadrícula por tramos** (Luis, 11/12/2026): en el panel y en la hoja, cada bloque de filas entre
  espacios en blanco va en su propio cuadro con todas las líneas.
- **Quien no hace sábados no sale** (Luis, 11/12/2026): ni en el panel ni en la hoja impresa ni en
  WhatsApp. Quitarle el grupo en el panel pide confirmación y le saca de la lista; se vuelve a poner desde
  su ficha (Empleados → Turno de sábado).
- Tiene su propia vista previa/impresión/PDF/WhatsApp, igual que el cuadrante de vacaciones (ver más abajo
  en la guía de pantalla). **Nota sobre WhatsApp**: comparte solo un resumen en texto (nombre + grupo por
  puesto), no una imagen del documento — adjuntar la imagen o el PDF real requeriría una librería externa
  que no he podido verificar que funcione de forma fiable en este entorno, así que preferí la opción segura
  y sin dependencias.

## 11. Permisos (nuevo, enlazado con la cobertura)

Fechas puntuales de permiso, aparte de las vacaciones — se gestionan desde el botón **📋 Permisos**.

- Al conceder un permiso (empleado, fechas, motivo) queda guardado en un **registro** ordenado
  cronológicamente, con quién, unidad, fechas y motivo, y un botón para borrarlo.
- **Está enlazado con las reglas de cobertura**: un permiso cuenta exactamente igual que un periodo de
  vacaciones a la hora de calcular cuánta gente queda fuera de una unidad ese día. Esto significa que:
  - Al ir a conceder un permiso, si esas fechas ya están justas de gente en su unidad (por vacaciones u
    otros permisos), sale un aviso — no bloquea, pero avisa antes de confirmar.
  - Si esas fechas coinciden con un sábado y el empleado tiene turno de sábado asignado, también avisa para
    que se revise quién cubriría ese turno.
  - El **mapa de calor de cobertura** del calendario principal y el **generador automático** de vacaciones
    ya tienen en cuenta los permisos concedidos, así que no proponen fechas que dejarían una unidad
    descubierta por culpa de un permiso ya dado.
- No se puede conceder un permiso que se solape con otro permiso o con unas vacaciones ya asignadas a la
  misma persona (bloqueo duro, evita duplicar fechas).
- Los permisos también aparecen en el panel **"¿Quién está fuera?"** (ahora incluye vacaciones y permisos
  juntos, marcados como "(permiso)") y en su mensaje de WhatsApp.

### Asiento, justificante y Pendientes (Luis, 18/12/2026)

- **Nº de asiento** en cada anotación: letra (F día por festivo, R revisión médica, B baja), año de su fecha y
  correlativo, `F-2026-001` (`repararAsientos()`). No cambia al corregirla ni se reutiliza al borrarla
  (`state.asientos` guarda el último dado). Las anteriores lo recibieron por orden de fecha.
- **Revisiones médicas por horas**: Sale y Vuelve (obligatorias), especialidad de una lista o escrita, y suma de
  horas por persona. No descuentan días ni cobertura, y no quitan a nadie de su turno de sábado.
- **Una lista por botón** (festivos, revisiones, bajas), con lo más reciente arriba y de **un solo año** (Luis,
  21/12/2026; hasta entonces, todos los años juntos): se abre en el año en curso y con ◀ ▶ se pasa a otro. Al apuntar
  algo de otro año la ventana pasa a ese año, para que no parezca que no se ha guardado. El día por festivo va con el
  año del festivo. Una baja que cruza el fin de año sale en los dos, con los días de cada uno.
- **Fondo** del color de la lista abierta: azul festivos, verde revisiones, naranja bajas (Luis, 21/12/2026; antes las
  bajas iban en rojo). La **marca de agua** (`#pzMarca`, el año cruzado) va con el color trocado para que destaque:
  fondo azul con año naranja, verde con azul y naranja con verde.
- **Globos** en el botón Permisos y en cada pestaña: azul festivo, verde revisión, naranja baja. Cuentan lo que otra
  persona ha apuntado o corregido y uno no ha visto (`p.por`/`p.porTs`); se quitan al abrir esa lista. Lo visto se
  guarda por usuario en `ofipapel_vacaciones/vistos-<usuario>`, aparte del cuadrante.
- **Justificante** en revisiones y bajas: Pendiente, o la fecha en que lo entregó.
- **No se apunta el diagnóstico** (dato de salud); las bajas ya no llevan motivo.
- **✏️ corregir** sin borrar. El botón de añadir solo se enciende con todo relleno y, al guardar, se vacía el
  formulario: antes se podía guardar lo mismo dos veces. La línea verde dice el asiento y si llegó a la nube.
- El **día por festivo** se elige entre los de cualquier año, con su fecha completa, y avisa si el día libre es
  anterior al festivo. Los que aún no han llegado se pueden elegir, pero no salen en la lista.
- **📌 Pendientes** (`listaPendientes()`): arriba de la pantalla de inicio y en el botón ⚠, la misma lista.
  Tiendas y Ventas, este año y el siguiente si ya tiene fechas.

## 12. Sincronización en la nube entre dispositivos (nuevo)

Hasta ahora todo se guardaba solo en el navegador de cada dispositivo (`localStorage`), sin compartirse.
Ahora los datos (empleados, periodos, permisos, festivos, reglas... todo) se guardan también en una base de
datos en la nube (Firestore, proyecto `ofipapelvv`), para que los cambios se vean en todos los dispositivos.

- **Icono de estado** junto al título, en la cabecera:
  - 🔄 conectando.
  - ☁️ sincronizado — los cambios se comparten con el resto de dispositivos (puede tardar unos segundos en
    verse, no es instantáneo).
  - ⚠️ sin conexión con la nube ahora mismo — se sigue trabajando con normalidad, pero los cambios de
    momento solo se guardan en este dispositivo hasta que vuelva la conexión.
- Cada dispositivo **consulta la nube cada ~6 segundos** para recoger cambios hechos por otros; al guardar
  algo, se sube a la nube pasado menos de un segundo. No es una conexión "en directo" al milisegundo, pero
  para el uso normal (una persona edita, otra revisa poco después) es más que suficiente.
- **Aviso importante**: si dos personas editan exactamente lo mismo a la vez en dos dispositivos distintos,
  gana el último guardado (el otro cambio se pierde). Para el uso habitual de la app (una persona a la vez
  gestionando el cuadrante) no debería pasar, pero conviene saberlo.
- Si algún día no hay conexión a internet, la app sigue funcionando igual que antes (todo en local); en
  cuanto vuelve la conexión, se sincroniza solo.

## 13. Inicio de sesión (login, nuevo)

Para que no cualquiera con el enlace pueda ver o cambiar los datos, ahora hace falta iniciar sesión con
**usuario y contraseña** antes de entrar.

- De momento hay dos cuentas, una para **Luis** y otra para **Rober** (usuario + contraseña, sin necesidad
  de escribir un email real en la pantalla de login).
- La contraseña no está escrita en ningún sitio del código de la app — el inicio de sesión lo verifica
  Firebase en su servidor (por debajo se usan cuentas reales de Firebase Authentication con un dominio
  interno inventado solo como identificador técnico, nunca se envía ningún correo a esa dirección).
- Una vez que inicias sesión en un dispositivo, **se queda recordado**: no hace falta volver a entrar cada
  vez que se abre la app en ese mismo móvil/ordenador (la sesión se renueva sola). Solo se pide de nuevo si
  cierras sesión a propósito, o si el dispositivo lleva mucho tiempo sin usarse.
- Botón **🔒 Salir** en la cabecera para cerrar sesión en ese dispositivo (pide confirmación).
- Sin sesión iniciada, la app no puede leer ni guardar en la nube — la base de datos (Firestore) exige
  estar identificado para cualquier lectura o escritura.
- Si más adelante hace falta añadir a alguien más o cambiar una contraseña, se puede hacer sin tocar el
  código (se gestiona por fuera, en Firebase Authentication).

## 13 bis. Copia de seguridad cada 15 días (Luis, 16/11/2026)

Como en Alquileres: todas las apps del hub guardan copia de seguridad.

- Cada **15 días**, al abrir la app con la sesión iniciada, la copia se hace **sola**: se descarga un
  fichero `vacaciones-copia-AAAAMMDD-HHMM.json` con todo el cuadrante (empleados, periodos, reglas, festivos,
  permisos…) y se manda por correo, como adjunto, a **ofipapelsl@ofipapelsl.com** y **compras@ofipapelsl.com**.
- Abajo a la izquierda sale un aviso pequeño: **verde** si ha ido bien, **ámbar** con el motivo si el correo
  ha fallado (la copia sigue descargada en ese caso).
- La fecha de la última copia va en Firestore (`ofipapel_vacaciones/copia`), compartida: si ya la hizo otro
  equipo, no se repite. En el panel «Reglas y filtros» se ve cuándo fue y quién la hizo.
- Botón **💾 Hacer copia ahora** en ese mismo recuadro, para hacerla en cualquier momento.
- El correo lo manda la función `netlify/functions/vacaciones-copia-correo.js` (Resend, `RESEND_API_KEY`
  en el sitio `ofipapel`), solo con el token de una sesión de esta app (proyecto `ofipapelvv`, con
  contraseña) y siempre a los mismos dos correos.
- El sitio `ofipapel` de Netlify no tiene `RESEND_API_KEY` (comprobado el 17/11/2026: la copia se descargaba y el correo
  no llegaba). Si la función contesta eso, la app la manda por `spontaneous-lebkuchen-60fa41.netlify.app`, que sí la tiene.

## Guía de la pantalla: qué hace cada parte

Recorrido rápido de la interfaz, en el mismo orden en que aparece en pantalla, para que cualquiera pueda
usarla sin tener que preguntar.

### Cabecera

- **☰**: pliega/despliega la barra lateral de Reglas y Filtros, para ganar espacio en pantalla.
- **Selector de año**: cambia el año que se está viendo/editando. Cada año tiene su propio calendario y
  guarda sus propios periodos por separado.
- **👤 Empleados**: abre la gestión de plantilla (altas, bajas y ficha de cada persona — ver más abajo).
- **Prioridad rotación**: abre el panel de apoyo para decidir a quién le toca preferencia este año.
- **🔄 Turnos sábado**: clasificación de apoyo en Grupo A/B con el puesto que cubre cada persona los
  sábados (ver sección 10 de reglas).
- **🎉 Festivos**: gestiona los festivos trabajados y a quién se le suma el día de compensación (ver
  sección 9 de reglas).
- **📋 Permisos**: concede permisos puntuales y consulta el registro de los ya dados (ver sección 11 de
  reglas).
- **🖨 Vista previa**: abre la vista previa de impresión/PDF.

### Barra lateral — sección "⚙️ Reglas / Filtros"

Todo lo relacionado con reglas y con qué se ve en el calendario vive agrupado aquí:

- **Filtros de vista**
  - *Buscar empleado*: escribe un nombre y el calendario solo muestra a quien coincida.
  - *Unidad*: limita el calendario a una sola unidad. También es el **ámbito que usan el generador
    automático y el botón de borrar todo** — con "Todas" actúan sobre toda la plantilla visible.
  - *Solo unidades con exceso de cobertura*: oculta las unidades que no tengan ningún día por encima de su
    máximo, para localizar rápido dónde hay un problema de cobertura.
- **Generador automático**
  - *Sobrescribir a quien ya tenga vacaciones asignadas este año*: si está desmarcado (por defecto), el
    generador solo rellena a quien todavía no tiene ningún periodo; si lo marcas, borra y vuelve a generar
    también a quien ya tuviera algo, dentro del filtro de Unidad activo.
  - **⚙️ Generar plan**: crea automáticamente los periodos que falten (ver sección 8 más arriba).
  - **🗑 Borrar todo y empezar de nuevo**: borra (con confirmación) todas las vacaciones ya asignadas dentro
    del filtro de Unidad/nombre activo, para volver a generar desde cero.
- **Fechas bloqueadas**: lista de rangos en los que nadie puede coger vacaciones (aparecen con rayado rosa
  en el calendario). El formulario de abajo (*Etiqueta*, *Desde*, *Hasta* en formato `MM-DD`) añade uno
  nuevo; la "✕" de cada tarjeta lo borra.
- **Cobertura por unidad**: elige la unidad en el desplegable y ajusta su máximo de personas fuera a la vez
  en el campo numérico de al lado (antes eran 9 campos siempre visibles; ahora solo se ve el de la unidad
  seleccionada, ya que se toca poco). Cambiarlo aquí afecta a todo el año (para una excepción solo en
  ciertas fechas, se usa la regla de texto `COBERTURA:` con rango de fechas).
- **Reglas de texto**: cuadro para escribir reglas sueltas que se aplican de verdad al pulsar
  *Procesar reglas de texto* (sintaxis `BLOQUEO:` / `PAREJA:` / `COBERTURA:` / `DIAS:`, detallada en la
  sección 8). Debajo aparece, línea por línea, qué se ha entendido y aplicado y qué no.
- **Registro de reglas activas**: resumen de solo lectura, siempre actualizado, con todos los bloqueos,
  límites de cobertura, parejas incompatibles, parejas que salen juntas 💑, comodines y "sin sustituto" que
  hay cargados en este momento — para revisar de un vistazo que todo está bien antes de imprimir o generar.

### Barra lateral — otras secciones

- **🏖️ ¿Quién está fuera?**: panel destacado en amarillo, arriba del todo, para control visual rápido. Por
  defecto muestra la fecha de hoy; se puede cambiar a cualquier otra fecha del año que se esté viendo, y
  lista a quién le toca vacaciones **o permiso** ese día (nombre, unidad y el rango completo), marcando los
  permisos aparte, con un contador junto al título.
- **Leyenda**: qué significa cada color de barra (periodo 1º, 2º, 3º...) y cada icono (🔁 comodín, 🚫 sin
  sustituto, 🔗 tiene pareja incompatible, 💑 pareja que sale junta, 📌 fechas fijas cada año, rayado = fecha
  bloqueada, rojo = exceso de cobertura).
- **Resumen de días**: lista de todos los empleados con los días de vacaciones ya asignados frente a su
  total (ej. "18/30"), para ver de un vistazo a quién le queda mucho por coger.

### El calendario (zona central)

- Cada fila es un empleado; cada columna, un día del año. Los sábados y domingos aparecen sombreados en gris,
  y hay una línea vertical cada 5 días (5, 10, 15, 20, 25 y 30 de cada mes, más el día 1),
  para que sea fácil ubicar una fecha de un vistazo.
- **Arrastrar sobre una fila vacía** crea un periodo nuevo entre las dos fechas marcadas.
- **Arrastrar el cuerpo de una barra ya creada** la mueve entera (mismas fechas, distinto sitio).
- **Arrastrar por el borde izquierdo o derecho de una barra** cambia solo esa fecha (inicio o fin).
- **Clic simple sobre una barra** (sin arrastrar) abre su ficha para editar las fechas a mano o eliminarla.
- La franja de color justo encima de cada grupo de unidad es el "mapa de calor" de cobertura: verde si hay
  gente fuera pero dentro del máximo, rojo si ese día se supera.

### Modal "Empleados"

- Lista con buscador y la casilla *Mostrar también los dados de baja*. Cada fila se puede pulsar para abrir
  su ficha. El botón *+ Nuevo empleado* da de alta a alguien desde cero.
- **Ficha de empleado**: nombre, unidad, año de antigüedad (en blanco si no se sabe), días de vacaciones al
  año, fechas preferidas (las que usará el generador automático, formato `DD/MM-DD/MM`), particularidades/
  notas en texto libre, las casillas 🔁 comodín y 🚫 sin sustituto, y *Activo* (desmárcala para dar de baja
  sin perder el historial de esa persona). *Eliminar ficha* la borra de verdad, con confirmación.

### Operativa de cada pantalla (norma de Luis, 03/11/2026)

Cada pantalla lleva un desplegable **📖 Operativa** con cómo se usa, en pocas líneas: pasos numerados y
«Bueno es saber». Toda pantalla nueva o que se cambie actualiza el suyo (`OPERATIVAS` en `vacaciones.html`).

### Publicación y aviso «Actualizar» (Luis, 03/11/2026)

Igual que en la ERP: los cambios se juntan y se publican solo cuando Luis da la orden, tras comprobarlos. Quien
tenga la app abierta ve un aviso amarillo con **Actualizar** al publicarse una versión nueva de esta página.

### Cambios sin guardar (Luis, 03/11/2026)

La ficha de empleado lleva botonera como GeminisWin (Nuevo, Editar, Guardar, Cancelar, Eliminar, Salir) y se abre
solo para mirar. Ficha, periodo y los formularios de Permisos y Festivos preguntan al salir si hay algo sin
guardar (`UNSAVED_GUARDS`). Desde el 18/12/2026 ninguna ventana guarda al momento: Festivos, Turnos de sábado y Categorías tienen «💾 Guardar cambios» y «↩ Deshacer», siguen abiertas al guardar y preguntan al salir sin guardar.

### Reparto, peticiones y carga del Excel (Luis, 03/11/2026)

Este orden sustituye a lo que digan las secciones anteriores sobre prioridad, hijos, antigüedad y parejas que salen juntas:

1. **Fijados** (nombre en rojo): no se mueven.
2. **Peticiones aprobadas** (ventana Peticiones): si el año ya está programado se colocan sin mover a nadie, y la jefa de
   tienda decide a quién cambiar de fecha o con quién intercambiar. Si no, se respetan al repartir.
3. **Lista rodada**: cada año el primero pasa al final. Rueda aparte Tiendas (Ofipapel, Informática, Aliz, Mobiliario),
   Oficina, Limpieza y cada unidad de Ventas. El orden queda guardado en `rotationOrder`.

- Tramos: los del año anterior ajustados a 30 días; sin historial, de 15 en 15. Primer turno: siempre el 15 de enero.
- Nadie empieza ni termina en festivo. Festivos va por fechas, una tarjeta por festivo que abre (11/12/2026):
  sus fechas son las que cuentan para esta regla, y las de un año nuevo salen de una lista de partida provisional.
- **Pide sus fechas** (casilla de la ficha): no entra en la lista y va por Peticiones.
- **Cargar Excel** (en Listado): lee la hoja «x Fechas», enseña lo leído y sustituye solo ese año de esas personas.
- Guardar la propuesta solo afecta al planning elegido y a quien aún no tiene fechas ese año.

### Pantalla principal (Luis, 05/11/2026)

Calendario del año entero: casillas de 5 días y lo bloqueado reducido. Pulsar una barra la edita y pulsar un hueco crea
un periodo. «Ver detalle día a día» vuelve al cuadrante de arrastrar, y cada dispositivo recuerda la vista elegida.
La barra lateral pasa a dos botones de la cabecera: **Reglas y filtros** y **Fuera**, con el número del día.

### Plannings e impresiones (Luis, 03/11/2026)

Selector **Tiendas | Ventas** en la cabecera: Tiendas lleva Ofipapel, Informática, Aliz 1 y 2, Mobiliario, Oficina y
Limpieza; Ventas lleva Comerciales, Repartidores, Pedidos y Almacén. Cuadrante, impresiones, generador y Prioridad de
rotación muestran solo ese planning; la cobertura y las parejas siguen mirando a toda la plantilla.

- **Vista previa**: calendario con cuadrícula de 5 en 5 días, en A3 o A4 apaisado.
- **Listado**, que sustituye al Plan anual: turnos separados, fechas del color de su turno, días por turno y total, con
  Oficina aparte al final por fechas. Se imprime en A4 vertical con cuadrícula. El turno es el orden de cada periodo de
  la persona por fechas, y los días se cuentan de fecha a fecha. Las secciones antiguas de Plan anual ya no aplican.

Cada empleado tiene **alias** en su ficha: es el nombre que se ve en todas las pantallas e impresiones, y el completo sale al
pasar el ratón. Sin alias se ve el nombre completo. Fichaje sigue con el nombre completo.

### Categorías de empleado

En la ficha, el desplegable **Categoría** y el botón **Gestionar categorías** (añadir, renombrar, ordenar y
quitar). El orden de esa lista decide el orden dentro de cada grupo en «Empleados»: luego va el más antiguo y,
sin categoría o sin antigüedad, al final. No afecta a cobertura, rotación ni generador.

### Modal "Prioridad rotación"

Ordena a toda la plantilla de mayor a menor prioridad (combinando antigüedad y si ya marcaste que tuvo esa
misma época el año pasado). La casilla de cada fila es precisamente para marcar eso — "tuvo esta época el
año pasado" — de cara al año siguiente. Es solo orientativo, no asigna nada por sí solo.

### Modal "Turnos sábado"

Lista a todo el mundo agrupado por Grupo A / Grupo B / Sin asignar. En cada fila se elige el grupo y se
escribe el puesto que cubre ese sábado — se guarda solo, no hace falta ningún botón de guardar.

### Modal "Festivos"

(11/12/2026, Luis: la tabla era difícil para Herminia en un ordenador pequeño y en el móvil.) Fondo azul pálido para
no confundirla con Turnos de sábado. Una tarjeta por cada festivo que abre (fecha, día, festividad, tienda y
horario) con dos desplegables para las dos personas que lo trabajan. **Botón de guardar** (Luis, 18/12/2026): lo
elegido no se guarda al momento; la tarjeta sale en amarillo («Sin guardar») hasta pulsar **💾 Guardar cambios**
(o **↩ Deshacer**), y al guardar se sigue en Festivos. **◀ ▶** cambia de año sin salir (para llegar a los festivos del
año pasado). La ventana ya no se cierra al pulsar fuera, solo con **Cerrar**, que pregunta si hay algo sin guardar;
con cambios pendientes, abrir el editor, imprimir, repartir o cambiar de año piden antes guardar o deshacer. En el
móvil la tarjeta pone los desplegables debajo. Al final, en dos líneas, los días que está cerrado y los que trabaja
todo el personal (Víspera de Reyes). Pulsar el nombre del festivo abre el editor de siempre (fecha, nombre, tienda,
horario, laborable y compensación). La impresión (A4) va igual: una fila por festivo que abre con Persona 1 y Persona 2 (✔ si está compensado), cabecera azul, y debajo las dos líneas de cerrados y de todo el personal (`festivosHojaHtml()`, 11/12/2026).

- **Navidad, Fin de Año y Reyes** (Luis, 21/12/2026): **Nochebuena (24/12)**, **Fin de Año (31/12)** y la **víspera de
  Reyes (5/1)** son laborables —trabaja todo el personal y no suman días— con una fila por tienda (Aliz-1, Aliz-2, Ofi).
  En Festivos ya no van en la línea «Trabaja todo el personal», sino en el recuadro «🎄 Navidad, Fin de Año y Reyes»
  (`especialesHtml()`): una fila por día y una casilla de **horario por tienda**, que se escribe según convenga cada año
  (la víspera de Reyes se suele alargar) y se guarda con **💾 Guardar cambios** (`fvHorarios`). Nochebuena y Fin de Año
  nacen con el horario vacío (`asegurarNavidad()`, una vez por año; si se quita una fila a propósito, no vuelve). Los
  demás festivos no cambian. La hoja impresa lleva el mismo recuadro con los horarios escritos.
- **Total de Turnos de sábado** (Luis, 21/12/2026): al pie de las columnas Grupo A y Grupo B, una fila «Total» con
  cuántas personas hay en cada grupo; cambia a la vez que las casillas, aunque no se haya guardado.
- **Vista previa de Festivos** (Luis, 21/12/2026): «🖨 Vista previa» enseña la hoja A4 tal como se imprime
  (`festivosHojaHtml()`), con Imprimir y Cerrar; Cerrar vuelve a Festivos.
- **En la oficina = el sábado** (Luis, 21/12/2026): dice solo quién de la oficina está el sábado de esa semana según el
  grupo al que le toca (el mismo día si es sábado; si no, el siguiente) y que no esté fuera ese día, en negrita, y debajo
  «Sábado dd/mm · Grupo X»; si no hay nadie, «NO hay nadie».
- **Festivos con el color del año** (Luis, 21/12/2026): el fondo de la ventana toma el color claro del año que se ve
  (`--anio-pale`), el año va más grande y lleva su marca de agua cruzada, como la pantalla principal.

- **Se paga doble** (Luis, 11/12/2026): el festivo se trabaja media jornada y se compensa con un día entero, así que cada
  festivo trabajado suma 1 día. En el Listado, «Fest.» (+1) lo que se le debe y «Cogido» (+1) lo que ya cogió, como
  permiso de día libre o como un día más de vacaciones.
- **Quién puede trabajarlos** (`poolFestivos()`): manda la ficha (Luis, 23/12/2026). Solo quien tiene **«Hace festivos»**, en
  los desplegables y en «Repartir festivos», sin excepciones; si no hay nadie, Repartir abre la lista para marcar.
  **👥 Quién hace festivos** (`abrirQuienFestivos()`) marca esa misma casilla a todos juntos. A quien ya esté puesto sin tenerla no se le quita: avisa.
- **Regla del reparto** (Luis, 23/12/2026; `repartirFestivos()`): **un festivo por persona y año**; nadie repite el **mismo festivo
  del año anterior** (`repitioFiesta()`); nadie que esté fuera ese día; en cada uno, **al menos una persona de tienda**; y quien aún
  no tiene vacaciones puestas ese año, a los últimos. Si falta gente, deja el hueco y avisa. Elegido a mano, avisa y no impide.
- **Repartir y 🧹 Vaciar van al borrador** (`fvAnotar()`): en amarillo hasta Guardar o Deshacer. Vaciar no toca los pasados ni lo compensado.
- Quien se ha ido o aún no ha entrado en esa fecha tampoco se puede elegir.
- **Vacaciones y bajas** (`fueraEseDia()`): quien está de vacaciones o de baja ese día sale en gris con
  «(vacaciones)» o «(baja)» y no se puede elegir; «Repartir festivos» tampoco lo pone. Si alguien ya estaba puesto
  y después le cae una baja o unas vacaciones ese día, la tarjeta sale en rojo con el aviso.

### Vista previa de impresión / PDF

Muestra a tamaño reducido cómo saldrá la hoja en papel (A3 apaisado) antes de imprimir de verdad. Desde ahí,
*Imprimir* manda directamente a la impresora y *Guardar como PDF* abre el mismo cuadro de impresión del
navegador para que elijas ahí el destino "Guardar como PDF" (un navegador no permite que una página lo
preseleccione automáticamente). El botón *📱 WhatsApp* abre WhatsApp con un mensaje de texto ya escrito con
quién está de vacaciones o con permiso en la fecha seleccionada en el panel "¿Quién está fuera?" — no envía
la imagen del cuadrante, solo la lista en texto (ver nota sobre esto en la sección 10).

### Vista previa de Turnos de sábado

Igual que la de vacaciones, pero para la tabla de turnos: *🖨 Vista previa* (dentro del propio modal de
Turnos), *Imprimir*, *Guardar como PDF* (A4) y *📱 WhatsApp*, que envía un resumen de texto con el Grupo
A/B de cada puesto, listo para pegar en el grupo del equipo.

## 14. Cambios pedidos por dirección (primera tanda, nuevo)

Según el documento "Cuadrante de Vacaciones. MEJORAS" recibido:

- **Fechas inhábiles ampliadas**: el bloqueo "Vuelta al cole" ahora cubre **del 1 de septiembre al 15 de
  octubre** (antes solo septiembre) — se ha actualizado el bloqueo por defecto y también en cualquier
  dispositivo que ya tuviera datos guardados (se corrige solo, sin perder nada de lo ya cargado). Las
  Navidades siguen igual (20 dic – 6 ene).
- **No se puede empezar un periodo en viernes, sábado ni domingo** (antes solo se bloqueaba el sábado).
  Terminar en sábado sigue bloqueado; terminar en domingo sigue permitido, igual que antes.
- **Nueva unidad "Mobiliario"**, con **Patricia (Yanes García)** como jefa — pasa a contar en la cobertura
  de Mobiliario en vez de Oficina, aunque también siga echando una mano en oficina. Su sustituta de
  confianza es **Cande, de administración (Martín Hernández, María Candelaria)** — se ha cargado una regla
  dura para que **nunca coincidan de vacaciones** (si una está fuera, la otra no puede estarlo también),
  igual que las demás parejas incompatibles.
- **Prioridad por hijos a cargo** 👶: nueva casilla en la ficha de cada empleado. Si está marcada, esa
  persona tiene prioridad en la rotación sugerida **por delante de la antigüedad** (pero por detrás de "no
  repitió el año pasado", que sigue siendo el criterio más importante). Se ve reflejado en el panel
  "Prioridad rotación".

### Pendiente de definir (segunda tanda)

- **Jefas de tienda y sustitutas de confianza** en Ofipapel, Aliz-1 y Aliz-2 (para Mobiliario ya está
  hecho, con Patricia y Cande) — falta que dirección confirme los nombres.
- **Rotación en "rueda"**: quien empieza el 15 de enero un año, al siguiente empieza el 15 de febrero, y
  así sucesivamente entre el personal del bloque — falta definir el orden de la rueda y quién la encabeza
  el primer año.

## 15. Bloques organizativos, Planning en escalera y Plan anual (nuevo)

Según el documento de dirección, la plantilla se organiza en **3 bloques** para los turnos de vacaciones
del periodo normal (15 enero – 15 agosto):

- **1º Bloque · Tiendas**: Ofipapel · Detalle, Ofipapel · Informática (Mayor), Mobiliario, Aliz-1, Aliz-2.
- **2º Bloque · Oficina**: Oficina.
- **3º Bloque · Reparto y almacén**: Repartidores, Comerciales, Almacén, Pedidos.

(Limpieza no encaja en ninguno de los 3 bloques del documento, así que queda fuera de esta agrupación —
sigue funcionando con normalidad en el resto de la app.)

### 🪜 Planning en escalera (nuevo botón en la cabecera)

Una vista/impresión en A3 apaisado, en el mismo formato que usa dirección en su Excel: los meses de enero
a agosto en columnas, subdivididos en bloques de 5 días, y cada persona en una fila con su periodo
dibujado como una barra de color en la fecha que le corresponde.

- Se elige el bloque (1º, 2º o 3º) con un desplegable arriba del todo — cambia la vista al momento.
- Dentro de cada unidad del bloque, las personas se ordenan por la fecha en la que empieza su primer
  periodo dentro de la ventana enero-agosto — así, si los turnos están bien repartidos en el tiempo,
  el propio orden de las filas dibuja el efecto "escalera" del Excel, sin tener que forzar nada a mano.
  Quien todavía no tenga fecha asignada aparece al final (por orden alfabético).
- Igual que en la hoja de vacaciones normal: cuadrícula de 5 días, sábados/domingos sombreados, fechas
  bloqueadas marcadas, y los mismos iconos junto al nombre (🔁 comodín, 🚫 sin sustituto, 🔗 pareja
  incompatible, 💑 pareja que sale junta, 📌 fechas fijas).
- Botones de **Imprimir**, **Guardar como PDF** y **WhatsApp** (resumen de texto con las fechas de cada
  persona del bloque elegido), igual que en Vacaciones y Turnos.

### 📆 Plan anual (nuevo botón en la cabecera)

Una ventana rápida y escueta (sin cuadrícula, solo texto) con el estado de las vacaciones de **todo el
año**, agrupado por bloque y luego por unidad: nombre de cada persona y sus fechas asignadas (o "Sin
vacaciones asignadas todavía" si no tiene ninguna). Pensada para revisar de un vistazo, en el móvil o en
el ordenador, sin tener que abrir el calendario completo. Incluye botón de **WhatsApp** para compartir el
resumen del año por texto.

Esta pantalla es distinta del panel lateral "¿Quién está fuera?" (que muestra solo un día concreto) — el
Plan anual muestra el año entero de cada persona de un vistazo.

## 16. Reparto en escalera de Tiendas y Planning Escala (10/11/2026)

- **Reparto de Tiendas** (Luis, 10/11/2026): turnos de 15 días y cada uno empieza **10 días después** del
  anterior, así que se pisan 5 y **nunca hay más de 2 fuera** (contando peticiones y fechas fijas, también
  las de quien pide sus fechas). El 1.º turno va por el orden de la lista desde el 15 de enero y el 2.º en
  el orden contrario: la escalera sube y luego baja. Si una petición o fecha fija no deja sitio, la escalera
  se para hasta que lo haya. Quien tiene petición o fecha fija solo hace los turnos que le faltan.
- **Reserva**: de mitad de octubre a Navidad queda libre para mover a alguien a última hora; solo entra lo
  que no cabe antes.
- Siguen igual: nunca dos de la misma tienda a la vez, las parejas que no pueden coincidir y que nadie
  empiece en viernes, sábado, domingo o festivo. Oficina, Limpieza y Ventas reparten como antes.
- **Planning Escala**: en la Vista previa, un desplegable elige Planning Lineal (una fila por persona) o
  Planning Escala (los turnos en escalera, el nombre junto a cada barra y las peticiones y fechas fijas en
  rojo). Oficina y Limpieza van debajo, como en el Lineal.
- **Listado**: Limpieza va al final, detrás de Oficina, con su línea en blanco.

## Posibles reglas adicionales a valorar

- **Límite de periodos por empleado al año**: ¿máximo de veces que se puede fraccionar el año, o libre?
- **Aviso de "mismo mes, misma unidad, muchos años seguidos"**: para equilibrar con quien nunca la pide.
- **Aviso de coincidencia entre comerciales y su zona/cliente asignado**, más fino que el límite genérico.

## Cómo está construido el prototipo

- Archivo único `vacaciones.html`, sin backend: los datos se guardan en el navegador (localStorage) de
  quien lo abre — no se comparten automáticamente entre varios ordenadores.
- La plantilla, los periodos, las reglas y las preferencias ya se editan todos desde la propia app (fichas,
  formularios y el cuadro de reglas de texto) — ya no hace falta tocar código para el día a día.
- Funcionalidades incluidas: calendario horizontal año completo con cuadrícula cada 5 días y
  sábados/domingos sombreados, pintar/mover/estirar/borrar periodos arrastrando, aviso de choque con
  fechas bloqueadas y cobertura, bloqueo duro de parejas incompatibles, gestión de empleados
  (alta/baja/ficha), reglas de texto procesables, registro de reglas activas, generador automático (total
  o por unidad), prioridad de rotación, turnos de sábado (Grupo A/B), festivos trabajados con compensación
  automática de días, panel de "quién está de vacaciones hoy", impresión/PDF en A3 apaisado con vista
  previa.
- Lo que falta para pasar de prototipo a versión de uso diario: cerrar los puntos "[pendiente]" de este
  documento (apellidos y antigüedad de las 5 personas nuevas, asignaciones reales de Grupo A/B, valores de
  cobertura por temporada, quién trabajó cada festivo), y
  decidir dónde vive el dato de forma permanente si más de una persona necesita editarlo a la vez
  (¿localStorage sigue siendo suficiente, o hace falta una base de datos compartida, como en `alquileres`?).

## Año en curso y color por año (Luis, 18/12/2026)

- Al abrir la app sale siempre el **año en curso**; el año elegido ya no se arrastra de la última vez, y lo que llega
  de otro equipo no le cambia a nadie el año que está mirando (`applyRemoteState` conserva `state.year`).
- Cada año tiene su **color** (`COLORES_ANO`, se repiten cada 6 años): franja bajo la cabecera, selector de año, borde
  de arriba de las ventanas y un fondo muy suave. La ventana de Festivos va con el color del año que enseña (◀ ▶).
- **Marca de agua** (`#marcaAno`): el año en grande, cruzado de abajo arriba, en su color y muy suave, por encima de la
  pantalla principal pero sin estorbar los clics; no sale al imprimir y queda tapada por las ventanas.

## Botón de guardar en todas las ventanas (Luis, 18/12/2026)

«Poner el botón en todas las pantallas modificables.» Las que guardaban cada cambio al momento —**Festivos**,
**Turnos de sábado** y **Categorías**— llevan ahora **💾 Guardar cambios** y **↩ Deshacer** (`editorConGuardar()`):
lo tocado se ve enseguida, pero no se guarda hasta pulsar el botón, y al guardar se sigue en la misma ventana. Salir
sin guardar pregunta (Guardar / Salir sin guardar, que lo deshace). En Sábados, abrir una ficha o la vista previa
con cambios pendientes pide antes guardar o deshacer. Las demás ventanas (ficha, periodo, Permisos, Peticiones…)
ya tenían su botón.

## Poner los días que faltan de un año (Luis, 21/12/2026)

- Desde el **+** naranja del Listado → **➕ Poner días**, o **➕ Adjudicar fechas** para cualquier empleado (Luis, 23/12/2026):
  una línea por **hueco libre del año del Listado** (`huecosDelAno()`, también los cortos; y del año anterior si le quedan días de él),
  con Desde, Hasta y Motivo, más líneas para otras fechas. Se guarda todo junto.
- `revisarFechas()`: solo impide guardar antes del alta, encima de sus propias fechas o a caballo de dos años. Lo demás
  (se pisan, bloqueadas, Semana Santa, pareja incompatible, máximo fuera) **avisa y deja guardar**.
- Días que se le deben (**trabajo extra**, **se le llamó**, otro): el periodo lleva en `deAno` el motivo en texto
  (`PD_MOTIVOS`). No gastan sus días ni son un turno; salen en morado y al final del Listado.
- **Editar periodo** dice en una franja morada de dónde salen esos días y que no se restan (`pintarMotivo()`); en un turno normal no sale. El **Motivo** se
  puede cambiar ahí mismo (`pmMotivoSel`): pone o quita `deAno`.
- Si caen en el año siguiente, el periodo lleva **`deAno`** (el año que salda). Cuenta en ese año y no en el de sus
  fechas. `periodsOfYear()` no los da: no son un turno, no entran en el reparto ni en la rotación, y Generar y «Borrar
  todo» no los tocan. `saldosDe()` da los que saldan un año y `saldosEn()` los que caen en él (en morado).
- El **día por festivo** cuenta en el año del festivo, aunque se disfrute en el siguiente.
- **◀ ▶ en todas las ventanas que van por años** (Luis, 23/12/2026): Vista previa, Prioridad y la hoja de Festivos (`[data-ano]`),
  además de Listado, Festivos y Permisos. Ventana nueva que vaya por años, los lleva.
- **Listado con ◀ ▶** para cambiar de año sin salir (cambia también el cuadrante). Los **nombres en rojo** llevan un
  **+** que dice por qué: sus fechas fijas de todos los años (`fijasInfoHtml()`), en todas las ventanas donde salen.
- El Listado lleva el **fondo del color del año** y la **marca de agua** del año (`#lvMarca`) en un color que contraste.
- **Sin vacaciones puestas**: quien no tiene ninguna fecha ese año sale arriba del Listado con **➕ Poner días**
  (`sinFechasHtml()`). Si nadie tiene fechas, el año está sin planificar y no se listan.
- **Año en que entra** (`diasFicha()`): días proporcionales desde la **Fecha de alta**, redondeados; en la ficha se puede
  poner otra cifra (`diasAlta`). Antes de ese año, ninguno. Sin Fecha de alta, los días completos.

## Vista Calendario (Luis, 21/12/2026)

- Tercera vista, junto a Lineal y Escala, en pantalla y en la Vista previa (`calendarioHtml()`): 12 meses, 4 por línea,
  **un color suave por empleado** el mismo todo el año, festivos, Semana Santa, bloqueadas y grupo de cada sábado.
- Se marcan con casillas **uno o varios grupos y personas**, combinados (`calSel`, Luis, 23/12/2026); con una sola persona, sale su hoja. Pulsar un día dice quién falta; pulsar una barra la abre para cambiarla.
- Las bajas médicas no se pintan (es una hoja para colgar); salen al pulsar el día.

## Extractos y avisos a los empleados (Luis, 21/12/2026)

- **Extractos** del Listado: Tiendas y Oficina (y Ventas), solo Turno, Empleado, Desde y Hasta. Limpieza, solo en el completo.
- **Avisos** (`abrirAvisos()`): comunicado por correo o WhatsApp, **un mensaje por cada bloque** de vacaciones, sin nombrar
  los demás. La app escribe y abre el mensaje; lo envía la persona y se apunta (`period.aviso`). Si cambian las fechas,
  pide avisar otra vez. A 30 días sale en Pendientes.
- Sin enviar nada se puede marcar **Avisad@** (en persona o por otro lado) o **No necesita aviso** (ese bloque ya no se pide, aunque cambie).

## Arreglos del 23/12/2026 (Luis)

- **Aviso «versión nueva»**: si cambia la huella (ETag), se baja la página y se compara su código con el abierto
  (`codigoPagina()`); solo avisa si ha cambiado de verdad.
- **Hoja de Turnos de sábado**: al pie, cuántos empleados hay en cada turno.
- **Festivos**: columna **Compensado** a la derecha, aparte de los nombres (`compCheckHtml()`); al pulsar el ✔ dice qué
  día fue (`compInfoHtml()`). En ámbar con «1/2» si falta uno. Impresa, con la fecha escrita.
- Se quita «CARNAVALES» del 24/07/2026 (Aliz-2, sin nadie puesto). El Carnaval de febrero se queda.
- **Tiendas y Ventas con colores distintos** en Lineal, Escala y Calendario (`colorPlanning()`): Tiendas, el color del
  año; Ventas, otro que contraste. Fondo, título y marca de agua con el nombre del planning, en pantalla e impresos.
- **Plannings alternativos** (en pantalla «Planning 2», «Planning 3»; en el código, `state.maquetas`, `ponerMaqueta()`): dos repartos de un año guardados a la vez. Solo cuenta el que está
  puesto (vive en `state.periods`); el otro espera aparte y no entra en coberturas, avisos ni Listado. Las fechas no van
  en el código: están en la nube.
- **Vista previa**: se abre en el modelo que se ve en la pantalla (Lineal, Escala o Calendario); dentro se puede cambiar.

## Tiendas o Ventas sin salir de la ventana (Luis, 28/12/2026)

- **Vista previa de impresión** y **Listado** llevan, junto al ◀ año ▶, un desplegable **Tiendas / Ventas**
  (`select[data-planning]`). Es el mismo cambio que el de arriba (`planningSelect`): la ventana se repinta al momento y,
  al cerrarla, la pantalla principal se queda en el mismo planning. Peticiones ya traía el suyo (`ptPlanning`).

## Planning Escala (Bicolor) (Luis, 28/12/2026)

- Opción propia, **«Planning Escala (Bicolor)»**, en el desplegable de la Vista previa y en el de la pantalla
  («Escala (Bicolor)»; valor `bicolor`, `esEscala()`): la misma Escala, pero cada barra de comerciales y repartidores lleva **dos colores**: la mitad de
  arriba el azul (comercial) o el verde (repartidor) y la de abajo **el color de la persona en el Calendario**
  (`calColor()`), para seguir a cada uno con la vista. Las peticiones y fechas fijas siguen en rojo. El número del
  turno lleva sombra para que se lea sobre el color claro.

## Suplentes (Luis, 28/12/2026)

- Ventana **🤝 Suplentes** (botón en Empleados): todos los empleados activos en una tabla, por unidad y **en el mismo
  orden que la lista de Empleados** (`compareInUnit`, también en los desplegables), con dos
  desplegables por fila —**1.ª suplente** y **2.ª suplente**— y el estado (✓, ⚠ sin suplente, 🚫 sin sustituto), con
  filtro por unidad y «solo los que no tienen suplente». Guardar / Deshacer como las demás ventanas.
- **Siempre en los dos sentidos**: se guarda como una pareja en `state.pairRules`, así que sale en las dos filas.
- La **1.ª** es una pareja incompatible (`mode:'excluir'`, `suplencia:1`): **nunca pueden coincidir**, con la misma
  regla dura de siempre. Las parejas de dos personas que ya había («se cubren el puesto») cuentan como 1.ª suplente.
- La **2.ª** (`mode:'suplente2'`) es la de reserva, por si falta la 1.ª: queda apuntada y sale en el Registro de
  reglas activas, pero **no bloquea** fechas.
- Cada persona tiene una 1.ª y una 2.ª: elegir a alguien que ya es suplente de otra pregunta antes de pasarla.
  Poner una 1.ª suplente quita el «🚫 Sin sustituto» de las dos.
- **🔄 Rellenar desde Turnos de sábado** (`suplentesDesdeSabados()`): la suplencia natural de cada uno. En cada puesto
  —misma tienda, sección y puesto de la lista de sábados— el del **Grupo A** (cabeza de lista) y el del **Grupo B** pasan
  a ser 1.ª suplentes; si hay varios, por el orden de esa lista. Solo añade: a quien ya tiene 1.ª suplente no se le toca.
  Al acabar dice qué parejas ha puesto, a quién no ha tocado y quién se queda sin pareja; hay que guardar.
- Servirá para buscar candidatas en los intercambios de vacaciones (pendiente).

## Intercambios de vacaciones (Luis, 28/12/2026)

**Norma**: quien quiere otras fechas (por ejemplo, para coincidir con su pareja) **las cambia con una compañera** de su
misma lista (`rotationListKey`), respetando suplentes y coberturas.

- Desde **Peticiones**, «🔍 Con quién cambiar» abre **⇄ Intercambios** con las **candidatas**
  (`candidatosIntercambio()`): turnos de compañeras que caen en las fechas pedidas o a menos de 45 días; primero los de
  **los mismos días** y después los más cercanos. Se descarta a quien tiene esas fechas fijas o por petición
  (`esPeticionOFija`) y a quien sale con su pareja; y se prueba cada cambio de verdad (`motivoNoCambio()`): que nadie
  coincida con su suplente o pareja incompatible, que no se pise con otro turno suyo y que no deje un puesto sin
  cobertura que antes la tenía. Las descartadas salen con su motivo.
- La lista se le manda a quien pide por correo o WhatsApp (`textoCandidatas()`); la app no envía nada sola.
- Se **elige** la acordada (`state.intercambios`, estado `propuesto`) y se marca que **ya lo ha hablado** con ella
  (quién y cuándo).
- **Aprueban** Luis y Rober, y quien tenga **«Aprueba intercambios»** en el Gestor de Turnos (David, Herminia…): ven el
  botón ⇄ Intercambios. Al aprobar se vuelve a comprobar todo, se cambian las fechas de las dos y cada turno guarda
  `cambio` {con, fecha, por}: el **Listado** lo marca con «⇄ nombre».
- Queda `state.cuadroCambiado` hasta pulsar «✓ Ya está en el tablón». El **globo rojo** de ⇄ Intercambios cuenta los
  cambios hablados por aprobar y el cuadro sin publicar, y se copia en `localStorage` (`ofipapel:vacaciones:avisos`)
  para el globo de Vacaciones del **hub** (`inicio.html`). Solo lo ve quien puede aprobar, en el aparato donde ha abierto
  Vacaciones.
- **Peticiones con año** (Luis, 28/12/2026): ◀ año ▶ arriba (el general de la app); la lista enseña solo las
  peticiones de ese año y las fechas proponen ese año. Al elegir a la persona salen sus turnos de ese año
  (`pintarTurnosPeticion()`), y con «↔ Quiere cambiar este» queda en la petición qué turno da a cambio (`daTurno`):
  entonces las candidatas solo se buscan para ese turno. El desplegable de empleados va en el orden de Empleados.
- **Suplentes, botones** (Luis, 28/12/2026): se abre para mirar y **✏️ Editar** deja cambiar (al guardar vuelve a solo
  mirar); **🖨 Imprimir** saca la lista en una hoja aparte; **🔄 Turnos de sábado** va allí sin salir y, desde Turnos,
  **🤝 Suplentes** o su Cerrar vuelven a Suplentes (`satVieneDeSuplentes`); **🚪 Salir** vuelve a la ventana desde la
  que se entró. Pasar de una a otra con cambios sin guardar pregunta antes.
- **Candidatas por relevo natural** (Luis, 28/12/2026): se ordenan primero por relevo —su **1.ª suplente**, su **2.ª**,
  su **mismo puesto** sin jefas de tienda (categoría «Jefe/a de tienda»), su mismo puesto con jefas, y otras tiendas— y
  dentro de cada grupo por los mismos días. Nunca otro departamento (`rotationListKey`), y una **reserva** (🔁 comodín,
  `floater`) solo cambia con otra reserva. La tabla dice el relevo de cada una.
- Se quitó el **«Intercambiar: … con …»** directo de cada petición (Luis, 28/12/2026): ofrecía a cualquiera que se
  pisara (a Ángeles, una reserva, le salían Herminia y María) sin mirar relevo, suplentes ni coberturas. Ahora solo se
  intercambia con **🔍 Con quién cambiar**. «Con quién se pisa» sigue informando de los choques, con «Cambiar sus fechas».
- En **Peticiones**, encima de la lista: «Peticiones ya hechas en AAAA (N)» y, si la persona elegida arriba no tiene
  ninguna, el aviso de cómo crearla y buscar con quién cambiar (las tarjetas de abajo son de otras personas). «Con quién
  se pisa» enseña solo su misma lista: Oficina u otro departamento ya no sale (Luis, 28/12/2026).
- **«↔ Quiere cambiar este» enseña al momento las candidatas** para ese turno, sin crear antes la petición (Luis,
  28/12/2026, caso de Ángeles y su 2.º turno): todo el año, o solo las fechas de Desde/Hasta si se ponen; «Elegir» crea
  la petición con las fechas de la compañera y el intercambio propuesto y abre ⇄ Intercambios. Mientras está marcado,
  la lista de abajo enseña solo sus peticiones (las de otras se confundían con candidatas). La regla de reservas se
  aplica a quien es reserva: una reserva solo cambia con otra; las demás pueden cambiar con una reserva. En el móvil, el
  año va debajo del título.

### Candidatas para cambiar un turno: reservas y huecos libres (28/12/2026)

- **Reserva** = 🔁 comodín **o** categoría «Polivalente». Una reserva solo cambia con otra reserva (antes solo contaba el 🔁 y las polivalentes se quedaban fuera).
- En Tiendas también salen los **huecos libres**: el de Semana Santa sin nadie y los turnos que deja quien se va («Vacío · era de …»). Ahí no se cambia con nadie: su turno se mueve a esas fechas, sin «ya lo ha hablado». Se comprueban cobertura, bloqueos, parejas y que no pise otro turno suyo; la regla de fin de semana no, porque el hueco ya es un turno de la escalera. Si el hueco es más corto, sale con los días de diferencia.
- Las que no se pueden elegir salen **en gris, con el motivo**, debajo de las que sí (antes iban escondidas en un recuadro cerrado).
- Con una persona elegida en Peticiones solo salen **sus** peticiones («Ver las de todas» enseña las demás). Si no tiene ninguna, el aviso manda a **↔ Quiere cambiar este** para cambiar un turno, o a Desde/Hasta + Añadir para pedir otras fechas.
- Un hueco libre con los mismos días va junto a su relevo; uno que le cambia los días, al final. En el hueco pone «deja libre» (no le da su turno a nadie).

### Recorrido de un cambio de turno, un solo camino (28/12/2026)

1. **Peticiones**: se marca «↔ Quiere cambiar este», se pulsa «Elegir» en una candidata → se cierra Peticiones y se abre ⇄ Intercambios.
2. **⇄ Intercambios**: «ya lo ha hablado» y «✅ Aprobar». La petición pasa sola a aprobada. En Peticiones, la tarjeta de un cambio **no tiene «Aprobar» ni «Con quién se pisa»**: solo dice el estado y lleva a Intercambios (antes, su «Aprobar» añadía un turno nuevo y la compañera no se movía).
3. **El cuadro ha cambiado**: «🖨 1) Imprimir el Listado nuevo» abre el Listado del año del cambio (al cerrarlo, o con «◀ Atrás», se vuelve a Intercambios) y «✓ 2) Ya está en el tablón». Después queda «Volver a imprimir» y «↩ Aún no está».
4. Un cambio aprobado se puede **↩ Deshacer**. Una propuesta cuyas fechas ya no son las de cuando se propuso sale en rojo, sin «Aprobar». Quitar una propuesta quita su petición. Cada propuesta lleva su año.
5. Si una petición de cambio se aprobó con el «Aprobar» de antes, sale «⚠️ turno de más · Quitar el turno de más», y no se deja aprobar el cambio hasta quitarlo.
6. Botones **◀ Atrás / Adelante ▶** entre Peticiones → Intercambios → Listado.
- **↩ Deshacer** deja todo como antes de proponerlo, en un solo paso (fechas, propuesta y petición). El aviso «El cuadro ha cambiado» solo vuelve a salir si el cambio ya estaba en el tablón; si no, el cuadro colgado sigue valiendo y no se pide imprimir nada.

### Peticiones: las tres cosas de un turno, Atrás tras Elegir, y Festivos en apaisado (28/12/2026)

- Cada turno de la persona elegida tiene **↔ Cambiar con otra**, **📅 Otras fechas** (abre el editor del turno) y **🗑 Quitar** (con «↩ Deshacer» hasta cambiar de persona). Mover o quitar saca el aviso **📣 El cuadro ha cambiado** también en Peticiones, encima de la lista, con «🖨 Imprimir el Listado nuevo» (al cerrar el Listado se vuelve a Peticiones) y «✓ Ya está en el tablón».
- **◀ Atrás** justo después de «Elegir», sin aprobar: pregunta si se quita el cambio (Aceptar = todo como al principio). La tarjeta de un cambio sin aprobar tiene **🗑 Quitar el cambio**.
- **Festivos**: la vista previa tiene «A4 vertical / A4 apaisado (más grande)», y se recuerda lo último elegido. En apaisado la letra crece hasta llenar la hoja sin pasar de una ni partir nombres (con 8 festivos, ~45 % más grande; con 14, ~30 %).
- **El aviso «El cuadro ha cambiado» mira el cuadro, no un apunte**: al nacer guarda cómo era el cuadro del tablón y, si se vuelve a ese (deshacer, reponer, mover y devolver), no sale. Los avisos «deshecho» de la versión anterior, que salían sin motivo, ya no se enseñan.
- Mientras se buscan candidatas (turno marcado con «↔ Cambiar con otra») hay **◀ Atrás**, en el cuadro de candidatas y abajo: quita la marca y deja la pantalla como al principio.

- **El aviso «El cuadro ha cambiado» está quitado de todas las pantallas** (Luis, 28/12/2026: «lo pondremos al final»). Se sigue apuntando qué cambia; para volver a enseñarlo, `AVISO_CUADRO = true`. El Listado se imprime cuando se quiera y siempre trae lo aprobado.
- **Listado → «Festivos trabajados»** (Luis, 28/12/2026): empleado, fecha (con el día de la semana) y qué festivo (con su tienda), una fila por festivo, en el orden de Empleados. Se imprime y se manda por WhatsApp como las demás versiones. En el móvil, el pie del Listado va en varias líneas (antes Adjudicar, Imprimir y Cerrar se quedaban fuera de la pantalla).
- **Vista previa → «📌 Fijar»** (Luis, 28/12/2026): lo elegido en la vista previa (Lineal, Escala, Bicolor, Calendario) es solo para imprimir; «Fijar» lo deja en la pantalla y lo recuerda en ese equipo. Si ya es la de la pantalla, sale «📌 Fijada».
