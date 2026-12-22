// Lanceur de la suite Node complète (Windows ou autre) : exécute chaque test_*.js séparément (spawnSync), avec SRC, BAK et BAK_AUTONOMIE,
// et compte les lignes « ✔ » / « ✘ » (jamais le mot « ECHEC », qui peut apparaître dans une sortie simulée). Usage :
//   node run_suite.js                → tous les fichiers test_*.js de ce dossier
//   node run_suite.js test_a.js …    → seulement ces fichiers
// Résultat : tableau + TOTAL, écrit aussi dans results/suite-<date>.txt. Code de sortie 1 si au moins un ✘ ou un plantage.
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process');
const here = __dirname, root = path.resolve(here, '..', '..');
const env = { ...process.env, OMNI_SERVICE_DISABLE: '1', SRC: path.join(root, 'src'), BAK: path.join(root, '_backup-phase2b-20260930-071509'), BAK_AUTONOMIE: path.join(root, '_backup-mission-autonomie-20261005-0030') };
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(here).filter(f => /^test.*\.js$/.test(f)).sort();
let tok = 0, tko = 0, crash = 0; const lines = [];
for (const f of files) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(here, f)], { cwd: here, env, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  const ok = (out.match(/✔/g) || []).length, ko = (out.match(/✘/g) || []).length;
  const bad = r.status !== 0 && !ko; if (bad) crash++;
  tok += ok; tko += ko;
  const line = f.padEnd(28) + ' ok=' + ok + ' ko=' + ko + ' exit=' + r.status + (r.error ? ' (' + r.error.code + ')' : '') + ' ' + Math.round((Date.now() - t0) / 1000) + 's';
  lines.push(line); console.log(line);
  if (ko || bad) for (const l of out.split('\n').filter(l => /✘|ERREUR|Error/.test(l)).slice(0, 12)) console.log('    ' + l.trim().slice(0, 240));
}
const total = 'TOTAL fichiers=' + files.length + ' ok=' + tok + ' ko=' + tko + ' crash=' + crash;
console.log(total); lines.push(total);
try { fs.mkdirSync(path.join(here, 'results'), { recursive: true }); fs.writeFileSync(path.join(here, 'results', 'suite-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt'), lines.join('\n') + '\n'); } catch {}
process.exit(tko || crash ? 1 : 0);
