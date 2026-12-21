# ===== Construction de l'INSTALLATEUR Windows de Rosacorde (NSIS, .exe) =====
# Usage : powershell -ExecutionPolicy Bypass -File .\construire-installateur.ps1
# Fonctionnement (rien n'est modifié dans le projet lui-même) :
#   1. copie l'application (src, apprentissage, package.json) dans « _construction-installateur\app » ;
#   2. y installe l'outil de construction electron-builder (dépendance de CONSTRUCTION uniquement, dans ce dossier de travail) ;
#   3. réutilise l'Electron déjà présent dans node_modules (aucun nouveau téléchargement d'Electron) ;
#   4. produit « installateur\Rosacorde-Installation-<version>.exe » (installation pour l'utilisateur courant, dossier modifiable,
#      raccourcis Bureau et menu Démarrer, désinstallation propre).
# Limites : l'installateur n'est pas signé (Windows SmartScreen affichera « éditeur inconnu » : « Informations complémentaires » › « Exécuter quand
# même »). Il n'installe ni Node.js ni OmniRoute (prérequis : voir Paramètres › Démarrage et dépannage dans l'application, ou installer.ps1).
# Téléchargements : electron-builder (npm) et ses outils NSIS (GitHub, projet electron-builder-binaries) au premier lancement.
# Formats : « portable » (PAR DÉFAUT) = archive .zip contenant l'application avec l'exécutable Electron officiel NON modifié + « Installer.bat »
#   (copie dans %LOCALAPPDATA%\Programs, raccourcis, désinstallation) — accepté par le contrôle intelligent des applications de Windows ;
#   « nsis » = installateur .exe classique : NON SIGNÉ, il est bloqué par ce contrôle sur les PC où il est actif (constaté le 10/10/2026)
#   tant qu'il n'est pas signé avec un certificat de signature de code.
#   Dans les deux formats, l'exécutable Electron officiel reste NON modifié (vérifié par empreinte) : seul l'installateur est une production du projet,
#   et c'est lui qui pourra être signé (voir docs/signature/CHAINE-DE-CONFIANCE.md). Aucune signature n'existe à ce jour.
param([switch]$Nettoyer, [ValidateSet('portable', 'nsis')][string]$Format = 'portable')
$ErrorActionPreference = 'Stop'
$racine = $PSScriptRoot
$travail = Join-Path $racine '_construction-installateur'
$app = Join-Path $travail 'app'
$sortie = Join-Path $racine 'installateur'
$pkg = Get-Content (Join-Path $racine 'package.json') -Raw | ConvertFrom-Json
$electronDist = Join-Path $racine 'node_modules\electron\dist'
$electronExe = Join-Path $electronDist 'electron.exe'
if (-not (Test-Path $electronExe)) { throw 'Electron absent : lancez dʼabord Installer-ou-verifier.bat.' }
$electronVersion = (Get-Content (Join-Path $racine 'node_modules\electron\package.json') -Raw | ConvertFrom-Json).version
Write-Host "Construction de lʼinstallateur — Rosacorde $($pkg.version), Electron $electronVersion" -ForegroundColor Cyan

