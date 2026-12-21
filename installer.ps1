# ===== Installation / vérification de Rosacorde (Windows) =====
# Double-cliquez « Installer-ou-verifier.bat » (ou : powershell -ExecutionPolicy Bypass -File .\installer.ps1).
# Ce script :
#   1. vérifie Node.js (nécessaire pour installer Electron et pour faire tourner OmniRoute) ;
#   2. installe les dépendances DU PROJET (dossier node_modules de ce dossier uniquement) si elles manquent ou sont abîmées ;
#   3. vérifie OmniRoute et les ports d'instances (lecture seule ; l'installation d'OmniRoute n'a lieu QUE avec -InstallerOmniRoute) ;
#   4. vérifie les fichiers de l'application, le dossier « apprentissage » et si l'application est déjà ouverte ;
#   5. crée, SEULEMENT si vous le demandez (-Raccourci), un raccourci sur le Bureau.
# Par défaut il n'installe RIEN en dehors de ce dossier (ni Node.js, ni OmniRoute, ni service Windows), ne touche à aucune clé ni donnée
# utilisateur, n'utilise pas Docker. -VerifierSeulement : aucune installation, seulement le diagnostic.
# -InstallerOmniRoute : installe OmniRoute pour l'utilisateur courant (npm install -g omniroute) s'il est absent — à votre demande explicite.
# Un journal de la dernière exécution est écrit dans « journal-installation.txt » (à joindre en cas de demande d'aide ; aucune clé n'y figure).
param([switch]$VerifierSeulement, [switch]$Raccourci, [switch]$InstallerOmniRoute)
$ErrorActionPreference = 'Continue'
# Sortie en UTF-8 : sans cela, Windows PowerShell écrit dans la page de codes OEM de la console (850 en France) et les accents sont altérés
# dès qu'un autre programme lit la sortie (journal, lanceur, test). La page de codes d'origine est rétablie à la fin.
$encodageConsole = $null
try { $encodageConsole = [Console]::OutputEncoding; [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false } catch {}
$racine = $PSScriptRoot
$ok = 0; $ko = 0; $info = 0
$journal = New-Object System.Collections.Generic.List[string]
function Trace($m) { $script:journal.Add((Get-Date -Format 'HH:mm:ss') + ' ' + $m) }
function Etape($titre) { Write-Host ''; Write-Host "== $titre" -ForegroundColor Cyan; Trace "== $titre" }
function Bon($m) { $script:ok++; Write-Host "  [OK]  $m" -ForegroundColor Green; Trace "[OK] $m" }
function Mauvais($m, $aide) { $script:ko++; Write-Host "  [!!]  $m" -ForegroundColor Red; Trace "[!!] $m"; if ($aide) { Write-Host "        -> $aide" -ForegroundColor Yellow; Trace "     -> $aide" } }
function Note($m) { $script:info++; Write-Host "  [i]   $m" -ForegroundColor Gray; Trace "[i] $m" }

Write-Host 'Rosacorde — installation et vérification' -ForegroundColor White
Write-Host "Dossier : $racine"
Trace "Rosacorde — $racine — Windows $([Environment]::OSVersion.Version) — options : VerifierSeulement=$VerifierSeulement Raccourci=$Raccourci InstallerOmniRoute=$InstallerOmniRoute"

Etape '1. Node.js'
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  $v = (& node -v) 2>$null
  $maj = 0; if ($v -match '^v(\d+)') { $maj = [int]$Matches[1] }
  if ($maj -ge 18) { Bon "Node.js $v" } else { Mauvais "Node.js $v est trop ancien (18 ou plus requis)" 'Installez la version LTS depuis https://nodejs.org puis relancez ce script.' }
} else { Mauvais 'Node.js est absent' 'Installez la version LTS depuis https://nodejs.org (installation standard), puis relancez ce script.' }

Etape '2. Dépendances du projet (Electron)'
$pkg = Join-Path $racine 'package.json'
$electron = Join-Path $racine 'node_modules\electron\dist\electron.exe'
if (-not (Test-Path $pkg)) { Mauvais 'package.json introuvable : ce script doit rester dans le dossier du projet.' }
elseif (Test-Path $electron) { $ev = (Get-Item $electron).VersionInfo.ProductVersion; Bon "Electron présent ($ev)" }
elseif ($VerifierSeulement) { Mauvais 'Electron absent (node_modules incomplet)' 'Relancez sans -VerifierSeulement pour lʼinstaller.' }
elseif ($node) {
  Note 'Installation des dépendances du projet (npm install, dans ce dossier uniquement)…'
  Push-Location $racine
  & npm install --no-audit --no-fund
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -eq 0 -and (Test-Path $electron)) { Bon 'Dépendances installées' } else { Mauvais "npm install a échoué (code $code)" 'Vérifiez la connexion Internet (ou un proxy dʼentreprise) puis relancez ; le détail est affiché ci-dessus.' }
} else { Mauvais 'Impossible dʼinstaller Electron sans Node.js' 'Installez dʼabord Node.js.' }

