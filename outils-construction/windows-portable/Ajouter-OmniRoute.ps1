# Facultatif : rend ce dossier portable autonome pour OmniRoute (utile sur un ordinateur sans Node.js ni OmniRoute).
# Télécharge Node.js depuis nodejs.org (empreinte SHA-256 vérifiée), puis OmniRoute depuis npm, dans « moteur\win32-x64 ». Environ 3 Go.
param([string]$VersionNode = 'v24.21.0', [string]$VersionOmniRoute = '3.8.51')
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$d = Join-Path $PSScriptRoot 'moteur\win32-x64'
if (-not (Test-Path (Join-Path $PSScriptRoot 'portable.json'))) { throw 'Ce script doit rester dans le dossier de la version portable.' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
if (-not (Test-Path (Join-Path $d 'node.exe'))) {
  $nom = "node-$VersionNode-win-x64"; $base = "https://nodejs.org/dist/$VersionNode"
  $tmp = Join-Path $PSScriptRoot 'moteur\telechargement'; New-Item -ItemType Directory -Force $tmp | Out-Null
  Write-Host "Téléchargement de Node.js $VersionNode…"
  Invoke-WebRequest "$base/$nom.zip" -OutFile (Join-Path $tmp 'node.zip') -UseBasicParsing
  $ligne = ((Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content -split "`n") | Where-Object { $_ -match "\s$([regex]::Escape($nom))\.zip$" }
  if (-not $ligne -or (Get-FileHash (Join-Path $tmp 'node.zip') -Algorithm SHA256).Hash -ne ($ligne -split '\s+')[0]) { throw 'Empreinte de Node.js incorrecte : téléchargement refusé.' }
  Expand-Archive (Join-Path $tmp 'node.zip') $tmp -Force
  New-Item -ItemType Directory -Force (Split-Path $d) | Out-Null
  Move-Item (Join-Path $tmp $nom) $d; Remove-Item $tmp -Recurse -Force
}
Write-Host "Installation d'OmniRoute $VersionOmniRoute dans ce dossier (quelques minutes)…"
$env:Path = "$d;$env:Path"
& (Join-Path $d 'npm.cmd') install --global --prefix $d "omniroute@$VersionOmniRoute" --no-audit --no-fund
if ($LASTEXITCODE -or -not (Test-Path (Join-Path $d 'node_modules\omniroute\bin\omniroute.mjs'))) { throw "L'installation d'OmniRoute a échoué (code $LASTEXITCODE)." }
Write-Host 'Terminé : Rosacorde utilisera cet OmniRoute au prochain démarrage.' -ForegroundColor Green
