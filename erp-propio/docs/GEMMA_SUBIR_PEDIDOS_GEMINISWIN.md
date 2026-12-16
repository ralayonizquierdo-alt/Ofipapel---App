# Gemma sube a GeminisWin los pedidos del ERP (4/12/2026)

Cierra el círculo de compras: el ERP hace el pedido → genera el Excel de importación de GeminisWin → el Excel cae en
una carpeta del servidor → **Gemma** (el Cowork del PC de Rober, agente `geminis_pc`) lo importa en GeminisWin
Compras 2-3 veces al día y avisa al ERP de qué compra ha creado. La ficha del pedido en el ERP lo muestra
(«En cola para Gemma» → «En la carpeta de Gemma» → «Subido a GeminisWin por Gemma (compra X)»).

## Cómo llega el Excel a la carpeta

1. En el ERP, botón **Excel GeminisWin** (ficha del pedido, Gestor semanal o Campañas). Si hay artículos sin dar de
   alta, la IA les pone antes una descripción al estilo de los ya dados de alta de la misma familia/marca
   (`expositor-imagen-ia`, modo `descripciones_pedido`); una descripción editada a mano nunca se pisa.
2. El ERP descarga el Excel y además lo deja en la cola (`compra_pedido_gw_envio`, bucket privado `pedidos_gw`).
   Volver a generarlo **sustituye** al anterior si aún no estaba subido; si ya estaba subido, queda como `repetido`
   (solo se archiva, Gemma no lo importa otra vez).
3. El programa de copias del PC de la oficina (`scripts/correo/copiar_correo.py`, cada 15 min) lo copia a la carpeta
   `pedido_gw` y apunta en el ERP la ruta donde lo ha dejado.

### Cambios en `copiar_correo.json` (PC de las copias, una vez)

```json
"carpetas": {
  "...": "las que ya hay",
  "pedido_gw": "P:\\ARCHIVOS OFIPAPEL\\COMPRAS PROVEEDORES (GENERAL)\\PEDIDOS ERP PARA GEMINISWIN"
},
"archivo_compras": "P:\\ARCHIVOS OFIPAPEL\\COMPRAS PROVEEDORES (GENERAL)\\ARCHIVO COMPRAS"
```

- `pedido_gw`: donde Gemma recoge los Excel.
- `archivo_compras` (opcional): archivo general ordenado `PROVEEDOR\TIPO\AAAA-MM` con **todo** lo de compras
  (facturas, plantillas, tarifas, desgloses, propuestas, albaranes y los Excel de pedidos). Las subcarpetas se crean
  solas. Los tipos que se copian los decide el parámetro `correo.copiar_tipos` del ERP.

Hay que copiar al PC la versión nueva de `copiar_correo.py` (la antigua sigue funcionando, pero no copia pedidos).

## Tarea de Gemma: `subir_pedido_erp`

Misma clave que el resto de avisos de Gemma (`C:\Ofipapel\Herramientas\geminio.clave`) y la clave pública del ERP
(`apikey`, la de `inicio.html`). Llamadas a `https://sufxvpiwcncnyltrvoun.supabase.co/rest/v1/rpc/...`.

1. **Pedidos pendientes**: `POST fn_gemma_pedidos_pendientes` con `{"p_clave": "<clave>"}`. Devuelve una lista:
   `envio`, `pedido`, `proveedor` (código GW), `proveedor_nombre`, `fichero`, `rutas` (dónde está el Excel),
   `lineas`, `base` (total sin impuestos), `nuevos` (artículos sin dar de alta), `almacen`, `creado`.
   Lista vacía → avisar `fn_agente_informar` con «Sin pedidos del ERP que subir» y terminar.
2. Para cada pedido, en **GeminisWin → Compras** (mismo procedimiento que la skill
   `importar-pedidos-informatica-geminiswin`; nunca `open_application` con GeminisWin):
   1. **Nuevo**, código de proveedor `proveedor` + Tab. Comprobar que el nombre que sale coincide con `proveedor_nombre`.
   2. Clic derecho en el fondo del formulario → **Importar Datos** → `...` → el fichero de `rutas`.
   3. Configuración de importación: **«Libros y Nuevos»** (confirmada por Rober el 16/12/2026; NO es «1) Importa Compras TOTAL», que es la de informática). **Procesar**; a
      «¿guardar la configuración?» → **No**.
   4. Validar: nº de líneas = `lineas` y base = `base` (±0,05 €). Si no cuadra → **no guardar**, cerrar sin guardar y
      avisar con error.
   5. Guardar (disquete) y anotar el **nº de compra** que da GeminisWin.
3. **Avisar al ERP** de cada pedido: `POST fn_gemma_pedido_subido` con
   `{"p_clave": "<clave>", "p_envio": <envio>, "p_ok": true, "p_compra_gw": "<nº compra>", "p_resultado": "12 líneas, 345,67 €"}`.
   Si falla: `"p_ok": false` y en `p_resultado` el motivo («no cuadra la base: 340,10 frente a 345,67»). El pedido queda
   en error en el ERP y no se reintenta solo: hay que volver a generar el Excel.
4. Los Excel **no se mueven ni se borran** de la carpeta: el estado vive en el ERP.

Artículos nuevos (`nuevos` > 0): el Excel ya lleva su descripción, familia y marca. Si GeminisWin no los da de alta
al importar, avisar con `p_ok: false` y el motivo; no darlos de alta a mano sin que lo diga Rober.

### Primera vuelta (con Rober delante)

- Confirmar **qué configuración de Importar Datos** vale para el Excel del ERP (hoja `fichero`, cabecera en la fila
  12, líneas desde la 13, fila TOTAL al final). Confirmada: **«Libros y Nuevos»** (la de informática,
  «1) Importa Compras TOTAL», no vale para estos).
- Hacer 1 pedido de prueba completo y comprobar en el ERP que la ficha pasa a «Subido a GeminisWin por Gemma».

### Tarea programada en Cowork (PC de Rober)

Cinco veces al día, laborables, **9:00, 11:00, 14:00, 16:00 y 19:00** (Rober, 16/12/2026). Prompt:

> Eres Gemma. Sigue `erp-propio/docs/GEMMA_SUBIR_PEDIDOS_GEMINISWIN.md`, apartado «Tarea de Gemma: subir_pedido_erp»:
> pide al ERP los pedidos pendientes con la clave de `C:\Ofipapel\Herramientas\geminio.clave`; para cada uno,
> impórtalo en GeminisWin Compras desde el Excel de su ruta, valida líneas y base, guarda solo si cuadra y avisa al ERP
> con el nº de compra o con el motivo del fallo. No toques nada más de GeminisWin, no muevas los Excel y no pongas
> datos de clientes ni importes en los avisos públicos.

## Miquelrius → Apli

Ya no se compra a Miquelrius: se compra y factura por Apli. En el ERP, las fichas 05570 y 05571 pasan solas a las de
Apli (05520 y 05521) al importar pedidos y en lo que lee E-milio (`compra_proveedor_grupo.pasa_a`,
`fn_proveedor_vigente`). **Darlas de baja hay que hacerlo en GeminisWin**: el espejo del ERP copia de allí el
estado del proveedor y desharía una baja hecha solo en el ERP.