Etape '3. OmniRoute et ports'
$omni = Join-Path $env:APPDATA 'npm\node_modules\omniroute\package.json'
if (-not (Test-Path $omni) -and $InstallerOmniRoute -and -not $VerifierSeulement -and $node) {
  Note 'Installation dʼOmniRoute demandée (-InstallerOmniRoute) : npm install -g omniroute (pour lʼutilisateur courant)…'
  & npm install -g omniroute --no-audit --no-fund
  Note "npm a terminé (code $LASTEXITCODE)."
}
if (Test-Path $omni) { try { $ov = (Get-Content $omni -Raw | ConvertFrom-Json).version; Bon "OmniRoute $ov installé" } catch { Bon 'OmniRoute installé' } }
else { Mauvais 'OmniRoute nʼest pas installé pour cet utilisateur' 'Relancez avec lʼoption -InstallerOmniRoute (Installer-ou-verifier.bat -InstallerOmniRoute), ou tapez : npm install -g omniroute' }
$conns = @(); try { $conns = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 20000 -and $_.LocalPort -le 20999 } } catch {}
$ports = $conns | Select-Object -ExpandProperty LocalPort -Unique | Sort-Object
if ($ports.Count) {
  Note ('Ports dʼinstances à lʼécoute (plage 20000–20999) : ' + ($ports -join ', '))
  # Un port de la plage occupé par un AUTRE programme qu'OmniRoute : signalé (l'application attribue alors un autre port à l'instance).
  foreach ($pt in $ports) {
    $pids = $conns | Where-Object { $_.LocalPort -eq $pt } | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($id in $pids) {
      $cl = ''; try { $cl = (Get-CimInstance Win32_Process -Filter "ProcessId=$id" -ErrorAction SilentlyContinue).CommandLine } catch {}
      if ($cl -and $cl -notmatch 'omniroute') { $nm = ''; try { $nm = (Get-Process -Id $id -ErrorAction SilentlyContinue).ProcessName } catch {}; Note "Port $pt utilisé par un autre programme ($nm) : une instance prévue sur ce port recevra automatiquement un autre port libre." }
    }
  }
} else { Note 'Aucune instance OmniRoute à lʼécoute pour lʼinstant (normal si lʼapplication est fermée : elle les démarre).' }
Note 'Les nouvelles instances reçoivent automatiquement un port libre (vérifié par une vraie réservation) : aucune saisie de port nécessaire.'

Etape '4. Fichiers de lʼapplication'
$manquants = @('src\main.js', 'src\index.html', 'src\renderer.js', 'src\preload.js', 'src\workspaces.js', 'src\appearance.js', 'src\module-library.js', 'src\workbench.js', 'src\learning.js', 'src\capabilities.js', 'src\mode-integration.js', 'src\startup-check.js', 'src\startup-ui.js') | Where-Object { -not (Test-Path (Join-Path $racine $_)) }
if ($manquants) { Mauvais ('Fichiers manquants : ' + ($manquants -join ', ')) 'Téléchargez de nouveau le programme complet.' } else { Bon 'Fichiers de lʼapplication présents' }
$appr = Join-Path $racine 'apprentissage'
if (Test-Path $appr) { $n = (Get-ChildItem $appr -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count; Bon "Espace Apprentissage : $n guide(s) fourni(s)" } else { Note 'Dossier « apprentissage » absent : lʼespace Apprentissage sera vide (vos propres documents restent possibles).' }
$data = Join-Path $env:APPDATA 'rosacorde'
if (Test-Path $data) { Note "Données utilisateur : $data (conversations, clés chiffrées, réglages — jamais modifiées par ce script)" } else { Note 'Premier lancement : les données utilisateur seront créées par lʼapplication.' }
$ouverte = $false; try { $ouverte = [bool](Get-CimInstance Win32_Process -Filter "Name='electron.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*$racine*" -and $_.CommandLine -notmatch '--type=' }) } catch {}
if ($ouverte) { Note 'Lʼapplication est actuellement ouverte : pour une réparation des dépendances, fermez-la dʼabord.' }
Note 'Une fois lʼapplication ouverte : Paramètres › Démarrage et dépannage vérifie les instances, les clés et les dossiers, avec lʼaction à faire.'

if ($Raccourci -and -not $VerifierSeulement) {
  Etape '5. Raccourci sur le Bureau (demandé)'
  try {
    $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Rosacorde.lnk'
    $sh = New-Object -ComObject WScript.Shell; $s = $sh.CreateShortcut($lnk)
    $s.TargetPath = Join-Path $racine 'Demarrer-Rosacorde.bat'; $s.WorkingDirectory = $racine; $s.WindowStyle = 7; $s.Description = 'Rosacorde'; $s.IconLocation = (Join-Path $racine 'src\brand\rosacorde.ico'); $s.Save()
    Bon "Raccourci créé : $lnk"
  } catch { Mauvais 'Raccourci non créé' $_.Exception.Message }
}

Write-Host ''
if ($ko -eq 0) { $fin = "Tout est prêt ($ok vérification(s) réussie(s)). Lancez lʼapplication : Demarrer-Rosacorde.bat"; Write-Host $fin -ForegroundColor Green }
else { $fin = "$ko point(s) à corriger (voir les flèches -> ci-dessus), $ok vérification(s) réussie(s)."; Write-Host $fin -ForegroundColor Yellow }
Trace $fin
if (-not $VerifierSeulement) { try { [IO.File]::WriteAllLines((Join-Path $racine 'journal-installation.txt'), $journal, (New-Object Text.UTF8Encoding $true)) } catch {} }
if ($encodageConsole) { try { [Console]::OutputEncoding = $encodageConsole } catch {} }
exit $ko
