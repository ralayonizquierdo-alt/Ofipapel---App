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

## Espejo de GeminisWin (`espejo_geminiswin.py`)

Mantiene el ERP al día con los maestros de GeminisWin (artículos, clientes, proveedores, tarifas, stock):
lee los DBF, solo lectura, y manda lo que cambia. Plan y estado: `docs/PLAN_ESPEJO_GEMINISWIN.md`. Va en la
misma carpeta que el puente de reparto y usa su clave. Los ficheros que crea al lado (`.json`, `.estado`,
`.log`, `.cerrojo`, `espejo_medida.txt`) no se versionan.

### Fotos de los artículos para la web nueva (4/12/2026)

Las imágenes de GeminisWin están en una carpeta de red del servidor. Tras cada pasada, el espejo manda
a la función `espejo-gw-fotos` las fotos de los artículos **publicados en la web** que el ERP aún no
tiene o que han cambiado (huella SHA-1). Esa función las guarda en el bucket `web` (`gw/<código>.<ext>`)
y apunta la dirección en `articulo.imagen_url`. Una foto subida a mano en ERP → Web → Catálogo web manda
sobre esta.

1. En `espejo_geminiswin.json`, poner la carpeta (ruta completa, sin letra de unidad; en JSON cada `\` va
   doble): `"carpetas_fotos": ["\\\\SERVER-OFIPAPEL\\GEMINISW\\IMAGENES"]`.
2. `python espejo_geminiswin.py --medir-fotos`: escribe `espejo_fotos.txt` (cuántas fotos ve, tipos y 10
   nombres) sin mandar nada.
3. `python espejo_geminiswin.py --fotos`: solo fotos, `fotos_por_pasada` (300) cada vez. Las siguientes
   pasadas del Programador de tareas siguen solas hasta terminar.

Se busca el nombre del campo `IMAGEN` del artículo y, si no tiene, `<código>.jpg/.jpeg/.png/.webp/.gif`.
Fotos de más de `foto_max_bytes` (2,8 MB) no se mandan: se apuntan en el registro. `espejo_fotos.txt` no
se versiona.
