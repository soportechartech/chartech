@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\herramientas.ps1" -Action stop
timeout /t 3 >nul
