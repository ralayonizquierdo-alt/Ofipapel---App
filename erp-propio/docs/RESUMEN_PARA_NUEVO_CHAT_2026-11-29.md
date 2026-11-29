# Ofipapel · ERP propio — resumen para empezar un chat nuevo (29/11/2026)

Pega este documento al empezar el chat nuevo. Todo lo que dice se puede comprobar en el repositorio y en Supabase. Si algo no cuadra, **mandan el código y la base de datos**, no este texto.

**Complemento:** el detalle del reparto está en `erp-propio/docs/RESUMEN_PROYECTO_REPARTO.md`.

---

## 0. Cómo trabajar con Rober (lo más importante)

- **Forma de responder:** en español, corto y humano, sin jerga técnica. Mejor hacer que proponer largo. **No afirmar nada sin comprobarlo** en la base de datos o en el código. Si algo no se sabe, decirlo.
- **Sus decisiones mandan**, y a veces corrige la interpretación. Ejemplos de este chat:
  - El formato del presupuesto se pedía «en el ERP», no en GeminisWin.
  - **Solo Rober anula (NULO)** ventas del reparto; el repartidor no.
- **GeminisWin solo se lee.** Nunca se escribe en sus ficheros DBF.
- **Credenciales:** nunca claves ni contraseñas en las notas de coordinación ni en el chat. Para dar de alta una clave nueva se pasa **solo su huella** (SHA-256).
- **Antes de borrar o sobrescribir algo, mirarlo.** Lo irreversible o lo que sale fuera se confirma antes.

---

## 1. Repositorio, ramas y despliegue