if ($Nettoyer -and (Test-Path $app)) { Write-Host 'Nettoyage du dossier de travail (application copiée seulement)…'; Get-ChildItem $app -Exclude node_modules | Remove-Item -Recurse -Force }
New-Item -ItemType Directory -Force $app, $sortie | Out-Null
# 1. Copie de l'application (jamais les sauvegardes, les tests, les données utilisateur)
foreach ($f in 'LICENSE', 'NOTICE', 'NOTICE-BRAND.md', 'NOTICE-BRAND.pdf') { Copy-Item (Join-Path $racine $f) (Join-Path $app $f) -Force }
foreach ($d in 'src', 'apprentissage') { $dst = Join-Path $app $d; if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }; Copy-Item (Join-Path $racine $d) $dst -Recurse }
Get-ChildItem (Join-Path $app 'src') -File | Where-Object { $_.Name -match '\.bak|Copie' } | Remove-Item -Force
# 2. package.json de construction (version et point d'entrée du projet ; configuration electron-builder)
$build = [ordered]@{
  name = $pkg.name; version = $pkg.version; private = $true; main = 'src/main.js'; description = 'Poste de travail IA local (OmniRoute, agent, modes IA)'; author = 'Rosacorde'
  devDependencies = [ordered]@{ 'electron-builder' = '26.15.3' }
  build = [ordered]@{
    appId = 'local.rosacorde'; productName = 'Rosacorde'; asar = $false
    electronVersion = $electronVersion; electronDist = $electronDist
    directories = [ordered]@{ output = $sortie }
    files = @('src/**/*', 'apprentissage/**/*', 'package.json', 'LICENSE', 'NOTICE', 'NOTICE-BRAND.md', 'NOTICE-BRAND.pdf')
    win = [ordered]@{ target = @([ordered]@{ target = 'nsis'; arch = @('x64') }); artifactName = 'Rosacorde-Installation-${version}.${ext}' }
    nsis = [ordered]@{ oneClick = $false; perMachine = $false; allowToChangeInstallationDirectory = $true; createDesktopShortcut = $true; createStartMenuShortcut = $true; shortcutName = 'Rosacorde'; installerLanguages = @('fr_FR'); language = '1036'; deleteAppDataOnUninstall = $false }
  }
}
[IO.File]::WriteAllText((Join-Path $app 'package.json'), ($build | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding $false))
# 3. Outil de construction (dans le dossier de travail uniquement)
Push-Location $app
try {
  if (-not (Test-Path (Join-Path $app 'node_modules\electron-builder'))) { Write-Host 'Installation dʼelectron-builder (outil de construction, dossier de travail)…'; & npm install --no-audit --no-fund; if ($LASTEXITCODE) { throw "npm install a échoué (code $LASTEXITCODE)" } }
  if ($Format -eq 'nsis') {
    Write-Host 'Construction de lʼinstallateur NSIS (non signé)…'
    & npx --no-install electron-builder --win nsis --x64 --publish never "-c.win.signAndEditExecutable=false"
    if ($LASTEXITCODE) { throw "electron-builder a échoué (code $LASTEXITCODE)" }
    $inclus = Join-Path $sortie 'win-unpacked\Rosacorde.exe'
    if (-not (Test-Path $inclus) -or (Get-FileHash $inclus).Hash -ne (Get-FileHash $electronExe).Hash) { throw 'Lʼexécutable inclus dans lʼinstallateur nʼest pas lʼexécutable Electron officiel non modifié.' }
  } else {
    $tmp = Join-Path $travail 'sortie-portable'; if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Write-Host 'Construction de la version portable (exécutable Electron officiel non modifié)…'
    & npx --no-install electron-builder --win dir --x64 --publish never "-c.win.signAndEditExecutable=false" "-c.directories.output=$tmp"
    if ($LASTEXITCODE) { throw "electron-builder a échoué (code $LASTEXITCODE)" }
  }
} finally { Pop-Location }
if ($Format -eq 'nsis') {
  $exe = Get-ChildItem $sortie -Filter '*.exe' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($exe) { Write-Host ("Installateur NSIS produit (non signé) : " + $exe.FullName + " (" + [Math]::Round($exe.Length / 1MB, 1) + " Mo)") -ForegroundColor Yellow } else { throw 'Aucun installateur produit.' }
} else {
  $nom = "Rosacorde-$($pkg.version)"
  $dossier = Join-Path $travail $nom; if (Test-Path $dossier) { Remove-Item $dossier -Recurse -Force }
  Copy-Item (Join-Path $travail 'sortie-portable\win-unpacked') $dossier -Recurse
  Copy-Item (Join-Path $racine 'outils-installation\*') $dossier
  if ((Get-FileHash (Join-Path $dossier 'Rosacorde.exe')).Hash -ne (Get-FileHash $electronExe).Hash) { throw 'Lʼexécutable a été modifié : il serait bloqué par le contrôle des applications de Windows.' }
  $zip = Join-Path $sortie "$nom-portable.zip"; if (Test-Path $zip) { Remove-Item $zip -Force }
  Compress-Archive -Path $dossier -DestinationPath $zip -CompressionLevel Optimal
  Write-Host ("Archive dʼinstallation produite : $zip (" + [Math]::Round((Get-Item $zip).Length / 1MB, 1) + " Mo). Décompressez-la puis double-cliquez « Installer.bat ».") -ForegroundColor Green
}
