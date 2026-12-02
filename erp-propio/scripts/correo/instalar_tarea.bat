@echo off
rem Instala (o reinstala) la tarea de Windows que copia a las carpetas de la oficina lo que E-milio coge del correo.
rem Se ejecuta UNA vez en el PC elegido, con doble clic. Ese PC debe estar encendido, con la sesion iniciada y ver la red \\SERVER-OFIPAPEL.
rem Necesita Python y el fichero copiar_correo.json en esta misma carpeta.
cd /d "%~dp0"
if not exist copiar_correo.json (
  echo FALTA copiar_correo.json en esta carpeta. Copialo desde el PC donde estaba antes o pidele la clave a Claude.
  pause
  exit /b 1
)
where python >nul 2>nul
if errorlevel 1 (
  echo No encuentro Python en este PC. Instalalo desde python.org y marca "Add Python to PATH".
  pause
  exit /b 1
)
echo === Prueba: carpetas y clave ===
python copiar_correo.py --probar
echo.
echo === Creando la tarea (cada 15 minutos) ===
schtasks /Create /F /SC MINUTE /MO 15 /TN "E-milio copiar correo" /TR "cmd /c cd /d \"%~dp0\" && python copiar_correo.py"
echo.
echo === Primera pasada ahora ===
python copiar_correo.py
echo.
echo Hecho. Si arriba pone "NO EXISTE" o error de clave, hazme una foto de esta ventana.
pause
