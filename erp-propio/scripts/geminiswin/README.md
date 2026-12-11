# Informes de GeminisWin (.FRX)

GeminisWin guarda cada informe (lo que sale al pulsar la impresora) en un par de ficheros de
Visual FoxPro: `.FRX` + `.FRT` (o `.F2X` + `.F2T`, formato FoxPro 2.x). Cowork copió los 2.185
de `C:\geminisw\` el 30/10/2026 (ZIP `Informes_GeminisWin_2026-10-30.zip`, fuera del repositorio).

- `leer_frx.py <carpeta> <salida.json>`: los lee todos a JSON (bandas en orden, cada campo con su
  expresión, formato, total y condición de impresión, textos, variables y entorno de datos).
- `cargar_informes.py <carpeta>`: sube `informes.json` a la tabla `gw_informe` (sin la carpeta
  `bak`, que son copias antiguas). Hace falta un usuario administrador del ERP.

Cargados: **598 informes** (521 `.FRX` y 77 `.F2X`). Para buscar uno:

```sql
select fichero, impresora, campos from gw_informe where lower(nombre) like 'lisart%';
select o->>'banda' banda, coalesce(o->>'texto', o->>'expr') que, o->>'total' total
  from gw_informe, jsonb_array_elements(objetos) o
 where fichero = 'LisartP1.FRX' and o->>'tipo' in ('texto', 'campo');
