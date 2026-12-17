@echo off
rem Espejo de ContaNet -> ERP (nota 644). Doble clic en el PC de Monica, o tarea programada cada noche.
rem Solo LEE el diario y el plan de cuentas de cada empresa (cada ano) que haya cambiado y los manda al ERP (tablas privadas, solo gerencia).
rem No abre ContaNet ni cambia nada en su carpeta. Necesita puente_reparto.clave en esta carpeta o en la de arriba.
rem Prueba sin mandar nada:  espejo_contanet.bat --ver
cd /d "%~dp0"
python espejo_contanet.py %* > espejo_contanet.log 2>&1
type espejo_contanet.log
if not defined ESPEJO_SIN_PAUSA pause
