// Attribution DYNAMIQUE des ports : plage 20000–20999, bind RÉEL sur 127.0.0.1, ports du registre / réservés ignorés, port occupé par un autre
// processus (vrai processus), conflit au redémarrage → réattribution automatique, reconnaissance de sa propre instance, persistance,
// identité (dossier de données) conservée, 11 / 20 / 100 instances sans modification du code.
const net = require('net'), path = require('path'), fs = require('fs'), os = require('os');
const { spawn } = require('child_process');
const SRC = process.env.SRC;
const { PORT_RANGE, canBind, isPortFree, pickPort, pickPortSync, pickDataDir } = require(path.join(SRC, 'port-allocator.js'));
const { createEnginePool } = require(path.join(SRC, 'engine-pool.js'));
const { createInstanceManager, portOf } = require(path.join(SRC, 'omniroute-instances.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ports-'));
const listenOn = (port, host = '127.0.0.1') => new Promise((res, rej) => { const s = net.createServer(); s.once('error', rej); s.listen(port, host, () => res(s)); });
const closeSrv = s => new Promise(r => s.close(() => r()));
// Vrai processus étranger qui occupe un port (jamais touché par l'application).
const foreign = port => new Promise((res, rej) => {
  const c = spawn(process.execPath, ['-e', `require('net').createServer().listen(${port},'127.0.0.1',()=>console.log('up'));setInterval(()=>{},1e6)`], { stdio: ['ignore', 'pipe', 'ignore'] });
  c.stdout.once('data', () => res(c)); c.once('error', rej); setTimeout(() => rej(Error('processus étranger non démarré')), 8000);
});
const newPool = f => createEnginePool({ file: path.join(tmp, f), crypt });
const seedA = pool => pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });

