#!/bin/sh
# Lance Rosacorde (version portable) depuis ce dossier, où qu'il se trouve. Rien n'est installé sur l'ordinateur.
ici=$(dirname "$(readlink -f "$0")")
unset ELECTRON_RUN_AS_NODE
if [ ! -x "$ici/rosacorde" ]; then
  echo "Le fichier « rosacorde » n'est pas exécutable : ce disque est peut-être monté avec l'option « noexec », ou les droits ont été perdus." >&2
  echo "Essayez : chmod +x '$ici/rosacorde' '$ici/chrome_crashpad_handler' '$ici/lancer-rosacorde.sh'" >&2
  exit 126
fi
# Bac à sable de Chromium : par les espaces de noms utilisateur, ou par chrome-sandbox (root, 4755). Certains Linux (Ubuntu 23.10 et suivants)
# interdisent les premiers aux programmes non installés : Rosacorde démarre alors sans cette protection et le signale dans
# Paramètres › Démarrage et dépannage. Pour l'activer : sudo ./activer-bac-a-sable.sh
option=
if [ "$(stat -c '%u:%a' "$ici/chrome-sandbox" 2>/dev/null)" != "0:4755" ] && ! unshare -Ur true 2>/dev/null; then
  echo "Bac à sable indisponible sur ce système : démarrage sans lui (voir LISEZ-MOI.txt)." >&2
  option=--no-sandbox
fi
exec "$ici/rosacorde" $option "$@"
