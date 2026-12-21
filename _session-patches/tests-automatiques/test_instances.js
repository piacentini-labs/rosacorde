// Instances OmniRoute (A, B, C…) : un service par instance — découverte depuis le pool, sonde indépendante, démarrage réel
// (vrai processus, port et dossier de données propres), arrêt volontaire, relance par la surveillance, réglage par instance.
const http = require('http'), path = require('path'), fs = require('fs'), os = require('os'), net = require('net'), crypto = require('crypto');
const { spawn } = require('child_process');
const { createEnginePool } = require(process.env.SRC + '/engine-pool.js');
const { createOmniService } = require(process.env.SRC + '/omniroute-service.js');
const { createInstanceManager, portOf, isLocalBase } = require(process.env.SRC + '/omniroute-instances.js');
const { omniLauncher, omniInstanceLauncher } = require(process.env.SRC + '/platform/win32.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await sleep(100); } return false; };
const K = crypto.randomBytes(32);
const crypt = {
  available: () => true,
  encrypt: s => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); },
  decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); },
  fingerprint: s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inst-'));
// Faux OmniRoute lancé comme un vrai processus : « fake serve --port N » ; n'accepte que la clé passée en argument ;
// écrit dans SON dossier de données (DATA_DIR) le port sur lequel il a démarré (preuve que l'environnement est bien propre à l'instance).
const fake = path.join(dir, 'fake-omni.js');
fs.writeFileSync(fake, `const http=require('http'),fs=require('fs'),path=require('path');const a=process.argv;const port=+a[a.indexOf('--port')+1];const key=a[a.indexOf('--key')+1];
fs.writeFileSync(path.join(process.env.DATA_DIR,'started-'+port+'.txt'),String(process.pid)+' PORT='+process.env.PORT);
http.createServer((q,s)=>{if(q.url==='/v1/models'){if(q.headers.authorization!=='Bearer '+key){s.writeHead(401);return s.end('{"error":"invalid api key"}');}s.writeHead(200,{'content-type':'application/json'});return s.end(JSON.stringify({data:[{id:'m-'+port},{id:'x'}]}));}s.writeHead(404);s.end();}).listen(port,'127.0.0.1');
process.on('SIGTERM',()=>process.exit(0));`);
(async () => {
  const [pa, pb, pc] = [await freePort(), await freePort(), await freePort()];
  const home = path.join(dir, 'home'); fs.mkdirSync(home);
  const pool = createEnginePool({ file: path.join(dir, 'engine-pool.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:' + pa + '/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  const B = pool.addOmniInstance({ port: pb });
  const C = pool.addOmniInstance({ port: pc });
  pool.addProvider({ label: 'Autre fournisseur', baseUrl: 'https://exemple.invalid/v1', kind: 'remote' }); // pas une instance OmniRoute
  pool.addKey({ providerId: 'omniroute', account: 'Compte principal', secret: 'sk-AAAA-principal' });
  pool.addKey({ providerId: B.id, account: 'Compte démo B', secret: 'sk-BBBB-bravo' });
  pool.addKey({ providerId: C.id, account: 'Compte démo C', secret: 'sk-CCCC-charlie' });
  pool.setProvider(C.id, { enabled: false });
  const keyOf = { [pb]: 'sk-BBBB-bravo', [pc]: 'sk-CCCC-charlie' };
  fs.mkdirSync(path.join(home, '.omniroute-' + pb)); // B déjà initialisée ; C jamais initialisée (pas de dossier)
  let settings = {}; const kids = []; const launches = [];
  // Service principal factice : le gestionnaire ne doit QUE lire son état.
  const primaryCalls = [];
  const primaryService = { state: () => ({ state: 'ok', models: 65, autostart: true }), watching: () => true, check: async () => { primaryCalls.push('check'); return primaryService.state(); },
    ensureRunning: async o => { primaryCalls.push('ensureRunning:' + JSON.stringify(o)); return primaryService.state(); }, setAutostart: v => primaryCalls.push('setAutostart'), watch: () => primaryCalls.push('watch'), stop: () => primaryCalls.push('stop'), probe: async () => ({ state: 'ok' }) };
  const mgr = createInstanceManager({
    pool, primaryService, home, watchIntervalMs: 300, sleep: ms => sleep(Math.min(ms, 50)),
    readSettings: () => settings, writeSettings: s => { settings = JSON.parse(JSON.stringify(s)); },
    makeLauncher: ({ port, dataDir }) => { launches.push({ port, dataDir }); return { available: true, cmd: process.execPath, args: [fake, 'serve', '--port', String(port), '--key', keyOf[port]], env: { DATA_DIR: dataDir, PORT: String(port) } }; },
    serviceFactory: o => createOmniService({ ...o, probeTimeoutMs: 800, startTimeoutMs: 8000, sleep: ms => sleep(Math.min(ms, 100)), spawn: (cmd, args, opts) => { const k = spawn(cmd, args, { ...opts, detached: false }); kids.push(k); return k; } }),
    processTools: { find: async port => { const k = kids.filter(x => x.spawnargs.includes(String(port)) && x.exitCode == null && !x.killed).pop(); return k ? { pid: k.pid, isOmni: true, cmdline: 'omniroute' } : null; }, kill: async pid => { process.kill(pid, 'SIGTERM'); } }
  });

  console.log('\n[I1] Découverte dynamique depuis le pool (aucune liste codée en dur)');
  let L = mgr.list();
  ok(L.length === 3 && L.map(x => x.label).join('') === 'ABC', '3 instances de la famille OmniRoute, dans l’ordre A, B, C (le fournisseur générique est ignoré)');
  ok(L[0].primary && L[0].name === 'OmniRoute A' && L[0].port === pa && L[1].name === 'OmniRoute B' && L[1].port === pb && !L[1].primary, 'nom clair et port propres à chaque instance');
  ok(L[0].dataDir === path.join(home, '.omniroute') && L[1].dataDir === path.join(home, '.omniroute-' + pb) && L[1].dataDirExists && !L[2].dataDirExists, 'dossier de données par instance (convention ~/.omniroute-<port>)');
  ok(L[1].autostart === true && L[2].autostart === false && L[2].enabled === false, 'démarrage automatique par défaut : oui si l’instance est déjà initialisée, non sinon');
  ok(L[0].service.state === 'ok' && L[0].service.models === 65, 'instance principale : état lu sur son service historique');
  ok(portOf('http://localhost:20129/v1') === 20129 && isLocalBase('http://127.0.0.1:1/v1') && !isLocalBase('https://exemple.com/v1'), 'port et caractère local déduits de l’URL de base');

  console.log('\n[I2] Sonde indépendante : chaque instance a son propre état');
  let b = await mgr.check(B.id), c = await mgr.check(C.id);
  ok(b.service.state === 'stopped' && c.service.state === 'stopped', 'B et C arrêtées détectées séparément (A reste « ok »)');
  ok(mgr.list()[0].service.state === 'ok', 'l’état de A n’est pas affecté par B ni C');

  console.log('\n[I3] Démarrage automatique : seulement les instances activées, initialisées et autorisées');
  mgr.startAll({ reason: 'test' });
  ok(await until(() => mgr.one(B.id).service.state === 'ok'), 'B arrêtée → démarrée par l’application → fonctionnelle (' + mgr.one(B.id).service.detail + ')');
  b = mgr.one(B.id);
  ok(b.service.launchedByApp && b.service.models === 2 && b.watching, 'B : lancée par l’application, sondée avec SA clé (2 modèles), surveillée');
  const proof = path.join(home, '.omniroute-' + pb, 'started-' + pb + '.txt');
  ok(fs.existsSync(proof) && /PORT=/.test(fs.readFileSync(proof, 'utf8')) && fs.readFileSync(proof, 'utf8').endsWith('PORT=' + pb), 'B démarrée avec son port et son dossier de données (DATA_DIR) propres');
  await sleep(700);
  ok(mgr.one(C.id).service.state !== 'ok' && !mgr.one(C.id).watching && !fs.existsSync(path.join(home, '.omniroute-' + pc)), 'C (désactivée, jamais initialisée) : ni démarrée, ni surveillée, aucun dossier créé');
  ok(!primaryCalls.some(x => /setAutostart|watch|stop|ensureRunning/.test(x)), 'aucune action du gestionnaire sur le service de l’instance principale');

  console.log('\n[I4] Panne de B : la surveillance de B la relance seule');
  let pid1 = kids[kids.length - 1].pid; process.kill(pid1, 'SIGTERM');
  ok(await until(() => kids.length >= 2 && mgr.one(B.id).service.state === 'ok' && kids[kids.length - 1].pid !== pid1, 10000), 'B tuée → détectée → relancée → de nouveau fonctionnelle (nouveau processus)');
  ok(mgr.one(B.id).service.restarts >= 2, 'relances comptées pour B uniquement (' + mgr.one(B.id).service.restarts + ')');

  console.log('\n[I5] Arrêt volontaire puis redémarrage (instance indisponible → redevenue disponible)');
  b = await mgr.stop(B.id);
  ok(b.service.state === 'stopped' && b.held === true, 'B arrêtée volontairement : état « arrêté », tenue arrêtée');
  const n = kids.length; await sleep(1200);
  ok(kids.length === n && mgr.one(B.id).service.state === 'stopped', 'aucune relance automatique tant qu’elle est tenue arrêtée');
  b = await mgr.start(B.id);
  ok(b.service.state === 'ok' && b.held === false && kids.length === n + 1, 'Démarrer → B de nouveau fonctionnelle');
  let err = ''; try { await mgr.stop('omniroute'); } catch (e) { err = e.message; }
  ok(/principale/.test(err), 'l’instance principale ne peut pas être arrêtée par ce chemin');
  err = ''; try { await mgr.stop('inconnue'); } catch (e) { err = e.message; }
  ok(/introuvable/.test(err), 'instance inconnue refusée');

  console.log('\n[I6] Réglage par instance : démarrage automatique désactivé pour B');
  b = mgr.setAutostart(B.id, false);
  ok(b.autostart === false && settings.omniInstanceAutostart[B.id] === false, 'réglage mémorisé par instance');
  process.kill(kids[kids.length - 1].pid, 'SIGTERM');
  ok(await until(() => mgr.one(B.id).service.state === 'stopped'), 'B tombe : détectée');
  const n2 = kids.length; await sleep(1200);
  ok(kids.length === n2, 'pas de relance automatique (réglage respecté)');
  b = await mgr.start(B.id);
  ok(b.service.state === 'ok' && kids.length === n2 + 1, 'démarrage À LA DEMANDE possible même sans démarrage automatique');
  err = ''; try { mgr.setAutostart('omniroute', false); } catch (e) { err = e.message; }
  ok(/principale/.test(err), 'le réglage de l’instance principale n’est pas touché par ce chemin');

  console.log('\n[I7] Démarrage explicite d’une instance jamais initialisée (C) : dossier créé sur demande seulement');
  pool.setProvider(C.id, { enabled: true });
  c = await mgr.start(C.id);
  ok(c.service.state === 'ok' && fs.existsSync(path.join(home, '.omniroute-' + pc, 'started-' + pc + '.txt')), 'C démarrée sur son port, dossier de données créé à la demande');
  ok(mgr.one(B.id).service.state === 'ok' && mgr.one(C.id).service.models === 2, 'B et C fonctionnent en parallèle, chacune avec sa clé');

  console.log('\n[I8] Évolution du pool : instance supprimée ou déplacée');
  pool.removeProvider(C.id);
  L = mgr.list();
  ok(L.length === 2 && !mgr._entries.has(C.id), 'instance supprimée → son service est retiré');
  const pd = await freePort(); pool.setProvider(B.id, { baseUrl: 'http://localhost:' + pd + '/v1' });
  b = await mgr.check(B.id);
  ok(b.port === pd && b.service.state === 'stopped', 'port modifié → service recréé sur le nouveau port (arrêté : rien n’y écoute)');

  console.log('\n[I9] Lanceur Windows par instance');
  const env = { APPDATA: 'C:\\Users\\X\\AppData\\Roaming', ProgramFiles: 'C:\\Program Files' };
  const la = omniLauncher({ env, exists: () => true }), lb = omniInstanceLauncher({ port: 20129, dataDir: 'C:\\Users\\X\\.omniroute-20129', env, exists: () => true });
  ok(la.available && !la.args.includes('--port') && !la.env, 'instance principale : lanceur inchangé (ni --port ni DATA_DIR)');
  ok(lb.available && lb.cmd === la.cmd && lb.args.join(' ').includes('serve --port 20129') && lb.args.includes('--no-open') && lb.env.DATA_DIR === 'C:\\Users\\X\\.omniroute-20129' && lb.env.PORT === '20129', 'instance supplémentaire : même exécutable, « serve --port 20129 », DATA_DIR propre');
  ok(!omniInstanceLauncher({ port: 0, dataDir: 'x', env, exists: () => true }).available && !omniInstanceLauncher({ port: 20130, dataDir: '', env, exists: () => true }).available, 'port ou dossier manquant → lanceur indisponible');
  ok(!omniInstanceLauncher({ port: 20130, dataDir: 'x', env, exists: () => false }).available, 'OmniRoute introuvable → lanceur indisponible (raison transmise)');

  console.log('\n[I10] Isolation de OMNIROUTE_API_KEY pour toute instance supplémentaire (Bravo 20129 inclus)');
  const mainSrc = fs.readFileSync(path.join(process.env.SRC, 'main.js'), 'utf8');
  const m = mainSrc.match(/const OMNI_INSTANCE_ENV = (\{[^;]*\});/);
  const md = mainSrc.match(/const OMNI_INSTANCE_ENV_DEFAULT = (\{[^;]*\});/);
  // Exigence modifiée (architecture N instances) : plus AUCUN port codé en dur (l'entrée 20129 était redondante avec le défaut) ;
  // l'isolation est la règle par défaut de toute instance supplémentaire, et un réglage omniInstanceEnv (par port) peut ajouter des variables.
  ok(!m && !!md && /^\{\s*OMNIROUTE_API_KEY:\s*undefined\s*\}$/.test(md[1]) && /extraEnv:\s*instanceEnvOf\(port\)/.test(mainSrc) && /\.\.\.OMNI_INSTANCE_ENV_DEFAULT,\s*\.\.\.o/.test(mainSrc) && !/2012\d|2013\d/.test((mainSrc.match(/const OMNI_INSTANCE_ENV_DEFAULT[\s\S]{0,700}instanceEnvOf[^\n]*/) || [''])[0]), 'main.js : isolation de OMNIROUTE_API_KEY générique (aucun port codé), valeur par défaut inchangée pour toute instance supplémentaire');
  const RULE = { 20129: { OMNIROUTE_API_KEY: undefined } }, DEF = { OMNIROUTE_API_KEY: undefined };
  const mk = (port) => omniInstanceLauncher({ port, dataDir: 'C:\\d\\' + port, env, exists: () => true, extraEnv: RULE[port] || DEF });
  const lB = mk(20129), lC = mk(20130), lD = mk(20133), lA = omniLauncher({ env, exists: () => true });
  ok('OMNIROUTE_API_KEY' in lB.env && lB.env.OMNIROUTE_API_KEY === undefined, 'Bravo 20129 : OMNIROUTE_API_KEY neutralisée (undefined)');
  ok(lB.env.DATA_DIR === 'C:\\d\\20129' && lB.env.PORT === '20129', 'Bravo : DATA_DIR et PORT corrects');
  ok('OMNIROUTE_API_KEY' in lC.env && lC.env.OMNIROUTE_API_KEY === undefined && lC.env.DATA_DIR === 'C:\\d\\20130' && lC.env.PORT === '20130', 'Charlie 20130 : isolé comme Bravo, DATA_DIR/PORT corrects');
  ok('OMNIROUTE_API_KEY' in lD.env && lD.env.OMNIROUTE_API_KEY === undefined && lD.env.PORT === '20133', 'future instance Delta 20133 : isolée par défaut');
  ok(!lA.env && !('extraEnv' in lA), 'Alpha 20128 : lanceur principal non concerné (aucun env)');
  const ld = omniInstanceLauncher({ port: 20129, dataDir: 'X', env, exists: () => true });
  ok(JSON.stringify(Object.keys(ld.env).sort()) === '["DATA_DIR","PORT"]' && ld.env.DATA_DIR === 'X' && ld.env.PORT === '20129', 'défaut sans extraEnv : env inchangé (DATA_DIR + PORT seulement)');
  const lo = omniInstanceLauncher({ port: 20129, dataDir: 'X', env, exists: () => true, extraEnv: { PORT: '1', DATA_DIR: 'Y' } });
  ok(lo.env.PORT === '20129' && lo.env.DATA_DIR === 'X', 'extraEnv ne peut pas écraser DATA_DIR ni PORT');
  const probe = (le) => require('child_process').spawnSync(process.execPath, ['-e', 'process.stdout.write(String("OMNIROUTE_API_KEY" in process.env))'], { env: { ...process.env, OMNIROUTE_API_KEY: 'valeur-factice-test', ...(le.env || {}) }, encoding: 'utf8' }).stdout;
  ok(probe(lB) === 'false' && probe(lC) === 'false' && probe(lD) === 'false' && probe({}) === 'true', 'processus réel (fusion identique à omniroute-service) : variable absente chez Bravo, Charlie et Delta ; présente sans isolation (témoin)');

  mgr.dispose(); for (const k of kids) { try { k.kill('SIGTERM'); } catch {} }
  console.log('\nINSTANCES: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
