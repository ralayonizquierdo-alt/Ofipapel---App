# Espejo de ContaNet

Encargo de Rober (16/12/2026, notas 614 y 623): una copia de ContaNet (contabilidad) en Supabase, como la de GeminisWin
(`../geminiswin/espejo_geminiswin.py`). Se copia todo, nóminas, NIF e IBAN incluidos (decisión de Rober, nota 623).

ContaNet guarda sus datos en **SQL Server 2022 Express**, en el PC de Mónica: instancia `.\NSSQLEXPRESS`.

## Paso 0: descubrimiento (ahora)

`descubrir_contanet.bat` se lanza con doble clic en el PC de Mónica. Deja `descubrimiento_contanet.txt` con:

- las bases;
- de cada base de ContaNet: tablas, número de filas, columnas, claves, columnas de fecha o rowversion y permisos;
- si hay Python y pyodbc.

Solo lee el catálogo de SQL Server: no lee datos, no escribe y no bloquea a ContaNet.
**El .txt no se sube al repositorio** (es público): lo recoge el Sr. Puente.

## Reglas

- **Solo lectura.** Lo ideal es un login SQL con `db_datareader` y nada más. Su contraseña la pone Rober en un fichero
  local, nunca en notas ni en el repositorio.
- **Nunca procesos de ContaNet:** ni regularizar, ni renumerar, ni cerrar ejercicio, ni copias.
- **No bloquear a Mónica:** consultas cortas tabla a tabla y sin transacciones largas.

## Resultado del descubrimiento (nota 628, 17/12/2026)

En SQL Server solo está `ContaNetSystem` (modelos fiscales, casi vacía). **La contabilidad está en ficheros propios**
en `C:\Users\Usuario\Documents\ContaNet\DATOS\DATOS`: por empresa NN, pares `.NSd` (datos) + `.NSC` (índice) —
`EXTRANN` diario, `IVA01NN` libro de IVA/IGIC, `PLANCNN` plan contable, `DATOSNN`, `NsTraNN`… — con registros de
longitud fija, texto ASCII relleno de espacios e importes en double IEEE little-endian. Se leen con Python estándar
(`struct`), sin pyodbc y sin abrir ContaNet. El plan de SQL de abajo queda sustituido por este.

## Paso 1: muestras para el mapa de campos

`muestras_contanet.bat` (doble clic en MONICA, junto a `puente_reparto.clave`) manda el principio de los ficheros de
la empresa 22, las fichas `.NST` y los CSV exportados en noviembre a la tabla privada `cn_muestra` (solo
administradores) por la función `espejo-cn-ingesta`. Con eso se saca la posición de cada campo, comprobada al
céntimo contra el CSV. `--ver` dice qué mandaría sin mandar nada. Cuando el mapa esté hecho, `cn_muestra` se vacía.

## Paso 2: el espejo (nota 644, 17/12/2026)

`espejo_contanet.py` + `espejo_contanet.bat`, en el PC de Mónica junto a `puente_reparto.clave`.

- Lee **entero** el diario (`EXTRA22.NSd`, registros de 405 bytes) y el plan (`PLANC22.NSd`, 653 bytes), solo
  lectura, y los manda en lotes de 4.000 a `espejo-cn-ingesta` → `fn_cn_ingesta` → `cn_carga`, `cn_apunte`,
  `cn_cuenta` (RLS: solo administradores).
- **Todo o nada:** cada pasada abre una carga; al final se comparan los recuentos. Si no cuadran, la carga se
  descarta y sigue valiendo la anterior. Si cuadran, la anterior pasa a «sustituida» y se borra su copia.
- Mapa de campos y comprobación: ver la cabecera de `espejo_contanet.py` (538 de 540 líneas solapadas iguales que el
  CSV de noviembre; las 2 restantes, asientos modificados después).
- Diario 98 = ventas que vienen de GeminisWin (no son registros borrados).

Uso:

1. `espejo_contanet.bat --ver` → no manda nada; dice registros, raros, debe − haber (tiene que ser 0) y totales por mes.
2. `espejo_contanet.bat` → carga real.
3. Tarea programada: `crear_tarea_espejo_contanet.bat` (una vez, doble clic) → cada día a las 20:00 (decisión de Rober; a las 22:00 el PC suele estar apagado).

Comprobación en el ERP: `select * from fn_cn_cuadre();` compara, mes a mes, el espejo con los asientos de la empresa 2.

## Paso 3: todos los años (segunda fase, 17/12/2026)

En ContaNet cada empresa es un año de un titular, y **hay más de una serie** (nota 686, primera carga completa el 19/12/2026,
23 empresas). Las de Ofipapel se reconocen por el volumen (más de 200.000 apuntes al año):

| Ejercicio | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|---|
| Ofipapel | 01 | 10 | 09 | 11 | 14 | 16 | 18 | 20 | 22 |
| Luis Alayón (según el Sr. Puente; 100–1.700 apuntes) | 02 | 07 | 12 | 13 | 15 | 17 | 19 | 21 | 23 |

Sin identificar: 03 (2019, 40.128 apuntes hasta el 5/12; ¿copia de trabajo?), 04 (2019, 26 apuntes), 05 (2019), 06 y 08 (2020).
El nombre de cada empresa está en `DATOSnn` (sin mapear todavía). **No mezclar series**: `fn_cn_volcar_erp` solo vuelca la 22.

`espejo_contanet.py` ya no lee solo la 22: busca todos los
`EXTRAnn.NSd` de la carpeta y manda cada empresa como una carga aparte (la 22 primero).

- **Solo lo que cambia:** antes de leer pregunta al ERP qué tiene (`{ cn: { estado: true } }`). Una empresa cuyo diario
  tiene la misma fecha que su última carga buena no se remanda: los años cerrados se mandan una sola vez.
- **El ejercicio** sale de las fechas de los apuntes (el año que más se repite).
- **Formato distinto = no se manda:** si más de un 2 % de los registros no se entienden (versión antigua de ContaNet), esa
  empresa no se manda y el log lo dice; las demás siguen. Un diario que no cuadra se manda igual, con aviso.
- `--empresa 21` (solo esa, se puede repetir), `--todas` (también las que no han cambiado), `--ver` (no manda nada).
- La primera pasada manda todos los años y tarda (≈ 70 envíos por año); las siguientes, solo 2026.
- Pendiente: **libro de IGIC (`IVA01nn`) y retenciones (`RET01nn`)**. Su formato no está mapeado: hacen falta muestras
  nuevas (`muestras_contanet.bat`, que ya manda el principio de esos ficheros de la 22).

## Pasos siguientes (plan inicial con SQL, sustituido arriba)

1. **Acceso:** decidir si basta el usuario de Windows o hace falta un login SQL de solo lectura.
2. **Programa** `espejo_contanet.py`, con el mismo patrón que GeminisWin:
   - una pasada cada 10 minutos con lo reciente;
   - un repaso completo de noche que reconcilia los borrados (los asientos se renumeran y se borran);
   - la función `espejo-cn-ingesta` y las tablas `cn_*` en Supabase, con RLS solo para gerencia.
