@echo off
rem Descubrimiento de ContaNet en SOLO LECTURA (notas 614 y 623). Doble clic en el PC de Monica.
rem Solo lee la estructura (bases, tablas, columnas, claves, n. de filas). No lee datos ni cambia nada.
rem Deja el resultado en descubrimiento_contanet.txt, en esta misma carpeta.
cd /d "%~dp0"
set SQLCMD="C:\Program Files\Microsoft SQL Server\Client SDK\ODBC\170\Tools\Binn\SQLCMD.EXE"
if not exist %SQLCMD% set SQLCMD=sqlcmd
set SALIDA=descubrimiento_contanet.txt
echo Descubrimiento ContaNet %date% %time% > %SALIDA%
echo. >> %SALIDA%
echo === Conexion con el usuario de Windows (%USERNAME%) a .\NSSQLEXPRESS === >> %SALIDA%
%SQLCMD% -E -S .\NSSQLEXPRESS -d master -l 15 -f 65001 -W -s "|" -i descubrir_contanet.sql >> %SALIDA% 2>&1
if errorlevel 1 echo *** sqlcmd termino con error: mira arriba (puede faltar permiso con el usuario de Windows) >> %SALIDA%
echo. >> %SALIDA%
echo === Python y pyodbc === >> %SALIDA%
where python >> %SALIDA% 2>&1
python -c "import sys; print(sys.version)" >> %SALIDA% 2>&1
python -c "import pyodbc; print(pyodbc.version, pyodbc.drivers())" >> %SALIDA% 2>&1
echo. >> %SALIDA%
echo Hecho. El resultado esta en %CD%\%SALIDA%
echo El Sr. Puente lo recoge; no hace falta hacer nada mas.
pause
