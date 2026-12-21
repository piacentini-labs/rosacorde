// Processus principal RÉEL (main.js) + deux faux OmniRoute (serveurs HTTP locaux) : cloisonnement des instances A / B
// (clés, adresses), ports proposés, migration de clé sans réécrire l'instance principale, ressources, rapport d'auto-test.
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), net = require('net');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'instmain-'));
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement';
process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json');
process.env.RESOURCE_CONFIG_FILE_TEST = path.join(tmp, 'resource-config.json');
process.env.APP_DATA_TEST = tmp;
process.env.OMNI_SERVICE_DISABLE = '1';
const handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({}), setApplicationMenu() {} }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
require(path.join(SRC, 'main.js'));
const { createEnginePool } = require(path.join(SRC, 'engine-pool.js'));
// Faux OmniRoute : n'accepte QUE sa propre clé ; note toutes les clés reçues (preuve du cloisonnement).
const fakeOmni = (name, goodKey) => { const seen = []; const srv = http.createServer((q, res) => {
  const auth = String(q.headers.authorization || ''); seen.push(auth.replace('Bearer ', ''));
  let b = ''; q.on('data', d => b += d); q.on('end', () => {
    if (auth !== 'Bearer ' + goodKey) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":"invalid api key"}'); }
    if (q.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'auto' }, { id: 'modele-' + name }] })); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ model: 'reel-' + name, choices: [{ message: { content: 'réponse de ' + name } }] }));
  }); }); return { srv, seen }; };
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', r));
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
(async () => {
  const A = fakeOmni('A', 'sk-AAAA-cle-alpha'), B = fakeOmni('B', 'sk-BBBB-cle-bravo');
  await listen(A.srv); await listen(B.srv); await new Promise(r => setTimeout(r, 50));
  const pa = A.srv.address().port, pb = B.srv.address().port;
  const baseA = 'http://127.0.0.1:' + pa + '/v1', baseB = 'http://localhost:' + pb + '/v1';
  const pubA = () => handlers['keys-list']().providers.find(p => p.id === 'omniroute');

  console.log('\n[MI1] Instance principale + ajout d’une instance par l’interface (aucune modification de code)');
  let r = await handlers['keys-migrate'](null, baseA, 'sk-AAAA-cle-alpha');
  ok(r.ok && pubA().baseUrl === baseA && pubA().family === 'omniroute' && pubA().instanceLabel === 'A', 'instance principale A : famille OmniRoute, repère A, clé migrée');
  const pB = await handlers['omni-instance-add'](null, { port: pb });
  ok(pB.family === 'omniroute' && pB.instanceLabel === 'B' && pB.label === 'OmniRoute B' && pB.baseUrl === baseB, 'instance B ajoutée : repère B, nom « OmniRoute B », port ' + pb);
  let err = ''; try { await handlers['omni-instance-add'](null, { port: pb }); } catch (e) { err = e.message; }
  ok(/existe déjà/.test(err), 'même port refusé une seconde fois');
  err = ''; try { await handlers['omni-instance-add'](null, { port: 20131 }); } catch (e) { err = e.message; }
  ok(/réservé/.test(err), 'port auxiliaire d’OmniRoute (20131) refusé : ' + err.slice(0, 60) + '…');
  let L = await handlers['omni-instances']();
  ok(L.length === 2 && L[0].name === 'OmniRoute A' && L[0].primary && L[1].name === 'OmniRoute B' && L[1].port === pb && !L[1].primary, 'liste des instances : OmniRoute A (principale), OmniRoute B');

  console.log('\n[MI2] Ports proposés : suite de la série, ports réservés et occupés sautés');
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'instpool-')); const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };
  const pool = createEnginePool({ file: path.join(dir2, 'p.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  const inRange = p => p >= 20000 && p <= 20999;
  ok(inRange(pool.nextInstancePort()) && pool.nextInstanceLabel() === 'B', 'après A (20128) : B reçoit un port de la plage dédiée 20000–20999 (' + pool.nextInstancePort() + ')');
  const b1 = pool.addOmniInstance({}), b2 = pool.addOmniInstance({});
  ok(inRange(new URL(b1.baseUrl).port) && inRange(new URL(b2.baseUrl).port) && b1.baseUrl !== b2.baseUrl && pool.nextInstanceLabel() === 'D', 'ports distincts dans la plage, repère suivant D');
  ok(pool.nextInstancePort(p => p === 20000) !== 20000, 'port signalé occupé → jamais proposé');
  const seen2 = new Set(); for (let i = 0; i < 7; i++) { const x = pool.addOmniInstance({}); seen2.add(new URL(x.baseUrl).port); }
  ok(seen2.size === 7 && [...seen2].every(p => inRange(Number(p))), '7 instances supplémentaires sans modifier le code : 7 ports distincts dans la plage');
  const pool2 = createEnginePool({ file: path.join(dir2, 'q.json'), crypt, reservedPorts: [20000] });
  pool2.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20001/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  ok(pool2.nextInstancePort() === 20002, 'ports réservés remplaçables et ports du registre sautés (aucune valeur figée dans la logique)');
  const nx = await handlers['omni-instance-next']();
  ok(nx.label === 'C' && nx.port !== pa && nx.port !== pb && inRange(nx.port), 'proposition via l’interface : repère C, port réellement libre de la plage ' + nx.port);

  console.log('\n[MI3] Cloisonnement : chaque instance n’utilise que SES clés');
  err = ''; try { await handlers['omni-chat'](null, { base: baseB, key: '' }, { model: 'auto', messages: [] }); } catch (e) { err = e.message; }
  ok(/Clé OmniRoute manquante pour l’instance B/.test(err) && B.seen.length === 0, 'B sans clé : erreur claire, AUCUNE requête envoyée sans clé (' + err + ')');
  await handlers['key-add'](null, { providerId: pB.id, account: 'Compte démo B', secret: 'sk-BBBB-cle-bravo' });
  r = await handlers['omni-chat'](null, { base: baseB, key: '' }, { model: 'auto', messages: [] });
  ok(r.choices[0].message.content === 'réponse de B' && B.seen.every(k => k === 'sk-BBBB-cle-bravo'), 'requête vers B : servie par B avec la clé de B');
  r = await handlers['omni-chat'](null, { base: baseA, key: '' }, { model: 'auto', messages: [] });
  ok(r.choices[0].message.content === 'réponse de A' && A.seen.every(k => k === 'sk-AAAA-cle-alpha'), 'requête vers A : servie par A avec la clé de A');
  ok(!A.seen.includes('sk-BBBB-cle-bravo') && !B.seen.includes('sk-AAAA-cle-alpha'), 'aucune clé d’une instance n’a été envoyée à l’autre');
  const kB = handlers['keys-list']().keys.find(k => k.providerId === pB.id);
  await handlers['key-set'](null, kB.id, { enabled: false });
  const nB = B.seen.length; err = ''; try { await handlers['omni-chat'](null, { base: baseB, key: '' }, { model: 'auto', messages: [] }); } catch (e) { err = e.message; }
  ok(/manquante pour l’instance B/.test(err) && B.seen.length === nB, 'clé de B désactivée : B refuse, sans requête, et la clé de A n’est pas utilisée à sa place');
  await handlers['key-set'](null, kB.id, { enabled: true });

  console.log('\n[MI4] Migration d’une clé saisie : jamais de réécriture de l’instance principale');
  r = await handlers['keys-migrate'](null, baseB, 'sk-BBBB-deuxieme-cle');
  ok(r.ok && pubA().baseUrl === baseA && handlers['keys-list']().keys.filter(k => k.providerId === pB.id).length === 2, 'clé saisie alors que B est sélectionnée → ajoutée à B ; adresse de A inchangée');
  const other = 'http://localhost:' + (await freePort()) + '/v1';
  r = await handlers['keys-migrate'](null, other, 'sk-XXXX-inconnue');
  ok(!r.ok && /déclarez d’abord/.test(r.reason) && pubA().baseUrl === baseA && handlers['keys-list']().keys.length === 3, 'adresse inconnue (multi-instances) → refus explicite, rien n’est modifié');

  console.log('\n[MI5] État par instance (sonde avec la clé de l’instance) et ressources');
  L = await handlers['omni-instances-check']();
  ok(L[1].service.state === 'ok' && L[1].service.models === 2, 'B sondée avec SA clé : fonctionnelle, 2 modèles');
  const pC = await handlers['omni-instance-add'](null, { port: await freePort() });
  const c = await handlers['omni-instance-check'](null, pC.id);
  ok(c.name === 'OmniRoute C' && c.service.state === 'stopped' && c.dataDirExists === false && c.autostart === false, 'C déclarée mais jamais démarrée : « arrêtée », pas de dossier, pas de démarrage automatique implicite');
  await handlers['key-add'](null, { providerId: pC.id, account: 'Compte démo C', secret: 'sk-CCCC-cle-charlie' });
  const R = await handlers['resources-list'](null, 'text');
  const rb = R.resources.filter(x => x.providerId === pB.id), rc = R.resources.filter(x => x.providerId === pC.id);
  ok(rb.length === 2 && rb.every(x => x.model === 'auto') && rc.length === 1 && rc[0].model === 'auto', 'toute instance OmniRoute fournit une ressource (stratégie « auto ») sans réglage manuel');
  await handlers['provider-remove'](null, pC.id);
  ok((await handlers['omni-instances']()).length === 2, 'instance supprimée → retirée de la liste');

  console.log('\n[MI6] Nom clair des instances (migration des libellés génériques)');
  const f3 = path.join(dir2, 'r.json');
  fs.writeFileSync(f3, JSON.stringify({ version: 1, keys: [], providers: [
    { id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, defaultModel: '' },
    { id: 'p1', label: 'Omniroute', baseUrl: 'http://localhost:20129/v1', kind: 'local', enabled: true, priority: 2, builtin: false, defaultModel: 'auto/multimodal' },
    { id: 'p2', label: 'OmniRoute de secours', baseUrl: 'http://localhost:20130/v1', kind: 'local', enabled: false, priority: 3, builtin: false, defaultModel: '' },
    { id: 'p3', label: 'Autre', baseUrl: 'https://exemple.invalid/v1', kind: 'remote', enabled: true, priority: 4, builtin: false, defaultModel: 'm' }] }));
  const P3 = createEnginePool({ file: f3, crypt }).listPublic().providers;
  ok(P3[0].label === 'OmniRoute' && P3[0].instanceLabel === 'A' && P3[1].label === 'OmniRoute B' && P3[1].instanceLabel === 'B', 'données antérieures : « Omniroute » sur 20129 → « OmniRoute B »');
  ok(P3[2].label === 'OmniRoute de secours' && P3[2].instanceLabel === 'C' && P3[2].enabled === false && P3[1].defaultModel === 'auto/multimodal' && !P3[3].family, 'libellé personnalisé, état, modèle par défaut et autres fournisseurs inchangés');

  console.log('\n[MI7] Rapport de l’auto-test réel');
  const file = await handlers['selftest-save'](null, { summary: '12/12', results: [{ n: 1, ok: true, got: 'clé sk-SECRET-123456 Bearer abcdef123456' }] });
  const saved = fs.readFileSync(file, 'utf8');
  ok(fs.existsSync(file) && !/SECRET-123456|abcdef123456/.test(saved) && (await handlers['selftest-last']()).summary === '12/12', 'rapport enregistré et relu, aucune clé en clair');

  A.srv.close(); B.srv.close();
  console.log('\nINSTANCES-MAIN: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
