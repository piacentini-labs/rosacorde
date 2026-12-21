@echo off
rem Demarre Rosacorde sans console. Si Electron manque (premiere utilisation), lance d'abord l'installation guidee.
cd /d "%~dp0"
if exist "%~dp0node_modules\electron\dist\electron.exe" (
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
) else (
  echo Premiere utilisation : installation des dependances du projet...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer.ps1"
  if exist "%~dp0node_modules\electron\dist\electron.exe" ( start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0." ) else ( pause )
)
