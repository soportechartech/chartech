@echo off
cd /d "%~dp0"
for /f %%p in ('node --env-file-if-exists^=config.env scripts\port.js') do set CTPORT=%%p
node --env-file-if-exists=config.env scripts\running.js
if not errorlevel 1 goto :abrir
if not exist "node_modules" (
  echo Primero ejecuta INSTALAR.bat
  pause
  exit /b 1
)
wscript.exe "%~dp0windows\iniciar-oculto.vbs"
set /a intentos=0
:esperar
timeout /t 1 /nobreak >nul
node --env-file-if-exists=config.env scripts\running.js
if not errorlevel 1 goto :abrir
set /a intentos+=1
if %intentos% LSS 20 goto :esperar
echo No se pudo iniciar CharTech. Mira el archivo data\chartech.log para ver el error.
pause
exit /b 1
:abrir
start "" "http://localhost:%CTPORT%"
exit /b 0
