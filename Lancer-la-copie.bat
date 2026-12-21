@echo off
rem Lance l application directement (sans console qui reste ouverte).
cd /d "%~dp0"
if exist "%~dp0node_modules\electron\dist\electron.exe" (
  start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
) else (
  start "" /min cmd /c "npm start"
)
