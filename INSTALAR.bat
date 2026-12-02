@echo off
chcp 65001 >nul
title Instalacion de CharTech
cd /d "%~dp0"
echo.
echo  ==========================================
echo           Instalacion de CharTech
echo  ==========================================
echo.
where node >nul 2>nul
if errorlevel 1 goto :sinnode
node -e "require('node:sqlite')" >nul 2>nul
if errorlevel 1 goto :viejo
for /f %%v in ('node -v') do echo  Node.js encontrado: %%v
echo.
echo  Instalando componentes (puede tardar 1 o 2 minutos)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo  ERROR: no se pudieron instalar los componentes. Revisa la conexion a internet y volve a intentar.
  pause
  exit /b 1
)
echo.
echo  Creando acceso directo en el Escritorio...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\herramientas.ps1" -Action desktop
echo.
choice /C SN /M " Queres que CharTech arranque solo cada vez que prendes la PC"
if errorlevel 2 goto :iniciar
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\herramientas.ps1" -Action enable
:iniciar
echo.
echo  Listo! Abriendo CharTech...
call "%~dp0INICIAR CharTech.bat"
echo.
echo  La primera vez vas a crear el usuario administrador.
echo  Si Windows pregunta por el Firewall, toca "Permitir" (para usarlo desde el celular en el local).
echo.
pause
exit /b 0

:sinnode
echo  No se encontro Node.js (el motor que necesita CharTech).
echo.
echo  1. Se va a abrir la pagina oficial: descarga la version "LTS" para Windows (instalador .msi).
echo  2. Instalalo con Siguiente, Siguiente... (dejando todo como viene).
echo  3. Volve a hacer doble clic en INSTALAR.bat
echo.
start "" "https://nodejs.org/es/download"
pause
exit /b 1

:viejo
for /f %%v in ('node -v') do echo  Tu Node.js es %%v y CharTech necesita la version 22.13 o mas nueva (recomendada: la LTS actual).
echo  Se va a abrir la pagina de descarga: instala la version LTS y volve a ejecutar INSTALAR.bat
start "" "https://nodejs.org/es/download"
pause
exit /b 1
