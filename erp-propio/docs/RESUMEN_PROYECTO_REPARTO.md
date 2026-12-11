# Proyecto REPARTO — resumen para empezar un chat nuevo

**Fecha:** 29/11/2026 · **Dueño:** Rober (Ofipapel) · Preparado por Claude Code a partir del repositorio y de la base de datos.

Pega este documento al empezar un chat nuevo. Todo lo que dice se puede comprobar en el repositorio y en Supabase. Si algo no cuadra, **mandan el código y la base de datos**, no este texto.

---

## 1. Objetivo

Sacar el **reparto** de GeminisWin y llevarlo al ERP propio, con una **app de móvil para los repartidores**:

- Que la oficina **genere y cierre los repartos** desde el ERP, ruta a ruta.
- Que cada repartidor marque en el móvil lo que entrega, cobra o no entrega, con su posición GPS.
- Que la **Caja** cobre a cada repartidor lo que dice haber cobrado (liquidación).
- Que las **incidencias** (no cobradas, abonos, nulos, «no lo quiere») se resuelvan en Control de repartos.

**Lo que NO se ha movido:** las ventas, las facturas y los cobros **siguen en GeminisWin**. El ERP los lee con dos programas «puente» en el PC de Mónica. El reparto es control interno: GeminisWin no necesita saber nada de él.

---

## 2. Dónde está todo

### Repositorio

