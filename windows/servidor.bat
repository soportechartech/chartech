@echo off
cd /d "%~dp0.."
if not exist "data" mkdir "data"
:loop
echo [%date% %time%] Iniciando CharTech >> "data\chartech.log"
node --env-file-if-exists=config.env server.js >> "data\chartech.log" 2>&1
if exist "data\.detener" goto :fin
timeout /t 10 /nobreak >nul
goto loop
:fin
del "data\.detener" >nul 2>&1
