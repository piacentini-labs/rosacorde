#!/bin/bash
# usage: run_part.sh file1 file2 ... (exécute en parallèle, écrit une ligne par fichier dans results/)
mkdir -p results
for t in "$@"; do
  ( out=$(SRC="$SRC" BAK="$BAK" timeout 170 node "$t" 2>&1); code=$?
    o=$(grep -c '✔' <<<"$out"); k=$(grep -c '✘' <<<"$out")
    printf '%-20s %4s ok %3s ko  exit=%s\n' "$t" "$o" "$k" "$code" > results/$t.res
    echo "$out" > results/$t.log ) &
done
wait
