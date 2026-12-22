@echo off
rem Lance Rosacorde (version portable) depuis ce dossier, ou qu'il se trouve. Rien n'est installe sur l'ordinateur.
set "ELECTRON_RUN_AS_NODE="
start "" "%~dp0Rosacorde.exe" %*
