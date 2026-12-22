@echo off
cd /d "C:\Users\ralay\Ofipapel---App"
git fetch origin claude/outlook-excel-automation-czzywe
git checkout FETCH_HEAD -- automatizacion-pedidos-proveedores/
cd automatizacion-pedidos-proveedores
call .venv\Scripts\activate.bat

echo Proveedores disponibles: Inforpor, UFP, Exadi
echo.
set /p PROV1="Primer proveedor: "
set /p PROV2="Segundo proveedor: "

python main.py --proveedores %PROV1% %PROV2%
echo.
echo Pulsa una tecla para cerrar esta ventana...
pause >nul
