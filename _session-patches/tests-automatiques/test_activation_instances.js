// Activation des instances OmniRoute : états DISTINCTS (activée ≠ processus ≠ clé ≠ routeur), activation sans effet de bord sur les priorités,
// sonde de la clé indépendante de l'activation du fournisseur.
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const SRC = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createEnginePool } = require(path.join(SRC, 'engine-pool.js'));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };

// instanceStatus est une fonction du renderer : extraite telle quelle du source réel (aucune copie).
const src = fs.readFileSync(path.join(SRC, 'renderer.js'), 'utf8');
const a = src.indexOf('function instanceStatus('), b = src.indexOf('\n}\n', a) + 2;
const instanceStatus = vm.runInNewContext('(' + src.slice(a, b) + ')');

console.log('\n[AC1] États distincts : « désactivée » ne masque plus l’état du processus');
const svc = state => ({ state, models: 473 });
let s = instanceStatus({ enabled: false, service: svc('ok') }, 1);
ok(s.code === 'disabled' && !s.usable && /désactivée/.test(s.text) && /processus en marche/.test(s.text), 'désactivée + processus en marche : non utilisable par le routeur, mais le processus reste visible (' + s.text + ')');
s = instanceStatus({ enabled: false, service: svc('stopped') }, 1);
ok(s.code === 'disabled' && /processus arrêté/.test(s.text), 'désactivée + processus arrêté : distinct');
s = instanceStatus({ enabled: false, service: null }, 1);
ok(s.code === 'disabled' && s.text.startsWith('désactivée'), 'désactivée sans état de service : texte simple');
s = instanceStatus({ enabled: true, service: svc('ok') }, 1);
ok(s.code === 'ok' && s.usable, 'activée + en marche + clé : utilisable');
s = instanceStatus({ enabled: true, service: svc('ok') }, 0);
ok(s.code === 'nokey' && !s.usable, 'activée + en marche + aucune clé : distinct (clé)');
s = instanceStatus({ enabled: true, service: svc('auth') }, 1);
ok(s.code === 'auth' && !s.usable, 'activée + en marche + clé refusée : distinct (validité de la clé)');
s = instanceStatus({ enabled: true, service: svc('stopped'), autostart: true }, 1);
ok(s.code === 'stopped' && !s.usable, 'activée + processus arrêté : distinct (processus)');

console.log('\n[AC2] Sonde de clé et routage : le fournisseur désactivé garde sa clé, mais n’est pas routé');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'act-'));
const pool = createEnginePool({ file: path.join(dir, 'p.json'), crypt });
pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
pool.addKey({ providerId: 'omniroute', account: 'Compte A', secret: 'sk-AAAA-test-12345' });
pool.setProvider('omniroute', { enabled: false });
ok(!pool.providerForBase('http://localhost:20128/v1'), 'routage : un fournisseur désactivé n’est pas retrouvé par défaut');
const pv = pool.providerForBase('http://localhost:20128/v1', { anyState: true });
ok(pv && pv.id === 'omniroute' && pool.candidates(pv.id)[0].secret() === 'sk-AAAA-test-12345', 'sonde : fournisseur désactivé retrouvé avec SA clé (état « clé refusée » à tort impossible)');
const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
ok(/providerForBase\(omniBase, \{ anyState: true \}\)/.test(main), 'le service de l’instance principale utilise cette recherche pour sa clé de sonde');

console.log('\n[AC3] Activation sans effet de bord');
pool.addOmniInstance({ port: 20500, dataDir: path.join(dir, 'd1') }); pool.addOmniInstance({ port: 20501, dataDir: path.join(dir, 'd2') });
const prio = () => pool.listPublic().providers.map(p => p.id + ':' + p.priority).join(',');
const p0 = prio(); const ids = pool.listPublic().providers.map(p => p.id);
for (const id of ids) pool.setProvider(id, { enabled: false });
for (const id of ids) pool.setProvider(id, { enabled: true });
ok(prio() === p0 && pool.listPublic().providers.every(p => p.enabled), 'désactiver puis réactiver tout : priorités identiques, tout réactivé');
const data0 = pool.listPublic().providers.map(p => p.dataDir || '').join('|'), ports0 = pool.usedPorts().join(',');
pool.setProvider(ids[1], { enabled: false });
ok(pool.listPublic().providers.map(p => p.dataDir || '').join('|') === data0 && pool.usedPorts().join(',') === ports0 && pool.count('omniroute') === 1, 'désactiver une instance ne change ni port, ni dossier de données, ni clés');

console.log('\nACTIVATION-INSTANCES: ' + pass + ' OK, ' + fail + ' échec');
process.exit(fail ? 1 : 0);
