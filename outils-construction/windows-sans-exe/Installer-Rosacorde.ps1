# ===== Installation de Rosacorde depuis l'archive « sans exe » =====
# Livré DANS l'archive « Rosacorde-<version>-Windows-Installation-sans-exe.zip ». Décompressez l'archive, puis double-cliquez « Installer.bat ».
# Copie l'application dans %LOCALAPPDATA%\Programs\Rosacorde (pour l'utilisateur courant, sans droits administrateur), crée les
# raccourcis Bureau et menu Démarrer, et un script de désinstallation. Vos données (conversations, clés, réglages) restent dans
# %APPDATA%\rosacorde : elles ne sont jamais copiées, modifiées ni supprimées par ce script (ni par la désinstallation).
# L'exécutable est l'Electron officiel, NON modifié : il garde sa réputation auprès du contrôle des applications de Windows.
# Options : -SansRaccourciBureau ; -SansRaccourcis (aucun raccourci) ; -Cible <dossier> (autre dossier d'installation, ex. essai).
param([switch]$SansRaccourciBureau, [switch]$SansRaccourcis, [string]$Cible = '')
$ErrorActionPreference = 'Stop'
$source = $PSScriptRoot
$cible = if ($Cible) { $Cible } else { Join-Path $env:LOCALAPPDATA 'Programs\Rosacorde' }
$exe = Join-Path $cible 'Rosacorde.exe'
Write-Host 'Installation de Rosacorde' -ForegroundColor Cyan
if (-not (Test-Path (Join-Path $source 'Rosacorde.exe'))) { throw 'Fichiers introuvables : lancez ce script depuis le dossier décompressé de lʼarchive.' }
$ouverte = Get-CimInstance Win32_Process -Filter "Name='Rosacorde.exe'" -ErrorAction SilentlyContinue
if ($ouverte) { throw 'Rosacorde est ouvert : fermez-le, puis relancez lʼinstallation.' }
if ((Test-Path (Join-Path $cible 'portable.json')) -or (Test-Path (Join-Path $cible 'Donnees-personnelles'))) { throw "Ce dossier contient une version portable et ses données : choisissez un autre dossier ($cible)." }
if ((Test-Path $cible) -and (Get-ChildItem $cible -Force | Select-Object -First 1) -and -not (Test-Path (Join-Path $cible 'resources\app\src\main.js'))) { throw "Ce dossier contient autre chose que Rosacorde : choisissez un dossier vide ou nouveau ($cible)." }
if (Test-Path $cible) { Write-Host "Mise à jour de lʼinstallation existante : $cible"; Get-ChildItem $cible | Where-Object { $_.Name -ne 'Desinstaller.ps1' } | Remove-Item -Recurse -Force }
New-Item -ItemType Directory -Force $cible | Out-Null
Get-ChildItem $source | Where-Object { $_.Name -notin @('Installer.bat', 'Installer-Rosacorde.ps1') } | Copy-Item -Destination $cible -Recurse -Force
$sh = New-Object -ComObject WScript.Shell
if (-not $SansRaccourcis) { $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Rosacorde.lnk'; $s = $sh.CreateShortcut($menu); $s.TargetPath = $exe; $s.WorkingDirectory = $cible; $s.Description = 'Rosacorde'; $s.Save() }
if (-not $SansRaccourciBureau -and -not $SansRaccourcis) { $b = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Rosacorde.lnk'; $s = $sh.CreateShortcut($b); $s.TargetPath = $exe; $s.WorkingDirectory = $cible; $s.Description = 'Rosacorde'; $s.Save() }
$des = @'
# Désinstallation de Rosacorde : retire le programme et ses raccourcis. Vos données (%APPDATA%\rosacorde) sont CONSERVÉES.
$cible = Split-Path -Parent $MyInvocation.MyCommand.Path
$sh = New-Object -ComObject WScript.Shell   # seuls les raccourcis de CETTE installation sont retirés
foreach ($l in @((Join-Path ([Environment]::GetFolderPath('Programs')) 'Rosacorde.lnk'), (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Rosacorde.lnk'))) { if ((Test-Path $l) -and ($sh.CreateShortcut($l).TargetPath -eq (Join-Path $cible 'Rosacorde.exe'))) { Remove-Item $l -Force } }
Set-Location $env:TEMP; Remove-Item $cible -Recurse -Force
Write-Host 'Rosacorde a été désinstallé (vos données sont conservées dans %APPDATA%\rosacorde).'
'@
[IO.File]::WriteAllText((Join-Path $cible 'Desinstaller.ps1'), $des, (New-Object Text.UTF8Encoding $true))
Write-Host "Installé dans : $cible" -ForegroundColor Green
Write-Host 'Prérequis à installer une fois si ce nʼest pas déjà fait : Node.js (https://nodejs.org) et OmniRoute (npm install -g omniroute).'
Write-Host 'Au premier lancement : Paramètres › Démarrage et dépannage indique ce qui manque, avec lʼaction à faire.'
