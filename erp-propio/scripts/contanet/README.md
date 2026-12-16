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

## Pasos siguientes (con el .txt delante)

1. **Acceso:** decidir si basta el usuario de Windows o hace falta un login SQL de solo lectura.
2. **Programa** `espejo_contanet.py`, con el mismo patrón que GeminisWin:
   - una pasada cada 10 minutos con lo reciente;
   - un repaso completo de noche que reconcilia los borrados (los asientos se renumeran y se borran);
   - la función `espejo-cn-ingesta` y las tablas `cn_*` en Supabase, con RLS solo para gerencia.
