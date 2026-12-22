#!/bin/sh
# Facultatif : rend ce dossier portable autonome pour OmniRoute (utile sur un ordinateur sans Node.js ni OmniRoute).
# Télécharge Node.js depuis nodejs.org (empreinte SHA-256 vérifiée), puis OmniRoute depuis npm, dans « moteur/linux-x64 ». Environ 3 Go.
set -e
ici=$(dirname "$(readlink -f "$0")"); node_v=${1:-v24.21.0}; omni_v=${2:-3.8.51}
[ -f "$ici/portable.json" ] || { echo "Ce script doit rester dans le dossier de la version portable." >&2; exit 1; }
[ "$(uname -m)" = x86_64 ] || { echo "Seule l'architecture x86_64 est prise en charge." >&2; exit 1; }
d=$ici/moteur/linux-x64; nom=node-$node_v-linux-x64; base=https://nodejs.org/dist/$node_v
prendre() { if command -v curl >/dev/null; then curl -fsSL "$1" -o "$2"; else wget -q "$1" -O "$2"; fi; }
if [ ! -x "$d/bin/node" ]; then
  tmp=$ici/moteur/telechargement; mkdir -p "$tmp" "$d"
  echo "Téléchargement de Node.js $node_v…"
  prendre "$base/$nom.tar.gz" "$tmp/$nom.tar.gz"; prendre "$base/SHASUMS256.txt" "$tmp/SHASUMS256.txt"
  (cd "$tmp" && grep " $nom.tar.gz\$" SHASUMS256.txt | sha256sum -c -) || { echo "Empreinte de Node.js incorrecte : téléchargement refusé." >&2; exit 1; }
  tar -xzf "$tmp/$nom.tar.gz" -C "$d" --strip-components=1; rm -r "$tmp"
fi
echo "Installation d'OmniRoute $omni_v dans ce dossier (quelques minutes)…"
PATH="$d/bin:$PATH" "$d/bin/node" "$d/lib/node_modules/npm/bin/npm-cli.js" install --global --prefix "$d" "omniroute@$omni_v" --no-audit --no-fund
[ -f "$d/lib/node_modules/omniroute/bin/omniroute.mjs" ] || { echo "L'installation d'OmniRoute a échoué." >&2; exit 1; }
echo "Terminé : Rosacorde utilisera cet OmniRoute au prochain démarrage."
