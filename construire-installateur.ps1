# ===== Construction des versions Windows de Rosacorde =====
# Conservé pour les habitudes : l'outil commun à Windows et Linux est outils-construction/construire.js (voir BUILD.md).
#   -Format portable (par défaut), sans-exe ou nsis. Les fichiers sont produits dans « distributions ».
param([ValidateSet('portable', 'sans-exe', 'nsis')][string]$Format = 'portable')
$ErrorActionPreference = 'Stop'
& node (Join-Path $PSScriptRoot 'outils-construction\construire.js') $Format
if ($LASTEXITCODE) { throw "La construction a échoué (code $LASTEXITCODE)." }
