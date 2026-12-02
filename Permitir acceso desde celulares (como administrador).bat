@echo off
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
  echo.
  echo  Este archivo necesita permisos de administrador.
  echo  Hace clic derecho sobre el y elegi "Ejecutar como administrador".
  echo.
  pause
  exit /b 1
)
for /f %%p in ('node --env-file-if-exists^=config.env scripts\port.js') do set CTPORT=%%p
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\herramientas.ps1" -Action firewall -Port %CTPORT%
pause
