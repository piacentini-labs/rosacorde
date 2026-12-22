@echo off
rem Installe Rosacorde pour l'utilisateur courant (voir Installer-Rosacorde.ps1). Vos donnees ne sont jamais touchees.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Installer-Rosacorde.ps1" %*
echo.
pause