(async () => {
  let err = '';
  console.log('\n[P1] Plage dédiée 20000–20999 et bind réel');
  ok(PORT_RANGE.min === 20000 && PORT_RANGE.max === 20999, 'plage 20000–20999');
  const picked = []; for (let i = 0; i < 60; i++) picked.push(await pickPort({ taken: picked }));
  ok(new Set(picked).size === 60 && picked.every(p => p >= 20000 && p <= 20999), '60 ports distincts tous dans la plage');
  const free = await pickPort({}); ok(await canBind(free), 'port choisi : bind réel réussi (' + free + ')');
  const srv = await listenOn(free);
  ok(!(await canBind(free)) && !(await isPortFree(free)), 'port tenu par un écouteur réel → bind refusé, pas « libre »');
  await closeSrv(srv); await sleep(50);
  ok(await canBind(free) && await canBind(free), 'socket de test libéré immédiatement : le port est de nouveau bindable (deux fois de suite)');
  ok(!(await canBind(0)) && !(await canBind(70000)) && !(await canBind('abc')), 'ports invalides → indisponibles');
  const slow = await Promise.race([pickPort({ range: { min: 20000, max: 20000 }, probe: async () => false }).catch(() => 'epuise'), sleep(500).then(() => 'bloque')]);
  ok(slow === 'epuise', 'un port jugé indisponible n’est jamais retenu ; plage épuisée → erreur claire (pas de boucle infinie)');
  ok(!(await canBind(20500, { host: '203.0.113.9', timeoutMs: 300 })), 'bind impossible (adresse non locale) ou délai dépassé → indisponible');

  console.log('\n[P2] Ports du registre, ports réservés, port occupé par un autre processus');
  const r5 = { min: 20700, max: 20704 };
  const p = await pickPort({ range: r5, taken: [20700, 20701], reserved: [20702, 20703], random: () => 0 });
  ok(p === 20704, 'registre (20700, 20701) et réservés (20702, 20703) ignorés → seul 20704 reste');
  const ch = await foreign(20810);
  ok(!(await canBind(20810)) && !(await isPortFree(20810)), 'port occupé par un autre PROCESSUS réel : indisponible');
  const q = await pickPort({ range: { min: 20810, max: 20811 }, random: () => 0 });
  ok(q === 20811, 'recherche : saute le port tenu par l’autre processus (20810) → 20811');
  ch.kill(); await sleep(300);
  ok(await canBind(20810), 'processus étranger terminé → port de nouveau libre');
  const syncP = pickPortSync({ range: r5, taken: [20700], reserved: [20701], isBusy: x => x === 20702 });
  ok(syncP === 20703, 'variante synchrone (outils/tests) : registre, réservés et « occupé » sautés');
  const pl = newPool('reg.json'); seedA(pl);
  const used = new Set(); for (let i = 0; i < 5; i++) { const np = await pickPort({ taken: pl.usedPorts(), probe: async x => !pl.isReservedPort(x) && await isPortFree(x) }); used.add(np); pl.addOmniInstance({ port: np }); }
  ok(used.size === 5 && !pl.usedPorts().some((x, i, a) => a.indexOf(x) !== i), 'ports du registre jamais réattribués');
  try { pl.addOmniInstance({ port: 20131 }); } catch (e) { err = e.message; }
  ok(/réservé/.test(err), 'port réservé d’OmniRoute (20131) refusé');

  console.log('\n[P3] 11, 20 et 100 instances sans modification du code');
  for (const N of [11, 20, 100]) {
    const home = path.join(tmp, 'home' + N); fs.mkdirSync(home);
    const pool = newPool('n' + N + '.json'); seedA(pool);
    const t0 = Date.now(); const labels = new Set(), dirs = new Set();
    for (let i = 1; i < N; i++) {
      const port = await pickPort({ taken: pool.usedPorts(), probe: async x => !pool.isReservedPort(x) && await isPortFree(x) });
      const dd = pickDataDir({ home, port, claimed: pool.claimedDataDirs(), exists: fs.existsSync, avoidExisting: true });
      const inst = pool.addOmniInstance({ port, dataDir: dd }); labels.add(inst.instanceLabel); dirs.add(inst.dataDir);
    }
    const insts = pool.listPublic().providers.filter(x => x.family === 'omniroute');
    const ports = insts.filter(x => !x.builtin).map(x => portOf(x.baseUrl));
    ok(insts.length === N && new Set(ports).size === N - 1 && ports.every(x => x >= 20000 && x <= 20999), N + ' instances : ports tous distincts, dans la plage (' + (Date.now() - t0) + ' ms)');
    ok(labels.size === N - 1 && dirs.size === N - 1, N + ' instances : repères et dossiers de données tous distincts');
  }

  console.log('\n[P4] Conflit au redémarrage : réattribution automatique, identité et persistance');
  const home = path.join(tmp, 'homeC'); fs.mkdirSync(home);
  const file = path.join(tmp, 'conf.json');
  const pool = createEnginePool({ file, crypt }); seedA(pool);
  const portB = await pickPort({ taken: pool.usedPorts() });
  const B = pool.addOmniInstance({ port: portB });                        // créée SANS dossier épinglé (instance « historique » : convention ~/.omniroute-<port>)
  const portC = await pickPort({ taken: [...pool.usedPorts(), portB] });
  const Cc = pool.addOmniInstance({ port: portC, dataDir: path.join(home, '.omniroute-' + portC) });
  const dataDirB0 = path.join(home, '.omniroute-' + portB);
  fs.mkdirSync(dataDirB0, { recursive: true }); fs.writeFileSync(path.join(dataDirB0, 'identite.txt'), 'donnees de B');
  let settings = { omniInstanceEnv: { [portB]: { MA_VARIABLE: 'x' } } }; const launches = [], ensure = [];
  const procs = {}; // port → { pid, isOmni, cmdline } (simule netstat + ligne de commande)
  const stubSvc = o => { let st = { state: 'stopped', autostart: true }; return { state: () => st, probe: async () => ({ state: 'stopped' }), check: async () => st, ensureRunning: async () => { ensure.push({ base: o.base, launcher: o.launcher }); return st; }, setAutostart: v => { st = { ...st, autostart: v }; }, watch() {}, stop() {}, watching: () => false }; };
  const tools = { find: async port => procs[port] || null, kill: async () => { throw Error('ne doit jamais tuer'); } };
  const mgr = createInstanceManager({ pool, home, readSettings: () => settings, writeSettings: s => { settings = JSON.parse(JSON.stringify(s)); },
    makeLauncher: ({ port, dataDir }) => { launches.push({ port, dataDir }); return { available: true, cmd: 'x', args: [], env: { DATA_DIR: dataDir, PORT: String(port) } }; },
    serviceFactory: stubSvc, processTools: tools });
  mgr.sync();
  const pinned = pool.listPublic().providers.find(x => x.id === B.id);
  ok(pinned.dataDir === dataDirB0, 'identité : dossier de données de B épinglé dans le registre = valeur de la convention (aucun changement pour une instance existante)');
  ok((await Promise.all([mgr.ensurePortUsable(B.id), mgr.ensurePortUsable(B.id)])).every(x => x === null), 'port libre (bind réel), deux contrôles simultanés : aucune action, aucun faux conflit');

  const other = await foreign(portB);
  procs[portB] = { pid: other.pid, listenerPid: other.pid, isOmni: false, cmdline: '' };
  const res = await mgr.ensurePortUsable(B.id);
  const after = pool.listPublic().providers.find(x => x.id === B.id), newPort = portOf(after.baseUrl);
  ok(res && res.changed && res.changed.from === portB && res.changed.to === newPort && newPort !== portB, 'port occupé par une autre application : conflit détecté, nouveau port ' + newPort);
  ok(newPort >= 20000 && newPort <= 20999 && await canBind(newPort) && newPort !== portC, 'nouveau port : dans la plage, réellement bindable, distinct des autres instances');
  ok(!await canBind(portB), 'le processus tiers n’a pas été touché (il écoute toujours son port)');
  ok(after.dataDir === dataDirB0 && fs.readFileSync(path.join(dataDirB0, 'identite.txt'), 'utf8') === 'donnees de B', 'IDENTITÉ : dossier de données inchangé après le changement de port, données intactes');
  ok(Array.isArray(after.portHistory) && after.portHistory.length === 1 && after.portHistory[0].from === portB && after.portHistory[0].to === newPort && /occupé/.test(after.portHistory[0].reason), 'changement et avertissement enregistrés (portHistory)');
  ok(mgr.one(B.id).port === newPort && mgr.one(B.id).dataDir === dataDirB0 && mgr.one(B.id).portHistory.length === 1, 'le gestionnaire expose le nouveau port, le même dossier et l’historique');
  ok(settings.omniInstanceEnv[newPort] && settings.omniInstanceEnv[newPort].MA_VARIABLE === 'x' && settings.omniInstanceEnv[portB] === undefined, 'réglages propres à l’instance (indexés par port) suivent le nouveau port');
  const reloaded = createEnginePool({ file, crypt }).listPublic().providers.find(x => x.id === B.id);
  ok(portOf(reloaded.baseUrl) === newPort && reloaded.dataDir === dataDirB0, 'persistance : le nouveau port est conservé après rechargement du registre');
  ok(await mgr.ensurePortUsable(B.id) === null && pool.listPublic().providers.find(x => x.id === B.id).portHistory.length === 1, 'prochain contrôle : port utilisable, plus aucune réattribution');
  mgr.sync(); const lastL = launches.filter(l => l.port === newPort).pop();
  ok(lastL && lastL.dataDir === dataDirB0, 'lanceur reconstruit : nouveau port ET ancien dossier de données');

  console.log('\n[P5] Démarrage au lancement de l’application sur un port pris');
  other.kill(); await sleep(300);
  const other2 = await foreign(newPort);
  procs[newPort] = { pid: other2.pid, listenerPid: other2.pid, isOmni: false, cmdline: '' };
  ensure.length = 0;
  await mgr.startAll({ reason: 'test' });
  const afterStart = pool.listPublic().providers.find(x => x.id === B.id), port2 = portOf(afterStart.baseUrl);
  const bLaunch = ensure.filter(e => e.launcher && e.launcher.env && e.launcher.env.DATA_DIR === dataDirB0).pop();
  ok(port2 !== newPort && bLaunch && bLaunch.launcher.env.PORT === String(port2) && bLaunch.base.includes(':' + port2), 'startAll : conflit → démarrage sur le nouveau port ' + port2 + ' (PORT et base cohérents)');
  ok(afterStart.dataDir === dataDirB0 && afterStart.portHistory.length === 2, 'après un deuxième conflit : même dossier de données, historique à 2 entrées');
  other2.kill();

  console.log('\n[P6] Reconnaissance de sa propre instance');
  const own = await listenOn(port2);
  procs[port2] = { pid: 4242, listenerPid: 4243, isOmni: true, cmdline: 'node omniroute.mjs serve --port ' + port2 + ' --no-open' };
  const before = JSON.stringify(pool.listPublic().providers.find(x => x.id === B.id));
  const rOwn = await mgr.ensurePortUsable(B.id);
  ok(rOwn && rOwn.own === true && JSON.stringify(pool.listPublic().providers.find(x => x.id === B.id)) === before, 'port tenu par SA propre instance OmniRoute : reconnu, rien n’est modifié, aucune seconde instance');
  ensure.length = 0; await mgr.startAll({ reason: 'test' });
  ok(portOf(pool.listPublic().providers.find(x => x.id === B.id).baseUrl) === port2, 'startAll avec sa propre instance déjà active : port conservé');
  procs[port2] = { pid: 4244, listenerPid: 4245, isOmni: true, cmdline: 'node omniroute.mjs serve --port ' + (port2 + 7) };
  const mgr2 = createInstanceManager({ pool, home, readSettings: () => settings, writeSettings: () => {}, makeLauncher: () => ({ available: true, cmd: 'x', args: [] }), serviceFactory: stubSvc, processTools: tools });
  mgr2.sync();
  const rOth = await mgr2.ensurePortUsable(B.id);
  ok(rOth && rOth.changed && portOf(pool.listPublic().providers.find(x => x.id === B.id).baseUrl) !== port2, 'OmniRoute lancé sur un AUTRE port (--port différent) n’est pas considéré comme sien → conflit géré');
  await closeSrv(own);

  console.log('\n[P7] Prudence et garde-fous');
  const mgr3 = createInstanceManager({ pool, home, readSettings: () => ({}), writeSettings: () => {}, makeLauncher: () => ({ available: true, cmd: 'x', args: [] }), serviceFactory: stubSvc, processTools: null });
  mgr3.sync();
  const cur = portOf(pool.listPublic().providers.find(x => x.id === Cc.id).baseUrl);
  const holder = await listenOn(cur);
  const rUnknown = await mgr3.ensurePortUsable(Cc.id);
  ok(rUnknown && rUnknown.changed, 'occupant non identifiable mais sonde « arrêtée » (port non bindable) : réattribution');
  await closeSrv(holder);
  ok((await mgr.ensurePortUsable('omniroute')) === null, 'instance principale (Alpha) : jamais réattribuée');
  err = ''; try { pool.reassignInstancePort(Cc.id, 20131); } catch (e) { err = e.message; }
  ok(/réservé/.test(err), 'réattribution vers un port réservé refusée');
  err = ''; try { pool.reassignInstancePort(Cc.id, portOf(pool.listPublic().providers.find(x => x.id === B.id).baseUrl)); } catch (e) { err = e.message; }
  ok(/déjà attribué/.test(err), 'réattribution vers le port d’une autre instance refusée');
  ok(pickDataDir({ home, port: 20500, claimed: [path.join(home, '.omniroute-20500')] }) === path.join(home, '.omniroute-20500-2'), 'dossier déjà revendiqué par une autre instance → suffixe (jamais partagé)');
  ok(pickDataDir({ home, port: 20501, exists: d => d === path.join(home, '.omniroute-20501'), avoidExisting: true }) === path.join(home, '.omniroute-20501-2'), 'nouvelle instance : dossier déjà présent sur le disque évité');

  console.log('\n[P8] Repères techniques A → J et noms d’affichage');
  const IR = require(path.join(SRC, 'instance-registry.js'));
  const names = 'ABCDEFGHIJ'.split('').map(L => IR.displayName(L)).join(' ');
  ok(names === 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett', 'repères A…J → Alpha … Juliett');
  ok(IR.nextFreeLabel(['A', 'B', 'C', 'D']) === 'E' && IR.nextFreeLabel(['A', 'B', 'Charlie']) === 'C', 'un repère « C » est le repère technique de Charlie ; « Charlie » n’en est que le nom affiché');
  ok(IR.instanceName({ instanceLabel: 'C' }) === 'OmniRoute C' && IR.ephemeralKeyName({ instanceLabel: 'C' }) === 'Éphémère Charlie', 'nom technique « OmniRoute C », clé éphémère « Éphémère Charlie » inchangée');

  console.log('\n[P9] Activation indépendante : une instance activée après le lancement démarre, une instance désactivée jamais');
  {
    const h2 = path.join(tmp, 'homeE'); fs.mkdirSync(h2);
    const pl2 = createEnginePool({ file: path.join(tmp, 'act.json'), crypt }); seedA(pl2);
    const mk = async () => { const prt = await pickPort({ taken: pl2.usedPorts() }); const i = pl2.addOmniInstance({ port: prt, dataDir: path.join(h2, '.omniroute-' + prt) }); fs.mkdirSync(i.dataDir, { recursive: true }); return i; };
    const I1 = await mk(), I2 = await mk(), I3 = await mk();
    pl2.setProvider(I1.id, { enabled: false }); pl2.setProvider(I2.id, { enabled: false }); pl2.setProvider(I3.id, { enabled: true });
    const started = []; let st2 = {};
    const svcF = o => { let s = { state: 'stopped', autostart: true }; return { state: () => s, probe: async () => ({ state: 'stopped' }), check: async () => s, ensureRunning: async x => { started.push(o.base); return s; }, setAutostart: v => { s = { ...s, autostart: v }; }, watch() {}, stop() {}, watching: () => false }; };
    const m2 = createInstanceManager({ pool: pl2, home: h2, readSettings: () => st2, writeSettings: s => { st2 = JSON.parse(JSON.stringify(s)); }, makeLauncher: () => ({ available: true, cmd: 'x', args: [] }), serviceFactory: svcF, processTools: null });
    await m2.startAll({ reason: 'test' }); await sleep(100);
    ok(started.length === 1 && started[0] === I3.baseUrl, 'au lancement : seule l’instance activée démarre (les deux désactivées ne sont ni démarrées ni relancées)');
    const prios = () => pl2.listPublic().providers.map(x => x.id + ':' + x.priority).join(',');
    const before2 = prios();
    pl2.setProvider(I1.id, { enabled: true }); m2.sync(); await sleep(600);
    ok(started.length === 2 && started[1] === I1.baseUrl, 'activation de I1 après le lancement : elle est démarrée (sans toucher aux autres)');
    ok(prios() === before2 && pl2.listPublic().providers.find(x => x.id === I2.id).enabled === false, 'priorités des autres instances inchangées ; I2 reste désactivée et arrêtée');
    m2.sync(); m2.sync(); await sleep(300);
    ok(started.length === 2, 'synchronisations répétées : aucun démarrage en double');
    st2 = { omniInstanceAutostart: { [I2.id]: false } }; pl2.setProvider(I2.id, { enabled: true }); m2.sync(); await sleep(600);
    ok(started.length === 2, 'démarrage automatique désactivé pour I2 : l’activer ne la démarre pas (réglage respecté)');
  }

  console.log('\nPORTS-DYNAMIQUES: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
