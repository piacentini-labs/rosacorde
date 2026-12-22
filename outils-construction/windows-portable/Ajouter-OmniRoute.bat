@echo off
rem Facultatif : place Node.js et OmniRoute DANS ce dossier portable (sous-dossier moteur), sans rien installer sur l'ordinateur.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Ajouter-OmniRoute.ps1" %*
echo.
pause
