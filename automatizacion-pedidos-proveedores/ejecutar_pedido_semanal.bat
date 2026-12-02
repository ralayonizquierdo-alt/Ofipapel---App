@echo off
cd /d "C:\Users\ralay\Ofipapel---App"
git fetch origin claude/outlook-excel-automation-czzywe
git checkout FETCH_HEAD -- automatizacion-pedidos-proveedores/
cd automatizacion-pedidos-proveedores
call .venv\Scripts\activate.bat
python main.py
echo.
echo Pulsa una tecla para cerrar esta ventana...
pause >nul
