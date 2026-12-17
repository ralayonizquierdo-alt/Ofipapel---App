# Espejo de ContaNet (en preparación)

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

## Pasos siguientes (plan inicial con SQL, sustituido arriba)

1. **Acceso:** decidir si basta el usuario de Windows o hace falta un login SQL de solo lectura.
2. **Programa** `espejo_contanet.py`, con el mismo patrón que GeminisWin:
   - una pasada cada 10 minutos con lo reciente;
   - un repaso completo de noche que reconcilia los borrados (los asientos se renumeran y se borran);
   - la función `espejo-cn-ingesta` y las tablas `cn_*` en Supabase, con RLS solo para gerencia.