- **Repo:** `ralayonizquierdo-alt/Ofipapel---App`, carpeta `erp-propio/` (React 19 + Vite + TypeScript + Tailwind; backend Supabase).
- **Ramas:** se trabaja en `claude/wholesale-retail-management-nhfyf9` y se sube **también** a `erp`. La rama `erp` publica sola la web de pruebas del ERP en Netlify: `https://ofipapel-erp-propio-preview.netlify.app`. **Nunca se sube a `main`** (`main` es el hub y las apps antiguas y va por pull request).
- **Commits:** en español, estilo `feat:` / `fix:`. Pie: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` y la línea `Claude-Session`.
- **Supabase:** proyecto `sufxvpiwcncnyltrvoun`. Los cambios de base de datos se aplican con migraciones (`apply_migration`) y además se guardan como fichero en `erp-propio/supabase/migrations/`.

### Ficheros del reparto

| Parte | Fichero | Qué es |
|---|---|---|
| App de repartidores | `src/reparto-app/RepartoApp.tsx` | `/repartidor`. Pública, entra con nombre + PIN, sin cuenta del ERP. Vistas: repartidor, OFICINA (supervisor) y CAJA. |
| API de la app | `src/reparto-app/api.ts` | Llamadas `fn_app_rep_*`, cola sin conexión y caché. |
| Reglas de cobro | `src/reparto-app/porCobrar.ts` | Qué sale en «Por cobrar» e incidencias. Compartido por la app y el ERP para que enseñen lo mismo. |
| Panel y mapa | `src/reparto-app/PanelReparto.tsx` | Seguimiento de rutas y mapa, usado en el ERP y en la TV. |
| TV de pedidos | `src/reparto-app/RepartoTv.tsx` | `/reparto-tv`, `/tv` y `/reparto-pantalla`. |
| Fichaje | `src/reparto-app/FichajeApp.tsx`, `fichaje.ts` | `/fichaje`. Para fichar, también desde la app. |
| Otros | `avisoUbicacion.ts`, `operativaReparto.ts`, `municipiosTenerife.ts` | GPS, ayudas de la operativa y municipios. |
| ERP · Control de repartos | `src/pages/ventas/repartos/ControlRepartosHoy.tsx` | Pantalla principal de la oficina: rutas del día (con selector de fecha), pedidos, incidencias, GPS, generar, mapa, PIN y TV. |
| ERP · Generar repartos | `src/pages/ventas/repartos/GenerarRepartosPage.tsx` | Se abre dentro de Control. Propuesta por ruta, generar y cerrar. |
| ERP · Ficha de reparto | `src/pages/ventas/repartos/RepartoFichaPage.tsx` | Estilo GeminisWin. Añadir factura (buscador exacto), listas con Ctrl+Intro, «Ir a la venta». |
| ERP · Venta de GeminisWin | `src/pages/ventas/repartos/VentaGeminisDialog.tsx` | Ver una venta de GeminisWin (solo consulta). |
| Puente de reparto | `scripts/geminiswin/puente_reparto.py` | PC de Mónica. Lee REPARTOS, REPARLIN, VENTAS, FACTURAS, CLIENTES y CLISUCUR (solo lectura) y los manda a `reparto-gw-ingesta`. |
| Espejo de GeminisWin | `scripts/geminiswin/espejo_geminiswin.py` | PC de Mónica. Copia tablas de GeminisWin al ERP (`espejo-gw-ingesta`). |
| Funciones del servidor | `supabase/functions/reparto-gw-ingesta`, `espejo-gw-ingesta` | Sin JWT, con la cabecera `x-puente-clave` (en la base de datos solo está su huella). |
| Documentación | `docs/REPARTO_PUENTE_GEMINISWIN.md`, `docs/PLAN_ESPEJO_GEMINISWIN.md` | Diseño del puente (partes A, B y C) y del espejo. |
| Migraciones | `supabase/migrations/2026110*_reparto_*.sql` … `20261128_reparto_no_lo_quiere.sql` | Unas 85. La primera es `20261103_reparto_app.sql`. |

### Base de datos (lo principal)

- **Tablas:** `reparto`, `reparto_linea`, `reparto_gw_venta`, `reparto_gw_pasada`, `reparto_liquidacion`, `reparto_traspaso`, `reparto_compartido`, `reparto_gps_estado`, `reparto_cambio_ruta`, `repartidor`, `ruta_reparto`. Lo privado va en el esquema `reparto_privado`.
- **Estados de `reparto_linea.estado`:** `pendiente`, `viene_anterior`, `entregado`, `no_entregado`, `liquidado`, `anulado`, `devuelto`.
- **Columnas clave de `reparto_linea`:**
  - entrega: `entregado_en`, `intento1_en` / `intento2_en`, `motivo_no_entrega`, `motivo_no_cobro`, `incidencia`;
  - cobro: `cobro_medio` (efectivo / tarjeta), `liquidacion_id`;
  - nulos: `nulo_en`, `nulo_motivo`, `nulo_validado_en`; abonos: `abono_validado_en`;
  - quién: `marcado_por`, `asignado_a`;
  - posición: `marcado_lat` / `marcado_lng`;
  - «no lo quiere»: `reenviar_en`.
- **Parámetros** (`parametro`, clave `reparto.*`):
  - `erp_rutas`: rutas que genera el ERP;
  - `puente_gw_rutas`, `puente_gw_ventas`, `puente_gw_ignorar`;
  - `erp_tienda` (`47`; los repartos del ERP van del 900001 en adelante);
  - `erp_tiendas_venta` (`["54"]`), `erp_dias` (7);
  - `erp_ruta_agrupa` (`{"08":"04"}`: la 08, Otras islas, va en la 04);
  - `tv_ocultar_rutas`, `tv_historico_gw`.
- **Funciones:**
  - app: `fn_app_rep_*` (entrar, lineas, marcar, liquidar, gps…);
  - ERP: `fn_reparto_erp_*` (panel, generar, cerrar, quitar, anadir_factura, ruta);
  - Control: `fn_reparto_control_*`, `fn_reparto_linea_nulo`, `fn_reparto_nulo_validar`, `fn_reparto_abono_validar`, `fn_reparto_cambiar_ruta`, `fn_reparto_no_quiere_reenviar`;
  - propuesta de reparto: `reparto_privado.erp_candidatas(fecha)`.

---

## 3. Cómo funciona hoy (circuito)

1. **GeminisWin → ERP.** El puente, en el PC de Mónica cada 5 minutos de 8:00 a 19:00, manda las ventas nuevas con su ruta y dirección (`reparto_gw_venta`). Ruta de cada venta: la de la venta, si no la de la sucursal, si no la de la ficha del cliente.
2. **Generar.** En **Control de repartos → Generar repartos**, por ruta:
   - **Propuesta:** las ventas «nuevas» de los últimos 7 días con ruta más las que vienen del reparto anterior. Corte a las 15:00 del día anterior: lo posterior sale al final, sin marcar.
   - **Generar** cierra el reparto anterior de la ruta y crea el del día.
   - **Repartidor:** sin asignar; cada repartidor coge su ruta en la app.
   - **Estado actual:** las 9 rutas (01–08 y 11) se generan ya en el ERP. La 08 va agrupada en la 04.
3. **App del repartidor** (`/repartidor`, nombre + PIN; hay que haber fichado la entrada):
   - **Elegir ruta** o **compartirla** con otro repartidor; cada pedido muestra quién lo lleva, con el filtro «Solo los míos».
   - **Ordenar y comprobar:** arrastrar con pulsación larga en cualquier parte de la fila. El orden se aprende.
   - **Marcar cada pedido:**
     - entregado y cobrado (efectivo o tarjeta);
     - entregado sin cobrar, con motivo: paga por transferencia, sin dinero, no está quien paga, importe, ya pagado, se descuenta de un abono, otro;
     - incidencia: faltan, devuelve, no corresponde, otro;
     - no entregado: nadie contesta, dirección, ausente, cerrado, sin tiempo, **el cliente no lo quiere**, otro.
   - **Deuda del cliente:** todas las facturas pendientes del cliente, la lleve quien la lleve.
   - **Pasar un pedido a otra ruta:** el pedido se mueve a la ruta de destino.
   - **GPS siempre activado**, sin preguntar (los móviles son de la empresa). Envía posición cada ~10 s. Si el permiso del móvil está quitado, sale un aviso rojo con cómo activarlo. El estado del GPS de cada uno se ve en Control.
4. **Caja** (app, usuario CAJA): cobra a cada repartidor lo que **marcó en la app** como cobrado. Separa efectivo y tarjeta. «Liquidar» registra la liquidación, que se puede deshacer en 7 días, y manda justificante por WhatsApp. «Cobradas · falta apuntar en GeminisWin» avisa de lo liquidado que sigue pendiente allí.
5. **Control de repartos** (ERP): rutas del día (o de otra fecha), pedidos por ruta, comprobado, pasar a otra ruta, anular (NULO), GPS, mapa, PIN de la app, enlace de la TV. **Incidencias** por ruta y «Todas las incidencias»:
   - **Contado:** el repartidor no cobró, o entregada sin liquidar todavía.
   - **Por banco, solo lo inmediato:** remesa inmediata y transferencia inmediata. Confirming, pagarés, crédito y todo lo que va a 30, 60, 75… días **no sale**.
   - **«El cliente no la quiere · pendiente de decidir»:** botones ⊘ Nulo y ↻ Volver a repartir. Solo la oficina decide; el repartidor solo informa.
   - **Abonos y facturas a cero** pendientes de validar en almacén.
   - **Nulos** pendientes de validar.
6. **Al día siguiente:** lo no entregado y lo entregado con incidencia **vuelve solo** a la propuesta del reparto siguiente («viene del anterior»). **Excepciones:** los nulos y los «no lo quiere» sin decidir no vuelven.
7. **TV de pedidos:** rutas y mapa alternando, con el total histórico de GeminisWin.

---

## 4. Cambios recientes (26–29/11/2026)

- **Listas y fechas:** Ctrl+Intro para abrir listas en la ficha de reparto. Selector de fecha en Control para ver repartos de días anteriores.
- **«Añadir factura»:** solo enseña lo que se busca (número exacto, tienda-número, cliente, nombre). Se arregló que respuestas atrasadas pisaran la búsqueda.
- **Deuda del cliente** en la app y motivo de no cobro «se descuenta de un abono». Se arregló el error `deuda_clientes(bigint)` que impedía cargar la app.
- **Arrastrar** pedidos con pulsación larga en toda la fila.
- **GPS** sin pedir consentimiento en la app, con aviso si el permiso del móvil está quitado, y estado del GPS en Control.
- **Rutas compartidas** entre dos repartidores: cada pedido indica quién lo lleva, y la Caja separa por quién marcó.
- **Traspasos:** el pedido pasado a otra ruta aparece en la ruta de destino.
- **«Ir a la venta»:** abre la venta de GeminisWin en solo consulta.
- **Incidencias:**
  - pasan al día siguiente; solo se validan abonos y facturas a cero;
  - por banco solo remesa y transferencia inmediata (28/11);
  - nuevo motivo **«El cliente no lo quiere»**: no pasa al día siguiente y la oficina elige Nulo o Volver a repartir (28/11).
- **Caja:** solo cuenta lo marcado por el repartidor en la app (28/11). Antes sumaba entregas dadas por buenas desde GeminisWin u oficina sin cobro declarado: 603,06 € de David, Fran y Mª Luz.

---

## 5. Pendiente

| # | Qué | Quién / de qué depende |
|---|---|---|
| 1 | **Probar con uso real:** el motivo «no lo quiere» (que salga en incidencias), la Caja sin las 4 facturas antiguas y el aviso de GPS de todos los repartidores (hasta ahora solo se vio funcionar el de Juan). | Uso diario + revisión |
| 2 | **4 facturas antiguas pendientes en GeminisWin:** Fran 23/11 (366,84 €), David 17/11 (56,16 €) y 18/11 (173,04 €, las dos «CONTADO WEB»), Mª Luz 24/11 (7,02 €). ¿Cobradas sin apuntar o sin cobrar? | Rober / administración |
| 3 | **Factura 1104110** (Supermercado San Eugenio): en NULO en el ERP (reparto 47-900030); falta anularla en GeminisWin. | Rober |
| 4 | **Parte B del puente:** pasar a GeminisWin lo marcado en la app. Hoy no se hace porque el reparto ya es del ERP; decidir si hace falta. | Decisión de Rober |
| 5 | **Contado no cobrado en incidencias:** se dejó. ¿Quitarlo? | Decisión de Rober |
| 6 | **Espejo, líneas de pedido borradas:** instalado el 29/11 en el PC de Mónica. Falta la primera reconciliación (pedido 42-95604 de 213 a ~70 líneas). Afecta al Gestor de compras, no al reparto. | Cowork de Mónica (nota 184) |

---

## 6. Reglas de trabajo con Rober (importante)

- **Respuestas cortas y humanas,** en español, sin jerga. Mejor acción que propuestas largas. **No afirmar nada sin comprobarlo** en la base de datos o el código.
- **El único que anula (NULO) es Rober,** no el repartidor.
- **GeminisWin solo se lee.** Nunca se escribe en sus ficheros.
- **Lo que pasa en el PC de Mónica** (puente y espejo) lo hace su Cowork. Los encargos van por escrito en `coordinacion_notas` (`de` / `para`: `claude-code` / `cowork`). El Cowork del PC de Rober es otro distinto.
- **NEXA:** Rober la quitó del hub el 28/11 («no me convence y no me parece seguro»). En el ERP sigue.
- **Comprobaciones rápidas:**
  - `select * from reparto_gw_pasada order by id desc limit 20;` (pasadas del puente);
  - `reparto_privado.por_cobrar(true,false)`, `reparto_privado.no_quiere_pendientes()`;
  - `select count(*) from reparto_privado.erp_candidatas(current_date);`.
