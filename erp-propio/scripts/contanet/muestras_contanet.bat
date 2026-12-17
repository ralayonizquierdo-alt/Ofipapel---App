@echo off
rem Muestras de ContaNet para el mapa de campos (nota 628). Doble clic en el PC de Monica.
rem Solo lee el principio de los ficheros de ContaNet y los CSV exportados, y los manda al ERP (tabla privada).
rem No cambia nada en ContaNet. Necesita puente_reparto.clave en esta carpeta o en la de arriba.
cd /d "%~dp0"
python muestras_contanet.py %* > muestras_contanet.log 2>&1
type muestras_contanet.log
pause