```

Pistas para leerlos: `m.xxx` son variables que pone la pantalla antes de imprimir (filtros,
títulos); `Parametr.xxx` sale de la tabla de parámetros; `_pageno` es el nº de página;
`ORIENTATION=1` es apaisado y `PAPERSIZE=9` es A4. Los nombres de informe no dicen a qué opción
del desplegable corresponden: se cruzan por las columnas y el título (`m.inftitulo`) con las
capturas de cada ventana «Informes de…».

## Puente de reparto (`puente_reparto.py`) — temporal

Lleva a la app de repartidores los repartos abiertos de GeminisWin (solo lectura de los DBF, sin
instalar nada en el servidor). Qué hace, cómo se configura y cómo se quita:
`docs/REPARTO_PUENTE_GEMINISWIN.md`. Los ficheros que crea al lado (`.clave`, `.json`, `.estado`,
`.log`, `partes/`) no se versionan.

**Ventas anuladas en GeminisWin (11/12/2026).** Al anular una venta, GeminisWin marca su registro de VENTAS como
borrado. El puente, al releer una venta vigilada que ya no está viva, mira si su registro aparece borrado (en la
posición que recordaba o entre los últimos `max_busqueda_ventas`) y avisa al ERP (`{ ventas_borradas }` →
`fn_reparto_gw_ventas_borradas`): sale de por cobrar, Caja, Comerciales y propuestas de reparto. Una venta que no
aparece ni viva ni borrada no se da por anulada. Para ver qué detectaría sin mandar nada: `python puente_reparto.py --prueba`.

## Espejo de GeminisWin (`espejo_geminiswin.py`)

Mantiene el ERP al día con los maestros de GeminisWin (artículos, clientes, proveedores, tarifas, stock):
lee los DBF, solo lectura, y manda lo que cambia. Plan y estado: `docs/PLAN_ESPEJO_GEMINISWIN.md`. Va en la
misma carpeta que el puente de reparto y usa su clave. Los ficheros que crea al lado (`.json`, `.estado`,
`.log`, `.cerrojo`, `espejo_medida.txt`) no se versionan.

### Fotos de los artículos para la web nueva (4/12/2026)

Las imágenes de GeminisWin están en `\\Server-ofipapel\e\Imagenes` (ruta dada por Gemma). Se llaman con
el código del artículo; los artículos con **varias fotos** las tienen en una **subcarpeta**. El espejo
lee esa carpeta SOLO LECTURA como mucho una vez por hora (`fotos_cada_minutos`) y manda a la función
`espejo-gw-fotos` las fotos de los artículos **publicados en la web** que el ERP aún no tiene o que han
cambiado (huella SHA-1):

- **Principal**: la del campo `IMAGEN` o `<código>.jpg/.jpeg/.png/.webp/.gif` de la carpeta principal; si no
  hay, la primera de su subcarpeta. Va a `gw/<código>.<ext>` y a `articulo.imagen_url`.
- **Galería**: las demás de la subcarpeta `<código>` y los ficheros `<código>_2.jpg` o `<código> (2).jpg`
  (hasta 12). Van a `gw/<código>/<n>.<ext>` y a `articulo.imagenes_gw`. La web las enseña detrás de la principal.

Lo que se suba a mano en ERP → Web → Catálogo web manda sobre las fotos de GeminisWin.

Ya viene configurado por defecto (`carpetas_fotos`, `fotos_subcarpetas: true`): basta con poner el
programa nuevo. Para comprobar sin mandar nada: `python espejo_geminiswin.py --medir-fotos` (escribe
`espejo_fotos.txt`: cuántas fotos, tipos, ejemplos y subcarpetas). Para forzar una tanda ya:
`python espejo_geminiswin.py --fotos` (las siguientes siguen solas).

**Velocidad (6/12/2026, Rober: «en todo lo que puedas»):** manda fotos en CADA pasada del espejo (cada 10 min)
durante como mucho `fotos_minutos` (8), para no quitarle la vez a la siguiente pasada de datos. El informe dice
cuántas mandó, en cuántos minutos y cuántos artículos quedan por mirar. Si el PC de Mónica va lento mientras
trabaja, bajar `fotos_minutos` en `espejo_geminiswin.json`.

Fotos de más de `foto_max_bytes` (2,8 MB) no se mandan: se apuntan en el registro. `espejo_fotos.txt` y
`espejo_fotos.ultima` no se versionan.

#### Encuadre de las fotos (5/12/2026, autorizado por Rober)

Antes de mandarla, cada foto se deja igual que todas: cuadrado blanco de 800 px, producto centrado ocupando el
84 % del lado (se recorta el blanco sobrante y se amplía si hace falta) y un enfoque suave. Las fotos de ambiente
(sin fondo blanco) solo se centran. Necesita **Pillow** en el PC del espejo, una sola vez:

```
python -m pip install pillow
```

Sin Pillow todo sigue como antes (la foto va tal cual) y el informe del espejo lo dice: «encuadre NO (falta
Pillow en este PC)». Se apaga con `"fotos_encuadre": false` en `espejo_geminiswin.json`.

**Desde el 6/12/2026 (Rober) van a la web nueva en WebP**, que pesa bastante menos que JPG. Al actualizar el
programa se vuelven a mandar todas: unas 10.000, a la velocidad de arriba (unas horas, según lo que tarde el PC en cada foto). Mientras tanto la web enseña la JPG antigua, y cada JPG se borra en cuanto su WebP ya está puesta. La
carpeta del servidor no cambia: allí siguen las JPG de siempre, para GeminisWin y la web actual. Para volver a JPG,
pon `"fotos_formato": "JPEG"` en `espejo_geminiswin.json`.

**Encuadre corregido (v3, 6/12/2026).** El del 5/12 dejaba sin margen los productos que en la foto del proveedor tocan
un borde, y no tocaba las fotos que ya venían en 800 × 800 sin margen (~7 %). El espejo y la mano ya usan el corregido.
Para arreglar las que quedaron mal en la carpeta del servidor, `reencuadrar.py` (solo esas, desde la foto original):

```
python reencuadrar.py \\Server-ofipapel\e\Imagenes_original_2026-12 C:\Ofipapel\Imagenes_encuadradas \\Server-ofipapel\e\Imagenes --prueba 40
python reencuadrar.py \\Server-ofipapel\e\Imagenes_original_2026-12 C:\Ofipapel\Imagenes_encuadradas \\Server-ofipapel\e\Imagenes --aplicar
```

Solo toca una foto si sigue siendo exactamente la del 5/12 y el encuadre corregido sale distinto; no borra nada.

Al activarlo, la huella cambia (lleva `ENCUADRE_VERSION`), así que se vuelven a mandar todas las fotos,
300 por pasada (unas 26 horas para las ~7.700). Cada informe (ERP → `agente_actividad`, tarea `fotos_web`)
trae `calidades` y `baja_calidad`: los códigos cuyo producto se ha tenido que ampliar más de 3 veces o cuya
imagen es de menos de 60 px (las hay de 1×1: en la práctica, sin foto; esas no se encuadran). Esas
conviene sustituirlas por una foto mejor en la carpeta de imágenes de GeminisWin.

#### Copia encuadrada de toda la carpeta de imágenes (`encuadrar_carpeta.py`, 5/12/2026, pedido por Rober)

Para cambiar de una vez las fotos de la carpeta de GeminisWin por las encuadradas, sin ir una a una:

```
python encuadrar_carpeta.py "\\Server-ofipapel\e\Imagenes" "C:\Ofipapel\Imagenes_encuadradas" --prueba 50
python encuadrar_carpeta.py "\\Server-ofipapel\e\Imagenes" "C:\Ofipapel\Imagenes_encuadradas"
```

- El origen solo se lee. El destino sale con **la misma estructura**: mismas subcarpetas, mismos nombres y mismo
  formato (un `.png` sigue siendo PNG).
- Se copian tal cual, sin encuadrar: los GIF, las fotos de menos de 60 px, las que ya están encuadradas (800 × 800)
  y lo que no es imagen. `Thumbs.db` y `desktop.ini` no se copian.
- Si se corta, al relanzarlo sigue donde iba. Al terminar deja `_informe_encuadre.csv` (se puede borrar), con la
  calidad de cada foto.
- Cambiar una carpeta por la otra lo decide y lo hace la gerencia, guardando antes la original.
- Después del cambio el espejo vuelve a mandar las fotos que han cambiado, pero no las encuadra otra vez: una foto
  de 800 × 800 se manda tal cual.

## La «mano» del Fotógrafo (`fotografo.py`, 6/12/2026, autorizado por Rober)

Deja en `\\Server-ofipapel\e\Imagenes` las fotos que el Fotógrafo del ERP ya ha aprobado y emparejado con su código,
**sustituyendo la anterior con el mismo nombre** (Rober: «sustituir las anteriores y ya está»). Antes de sustituir,
sube la foto vieja al ERP (copia privada, por si hay que volver atrás): en la carpeta no queda ningún fichero extra.
Hace además una copia WebP en `\\Server-ofipapel\e\Imagenes_webp` (se cambia en `fotografo.json`, `carpeta_webp`).
El espejo de fotos ve luego el fichero cambiado y lo sube a la web nueva solo.

Instalación (Sr. Puente, una vez, en el PC de Mónica, en la MISMA carpeta que `espejo_geminiswin.py`):
1. Copiar `fotografo.py` junto al espejo. Usa la misma `puente_reparto.clave` que ya está ahí: no hay clave nueva.
2. Comprobar que el PC tiene Pillow (el espejo ya lo usa para encuadrar): `python -c "import PIL"`. Si da error,
   `pip install pillow`.
3. `python fotografo.py --ping` → debe decir «Clave correcta. Fotos esperando: N».
4. `python fotografo.py --prueba` → deja las fotos encuadradas en `fotografo_prueba\` junto al programa, SIN tocar
   el servidor ni avisar al ERP. Mirar unas cuantas.
5. Si están bien: `python fotografo.py` (primera pasada de verdad, escribe hasta 40) y mirar `fotografo.log`.
6. Programador de tareas: **en la misma tarea del espejo, justo detrás** (Rober, 6/12/2026: la frecuencia, la del
   puente de GeminisWin, que es cuando se sabe que hay artículos nuevos). Por ejemplo, que la tarea lance un
   `espejo_y_fotos.bat` con `python espejo_geminiswin.py` y en la línea siguiente `python fotografo.py`. Así, en cuanto
   el espejo trae un artículo recién dado de alta en GeminisWin (con su código), la mano lo empareja con su foto y la
   escribe en esa misma vuelta.

Qué ve el ERP: cada foto pasa a «escrita»; la función «escribir» de la ficha del Fotógrafo se enciende sola con la
primera foto escrita; el resumen de cada pasada queda en la actividad del agente. Virgilio avisa si hay fotos
listas esperando más de 3 h (PC apagado o programa parado).
