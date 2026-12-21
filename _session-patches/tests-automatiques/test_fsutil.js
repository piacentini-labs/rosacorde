// Écriture atomique robuste : renommage refusé temporairement (EPERM/EBUSY, cas Windows : antivirus/indexeur) → nouvel essai ;
// refus persistant → écriture directe ; aucun fichier temporaire laissé ; contenu toujours complet.
const fs = require('fs'), path = require('path'), os = require('os');
const { writeFileAtomic } = require(process.env.SRC + '/fsutil.js');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fsutil-')); const f = path.join(dir, 'sous', 'etat.json');
let r = writeFileAtomic(f, '{"a":1}');
ok(fs.readFileSync(f, 'utf8') === '{"a":1}' && r.retries === 0 && !r.fallback, 'écriture normale (dossier créé)');
let n = 0; const flaky = (a, b) => { if (n++ < 2) { const e = Error('EPERM: operation not permitted, rename'); e.code = 'EPERM'; throw e; } fs.renameSync(a, b); };
r = writeFileAtomic(f, '{"a":2}', { renameSync: flaky });
ok(fs.readFileSync(f, 'utf8') === '{"a":2}' && r.retries === 2 && !r.fallback, 'EPERM transitoire (×2) : réessai puis renommage réussi');
const never = () => { const e = Error('EBUSY'); e.code = 'EBUSY'; throw e; };
r = writeFileAtomic(f, '{"a":3}', { renameSync: never, retries: 3 });
ok(fs.readFileSync(f, 'utf8') === '{"a":3}' && r.fallback, 'refus persistant : écriture directe en dernier recours');
const other = () => { const e = Error('ENOSPC'); e.code = 'ENOSPC'; throw e; };
r = writeFileAtomic(f, '{"a":4}', { renameSync: other });
ok(fs.readFileSync(f, 'utf8') === '{"a":4}', 'autre erreur de renommage : écriture directe');
ok(fs.readdirSync(path.dirname(f)).length === 1, 'aucun fichier temporaire laissé');
console.log('\nFSUTIL: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
