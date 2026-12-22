// Suite Node complète, comme run_suite.js, mais répartie sur plusieurs processus (chaque fichier test_*.js est indépendant).
//   node run_parallel.js [-j N] [fichiers…]   (N = nombre de cœurs moins un par défaut)
// Un fichier en échec est rejoué UNE fois seul, à la fin : les deux résultats sont affichés (rien n'est masqué).
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const here = __dirname, root = path.resolve(here, '..', '..');
const argv = process.argv.slice(2); let jobs = Math.max(2, os.cpus().length - 1); const j = argv.indexOf('-j'); if (j >= 0) jobs = Math.max(1, +argv.splice(j, 2)[1] || 4);
const files = argv.length ? argv : fs.readdirSync(here).filter(f => /^test.*\.js$/.test(f)).sort();
function runOne(f) {
  return new Promise(res => {
    const t0 = Date.now(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rosa-suite-'));   // dossier temporaire propre à chaque fichier
    const env = { ...process.env, OMNI_SERVICE_DISABLE: '1', SRC: path.join(root, 'src'), BAK: path.join(root, '_absent'), BAK_AUTONOMIE: path.join(root, '_absent'), TEMP: tmp, TMP: tmp, TMPDIR: tmp };
    const c = spawn(process.execPath, [path.join(here, f)], { cwd: here, env }); let out = '';
    const t = setTimeout(() => c.kill(), 300000);
    c.stdout.on('data', d => out += d); c.stderr.on('data', d => out += d);
    c.on('close', status => { clearTimeout(t); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
      const ok = (out.match(/✔/g) || []).length, ko = (out.match(/✘/g) || []).length; res({ f, ok, ko, status, bad: status !== 0 || ko > 0, s: Math.round((Date.now() - t0) / 1000), out }); });
  });
}
const show = r => { const l = r.f.padEnd(34) + ' ok=' + r.ok + ' ko=' + r.ko + ' exit=' + r.status + ' ' + r.s + 's'; if (r.bad) { console.log(l); for (const x of r.out.split('\n').filter(x => /✘|ERREUR|Error/.test(x)).slice(0, 12)) console.log('    ' + x.trim().slice(0, 260)); } return l; };
(async () => {
  // Les fichiers les plus longs au dernier passage partent en premier (meilleure répartition).
  const t0 = Date.now(), durees = {}; try { const d = path.join(here, 'results'), l = fs.readdirSync(d).filter(x => x.startsWith('parallele-' + process.platform)).sort().pop(); for (const m of fs.readFileSync(path.join(d, l), 'utf8').matchAll(/^(test\S+) .* (\d+)s$/gm)) durees[m[1]] = +m[2]; } catch {}
  const queue = files.slice().sort((a, b) => (durees[b] || 0) - (durees[a] || 0)), results = [];
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) results.push(await runOne(queue.shift())); }));
  results.sort((a, b) => a.f < b.f ? -1 : 1);
  const lines = results.map(show), failed = results.filter(r => r.bad), again = [];
  for (const r of failed) { const n = await runOne(r.f); again.push(n); lines.push('REJOUÉ SEUL : ' + show(n)); console.log('REJOUÉ SEUL : ' + n.f + (n.bad ? ' → échec confirmé' : ' → réussi')); }
  const last = results.map(r => again.find(x => x.f === r.f) || r), sum = k => last.reduce((a, r) => a + r[k], 0);
  const total = 'TOTAL ' + process.platform + ' fichiers=' + files.length + ' ok=' + sum('ok') + ' ko=' + sum('ko') + ' fichiers en échec=' + last.filter(r => r.bad).length + ' (au premier passage : ' + failed.length + ') durée=' + Math.round((Date.now() - t0) / 1000) + 's';
  console.log(total); lines.push(total);
  try { fs.mkdirSync(path.join(here, 'results'), { recursive: true }); fs.writeFileSync(path.join(here, 'results', 'parallele-' + process.platform + '-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt'), lines.join('\n') + '\n'); } catch {}
  process.exit(last.some(r => r.bad) ? 1 : 0);
})();