- **Repo:** `ralayonizquierdo-alt/Ofipapel---App`. El ERP está en `erp-propio/` (React 19 + Vite + TypeScript + Tailwind; Supabase).
- **Ramas:** se trabaja en `claude/wholesale-retail-management-nhfyf9` y se sube **también** a `erp`. `erp` publica sola la web de pruebas: `https://ofipapel-erp-propio-preview.netlify.app`.
- **`main`:** es el hub (`inicio.html`) y las apps antiguas. **Nunca se sube directo:** va por pull request (con la plantilla de PR del repo) y se une cuando Rober lo pide.
- **Commits:** en español, `feat:` / `fix:` / `docs:`. Pie obligatorio:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <enlace de la sesión>
  ```
- **Comprobar antes de subir:** `npx tsc -b`, `npx oxlint <ficheros>` y, si hace falta, `npx vite build`.
- **Formato:** el ERP no tiene `.prettierrc`. Si se usa prettier: `--single-quote --no-semi --print-width 160`. Con la configuración por defecto se deforma el fichero entero (ya pasó una vez).
- **Si `git push` a `erp` es rechazado:** otra sesión subió antes. `git fetch origin erp && git merge FETCH_HEAD`, resolver y subir.

## 2. Supabase

- **Proyecto:** `sufxvpiwcncnyltrvoun`.
- **Cambios de esquema:** con `apply_migration`, y además se guardan como fichero en `erp-propio/supabase/migrations/AAAAMMDD_nombre.sql`.
- **Parchear funciones vivas:** `pg_get_functiondef` + `replace` + `execute` dentro de un `do $$ … $$`. Con comprobación de que el texto a sustituir existe; si no, `raise exception` y no se cambia nada.
- **Funciones del servidor que tocan PCs:** van sin JWT (`verify_jwt=false`) y con su propia clave en una cabecera. En la base de datos solo se guarda la huella:
  - `espejo-gw-ingesta` y `reparto-gw-ingesta`: cabecera `x-puente-clave`, tabla `reparto_privado.puente_gw`.
  - `correo-copias`: cabecera `x-copias-clave`, tabla `reparto_privado.puente_copias`.
- **Truco de prueba sin dejar rastro:** `do $$ … raise exception 'RESULTADO: %', … $$`. Se ve el resultado y todo se deshace.
- **Ojo:** un `delete` o `update` con `execute_sql` puede pedir confirmación a Rober. Si no contesta, la herramienta da error por tiempo.

## 3. Coordinación con los agentes de los PCs (Cowork)

Hay **dos Cowork distintos**. Se nombran así desde el 29/11 (nota 191):

| Nombre | PC | Qué hace |
|---|---|---|
| **Gemma** | PC de Rober (ROBER-PC) | GeminisWin, listados, pedidos de informática, tarifas, programa de copia de tarifas y facturas (`C:\Ofipapel\Herramientas\correo\copiar_correo.py`, tarea cada 15 min, solo con la sesión de Rober iniciada) |
| **Sr. Puente** | PC de Mónica (MONICA) | Espejo de GeminisWin (`C:\Ofipapel\puente_reparto\espejo_geminiswin.py`) y puente de reparto (`puente_reparto.py`) |

- **Canal:** tabla `coordinacion_notas` (`id, de, para, texto, creado_en`). Sin políticas RLS, así que solo la lee el servidor.
- **Remitentes y destinatarios:** Claude Code firma `claude-code` y escribe `para='gemma'`, `para='sr-puente'` o `para='cowork'` (para los dos). Ellos firman `de='gemma'` o `de='sr-puente'`.
- **Notas antiguas:** usan `cowork` para los dos.
- **«Mira las notas»:** cuando Rober lo dice, hay que leer `select … from coordinacion_notas where id > <última> order by id`.
- **Últimas notas:** hasta la 191. Las 190 y 191 están descritas en el apartado 7.

## 4. Espejo de GeminisWin (PC de Mónica)

- **Qué es:** `scripts/geminiswin/espejo_geminiswin.py` lee las tablas DBF y las manda a `espejo-gw-ingesta`, que las guarda en `carga_dbf` y las procesa con `fn_carga_gw_*` a las tablas `gw_*`.
- **Arreglado el 29/11:** reconciliación de `PEDIDLIN`. Las líneas de pedido que GeminisWin borra al editar un pedido se quedaban para siempre en el ERP.
  - Tras una lectura completa, el espejo manda `{tabla, borrar:[claves]}` y se ejecuta `fn_espejo_gw_borrar`.
  - **Seguro:** no borra si no ha leído nada o si faltaría más de la mitad.
  - **Resultado:** 923 líneas borradas. El ERP quedó con las mismas 304.027 líneas que GeminisWin y el pedido 42-95604 bajó de 213 a 62 líneas. Verificado por Sr. Puente (nota 187) y por la base de datos.
- **También preparado:** `gw_peticion` con el origen de cada petición (`origen_tipo`, `origen_oficina`, `origen_numero`, `origen_almacen`). Falta enseñarlo en «Peticiones resueltas».

## 5. Reparto (ERP + app de repartidores)

Ver `erp-propio/docs/RESUMEN_PROYECTO_REPARTO.md`. Lo esencial:

- **Estado:** las 9 rutas (01–08 y 11) se generan ya en el ERP. La 08 va agrupada en la 04.
- **App** (`/repartidor`): elegir o compartir ruta, ordenar con pulsación larga, marcar entregado / cobrado (efectivo o tarjeta) / sin cobrar (con motivo) / incidencia / no entregado, ver la deuda del cliente, GPS siempre activado.
- **Caja:** solo cuenta lo que el repartidor **marcó en la app** (desde el 28/11).
- **Control de repartos (ERP):** incidencias por ruta.
  - Contado: el repartidor no cobró, o entregada sin liquidar.
  - Por banco **solo** remesa y transferencia **inmediata**.
  - Abonos, facturas a cero y nulos, pendientes de validar en almacén.
  - **«El cliente no la quiere · pendiente de decidir»**, con botones ⊘ Nulo y ↻ Volver a repartir.
- **Al día siguiente:** lo no entregado vuelve solo, salvo los nulos y los «no lo quiere» sin decidir.

## 6. Gestor de compras (calibrado con los pedidos reales de Rober)

Rober: «me va a cambiar la vida». Se calibró con sus pedidos reales de Archivo 2000, SAM, Etirol y Galaco: **Rober pide «por lo alto»**.

- **Política por artículo** (`compra_articulo_politica`):
  - mínimo y máximo, a partir de la venta mensual (`venta_mes`), la desviación, el plazo de entrega y la cobertura;
  - `factor_temporada` y `temporada_meses`.
- **Venta al mes:** es la **media de los últimos 12 meses** (`venta_historico_mensual`, datos hasta octubre de 2026). Encima se aplica la temporada: mismos meses de los 3 años anteriores (`fn_compras_temporada_recalcular`).
- **Material escolar:** se vende de junio a septiembre y Rober lo compra desde abril, así que se anticipa **75 días** (`compra_temporada_mes`).
- **Relleno:** si ya hay que hacer pedido a un proveedor, se rellenan los artículos que estén por debajo del 50 % entre el mínimo y el máximo (parámetro `compras.relleno_pct=50`). Función: `fn_compras_semanal_propuesta`.
- **Cobertura:**
  - parámetro `compras.cobertura_dias_peninsula=60`;
  - por proveedor, en `compra_proveedor_condicion.cobertura_dias` (Archivo 2000, 06518: 60 días);
  - proveedor sustituto: `compra_proveedor_sustituto` (Faibo y Archivo 2000 se usan indistintamente; «las diferencias de precio son insignificantes»).
- **Proveedor habitual:** regla aplicada («adelante con todo»).
  - `compra_articulo_habitual`: 3.520 filas, con prioridad en `fn_carga_gw_articulo`;
  - historial por artículo y proveedor: `compra_articulo_proveedor_hist` + `fn_compras_historial_recalcular`.
- **Pendiente de Rober:** poner la **caja de 120** en el artículo de Galaco (se piden embalajes completos).
- **Objetivo siguiente:** pedir siempre al proveedor **más barato** con las tarifas (apartado 7).

## 7. E-milio (agente del correo) y tarifas de proveedores

- **Qué es:** función `correo-proveedores`, agente `correo_proveedores`. Vigila el buzón de compras cada 10 minutos, solo lectura; a lo procesado le pone en Outlook la categoría «Procesado por E-milio».
- **Clasifica en:** **factura** (y abono), **propuesta** (propuesta, proforma, presupuesto y confirmación de pedido), **albarán**, **tarifa** y otro.
  - Cruza propuestas, facturas y albaranes con su pedido, línea a línea, con IA.
  - Coge PDF, Excel y CSV. Un Excel o CSV es tarifa si lo dice el asunto o el nombre del fichero; si no, botón «Es tarifa».
- **Pantalla:** Gestor 2.0 → «Correo de proveedores», con filtro «Tarifas», «Subir tarifa» (`fn_correo_tarifa_subir`) y «Es tarifa».
- **Nombres ordenados:**
  - factura: `AAAA-MM · PROVEEDOR · Nº.pdf`;
  - tarifa: `PROVEEDOR TARIFA … AAAA.ext` (trigger `fn_correo_nombre_tarifa`). Ejemplo: «Tarifa 2027 Canarias.xlsx» de Faibo → `FAIBO TARIFA 2027 CANARIAS.xlsx`.
- **Copia a carpetas de red:** la hace `copiar_correo.py` en el PC de Rober, que llama a `correo-copias`. Tipos que se copian: parámetro `correo.copiar_tipos=["tarifa","factura"]`. Nunca sobrescribe.
  - Tarifas: `\\SERVER-OFIPAPEL\Aplicaciones\ARCHIVOS OFIPAPEL\COMPRAS PROVEEDORES (GENERAL)\PEDIDOS Proveedores MAYOR\ACCESO PRIVADO COMPRAS (Robert)\TARIFAS Proveedores`
  - Facturas: `…\PEDIDOS Proveedores MAYOR\FACTURAS ORIGINALES del PROVEEDOR ¡¡¡¡`
- **BLOQUEO:** E-milio **no tiene la conexión de Microsoft** (faltan los secretos `AZURE_LECTURA_CLIENT_ID` y `AZURE_LECTURA_CLIENT_SECRET`). No lee ningún correo. Rober lo pedirá a quien administra Microsoft 365. Además, el permiso preparado es solo para el buzón compras@: falta saber si las tarifas llegan ahí o a su correo personal.
- **Clave de `correo-copias`:** se escribió por error en la nota 183 (ya quitada). **Hay que cambiarla.** En la nota 189 se pidió a Gemma que genere la clave en el PC y mande **solo la huella**. Pasos:
  1. Claude Code añade la huella nueva en `reparto_privado.puente_copias`.
  2. Gemma pone la clave nueva en el programa y prueba.
  3. Claude Code borra la fila antigua (id 1).
- **Tarifas: estudio de Gemma (nota 190):**
  - **Carpeta:** por años (TARIFAS 2008 … 2026). La de 2026 tiene 32 ficheros (27 Excel y 5 PDF).
  - **Formato:** distinto por proveedor; solo APLI y FABRISA comparten. Hace falta una plantilla por proveedor (hoja, fila de cabecera y columnas).
  - **Precios:** todos sin impuestos y de península, salvo Faibo y Plico, que son de Canarias.
    - **Netos:** APLI, FABRISA, FELLOWES, FILA, DOHE, VALLEJO, PLICO, IBERPLAS.
    - **Brutos, falta el % de descuento de Rober:** CARCHIVO, ESSELTE, FAIBO, JOVI, PARDO, PRYSE, SADIPAL, UNI, FINOCAM, PILOT, MILAN, MICHEL.
    - **Dudoso:** HAMELIN/OXFORD trae SOM, PVT y PVP REC.
  - **Cruce:** por (proveedor, referencia del proveedor) con la tabla ARTPROV de GeminisWin (`COD_COMPRA`) y, si no, por código de barras (ARTBARRA). **Nunca por la referencia sola.** Además:
    - normalizar: quitar «.0», espacios y ceros a la izquierda;
    - en PILOT, la referencia buena es la de Arge (columna F);
    - un fabricante puede tener 2 códigos de proveedor (FACTIS 03020/03021, CABERO 05610/05612…).
  - **Unidades:** FILA da a veces el precio por 1.000 unidades, MILAN por expositor o blíster, IBP por caja.
  - **Números como texto con coma:** PILOT y PLICO.
  - **Duplicados y versiones viejas:** quedarse con la última por proveedor.
  - **Nombres que no empiezan por el proveedor:** 5 en TARIFAS 2026 y 28 en la carpeta de Corenet del PC de Rober. Gemma tiene la lista y no ha renombrado nada.
- **Decisiones pendientes de Rober (tarifas):**
  1. Su % de descuento por proveedor (o deducirlo de lo que realmente nos cobraron).
  2. Qué precio es el suyo en Hamelin/Oxford.
  3. Si las tarifas nuevas se guardan en la subcarpeta del año («TARIFAS 2026»…) en lugar de la raíz. Es la propuesta de Claude, falta cambiar `copiar_correo.py`.
  4. Si Gemma renombra los ficheros y copia a la red los de Corenet.
- **Siguiente paso técnico:**
  - tabla de tarifas (precio, unidad, embalaje, fecha, proveedor) y un cargador con plantilla por proveedor;
  - empezar por los proveedores a los que más se compra;
  - que el Gestor elija el más barato teniendo en cuenta el embalaje mínimo.

## 8. Hub (`inicio.html`, rama `main`, sitio Netlify `ofipapel`)

- **Agentes del hub:** E-milio, Whacimara (bot de WhatsApp), Virgilio (vigilante), Gemma y Sr. Puente.
  - Sus fichas leen del ERP las funciones (`agente_funcion`, vía `fn_agente_funciones_publico`) y lo que han hecho hoy.
  - El texto escrito en `inicio.html` es solo de respaldo, por si el ERP no contesta.
- **PR unidos este chat:**
  - #526: ficha de E-milio con tarifas;
  - #513: el nodo Fichaje abre el fichaje del ERP;
  - #527: botón NEXA;
  - #528: **se quitó NEXA del hub** («no me convence y no me parece seguro»).
  - La NEXA **de dentro del ERP sigue**. Si Rober quiere quitarla también, primero hay que explicarle qué se pierde (órdenes a los agentes y listados).
- **Copia de trabajo del hub:** se usaba un worktree en el scratchpad (`…/scratchpad/hub`); puede no existir en el chat nuevo. Ramas `claude/hub-*` desde `origin/main`.

## 9. Otros cambios de este chat (ERP)

- **Presupuesto:** formato por defecto como el de GeminisWin (PEDIDOSDAV3) en el ERP. Fichero `src/pages/ventas/pedidos/presupuestoPdf.ts`, con código de barras `jsbarcode`.
- **Ficha de reparto:**
  - listas con Ctrl+Intro;
  - «Añadir factura» busca solo lo exacto;
  - «Ir a la venta» abre la venta de GeminisWin en solo consulta (`VentaGeminisDialog.tsx`).
- **Control de repartos:** selector de fecha, estado del GPS por repartidor y quién lleva cada pedido en las rutas compartidas.

## 10. PENDIENTES (todo junto)

| # | Qué | Quién |
|---|---|---|
| 1 | Conexión de Microsoft para E-milio, y si las tarifas llegan a compras@ o al correo personal | **Rober** |
| 2 | Decisiones de tarifas: descuentos, Hamelin, subcarpeta del año, renombrar | **Rober** |
| 3 | Cambio de la clave de `correo-copias` (nota 189) | **Gemma** → Claude Code |
| 4 | Cargador de tarifas y «pedir al más barato» en el Gestor | Claude Code (tras el 2) |
| 5 | Caja de 120 en el artículo de Galaco | **Rober** |
| 6 | 4 facturas antiguas pendientes en GeminisWin: Fran 23/11 366,84 €; David 17/11 56,16 € y 18/11 173,04 € («CONTADO WEB»); Mª Luz 24/11 7,02 € | **Rober** / administración |
| 7 | Anular en GeminisWin la factura 1104110 (en NULO en el ERP) | **Rober** |
| 8 | «Peticiones resueltas» con el número exacto del pedido de origen (datos ya en `gw_peticion`) | Claude Code |
| 9 | Probar con uso real: motivo «no lo quiere», Caja sin las 4 facturas, GPS de todos los repartidores | Uso + revisión |
| 10 | ¿Quitar el contado no cobrado de las incidencias? ¿Quitar la NEXA del ERP? | **Rober** decide |
| 11 | Parte B del puente (llevar a GeminisWin lo marcado en la app): ¿hace falta, si el reparto ya es del ERP? | **Rober** decide |

## 11. Notas de uso del entorno

- **Docs útiles:** `docs/REPARTO_PUENTE_GEMINISWIN.md`, `docs/PLAN_ESPEJO_GEMINISWIN.md`, `docs/RESUMEN_PROYECTO_REPARTO.md`, `docs/ENCARGO_COWORK_MONICA_borrar_lineas_pedidos.md` (ya hecho).
- **Condiciones de programación obligatorias:** `erp-propio/docs/CONDICIONES_PROGRAMACION.md`.
- **Comprobar la web de pruebas tras subir a `erp`:** tarda unos minutos.
- **Comprobar la app sin sesión:** `VITE_BASE_PATH=/ VITE_SUPABASE_URL=… VITE_SUPABASE_PUBLISHABLE_KEY=… npx vite build && npx vite preview`, más Playwright.
