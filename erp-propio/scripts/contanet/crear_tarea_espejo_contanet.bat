@echo off
rem Crea (o rehace) la tarea de Windows que lanza el espejo de ContaNet una vez al dia a las 20:00 (decision de Rober, nota 651).
rem Se ejecuta UNA vez con doble clic en el PC de Monica, con el usuario de Monica. Tarea aparte del espejo de GeminisWin.
rem Para quitarla:  schtasks /Delete /TN "Espejo ContaNet" /F
cd /d "%~dp0"
schtasks /Create /F /TN "Espejo ContaNet" /SC DAILY /ST 20:00 /TR "cmd /c set ESPEJO_SIN_PAUSA=1&& \"%~dp0espejo_contanet.bat\""
if errorlevel 1 (echo No se pudo crear la tarea.) else (echo Tarea "Espejo ContaNet" creada: cada dia a las 20:00.)
schtasks /Query /TN "Espejo ContaNet"
pause
