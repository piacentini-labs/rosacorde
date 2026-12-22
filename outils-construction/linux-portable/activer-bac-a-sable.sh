#!/bin/sh
# Facultatif, à lancer avec sudo : active le bac à sable de Chromium pour ce dossier. À refaire si le dossier est copié ailleurs.
ici=$(dirname "$(readlink -f "$0")")
[ "$(id -u)" = 0 ] || { echo "Lancez : sudo '$0'" >&2; exit 1; }
chown root:root "$ici/chrome-sandbox" && chmod 4755 "$ici/chrome-sandbox" && [ "$(stat -c '%u:%a' "$ici/chrome-sandbox")" = "0:4755" ] && echo "Bac à sable activé." || { echo "Impossible ici : ce disque ne gère pas les droits Linux (clé USB FAT, exFAT ou NTFS)." >&2; exit 1; }
