#!/bin/bash
# Lance tous les tests : SRC = dossier src à tester ; BAK = sauvegarde de référence pour test_e.js
SRC=${SRC:?}; BAK=${BAK:?}; T=0; K=0; CR=0
for t in test*.js; do
  out=$(SRC="$SRC" BAK="$BAK" timeout 170 node "$t" 2>&1); code=$?
  o=$(grep -c '✔' <<<"$out"); k=$(grep -c '✘' <<<"$out"); T=$((T+o)); K=$((K+k))
  [ $code -ne 0 ] && CR=$((CR+1))
  printf '%-20s %4s ok %3s ko  exit=%s\n' "$t" "$o" "$k" "$code"
done
echo "TOTAL: $T ok, $K ko, $CR fichier(s) en erreur d'exécution"
