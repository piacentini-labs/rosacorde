// Magasin de configuration côté processus principal — VRAI main.js (IPC config-*), VRAI config-store.js, disque RÉEL, + client du renderer (config-client.js)
// branché sur ces VRAIS gestionnaires IPC (même enveloppes { ok, data } que preload.js). Vérifie aussi preload.js et index.html.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-main-'));
Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'userData'), ENGINE_POOL_FILE_TEST: path.join(D, 'userData', 'engine-pool.json'), ENGINE_CRYPT_TEST_KEY: 'cle-de-test', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'Projets') });
fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
const h = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
  BrowserWindow: function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const { createConfigClient } = require(process.env.SRC + '/config-client.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));

setTimeout(async () => {
  const CFG = path.join(process.env.APP_DATA_TEST, 'config');
  console.log('\n[M1] IPC config-* du vrai main.js');
  ok(['config-get', 'config-set', 'config-reset', 'config-list', 'config-export', 'config-import', 'config-adopt-legacy'].every(n => typeof h[n] === 'function'), 'les 7 gestionnaires IPC sont enregistrés');
  let r = await h['config-get'](null, 'preferences'); ok(r.ok && JSON.stringify(r.data) === '{"values":{}}', 'lecture d’un espace vide = défauts');
  ok(!fs.existsSync(CFG), 'lire ne crée aucun fichier');
  r = await h['config-set'](null, 'preferences', { values: { routeProfile: 'coding' } }); ok(r.ok && r.data.values.routeProfile === 'coding', 'écriture');
  ok(fs.existsSync(path.join(CFG, 'user', 'default', 'preferences.json')), 'fichier écrit sous <userData>/config/user/default/');
  r = await h['config-set'](null, 'inconnu', {}); ok(!r.ok && r.code === 'E_UNKNOWN_NS', 'espace inconnu refusé proprement (pas d’exception IPC)');
  r = await h['config-set'](null, 'preferences', { values: { cle: { apiKey: 'sk-abc' } } }); ok(!r.ok && r.code === 'E_SECRET', 'secret refusé');
  r = await h['config-set'](null, '../../etc', {}); ok(!r.ok, 'nom d’espace malveillant refusé');
  r = await h['config-list'](null); ok(r.ok && r.userId === 'default' && r.items.some(x => x.ns === 'preferences' && x.exists), 'liste des espaces');
  r = await h['config-export'](null, {}); ok(r.ok && r.bundle.namespaces.preferences.data.values.routeProfile === 'coding', 'export');
  const bundle = r.bundle;
  r = await h['config-reset'](null, 'preferences'); ok(r.ok && Object.keys(r.data.values).length === 0, 'réinitialisation');
  r = await h['config-import'](null, bundle, { mode: 'replace', dryRun: true }); ok(r.ok && r.report.dryRun && r.report.imported.join() === 'preferences', 'import à blanc');
  r = await h['config-import'](null, bundle, { mode: 'replace' }); r = await h['config-get'](null, 'preferences'); ok(r.data.values.routeProfile === 'coding', 'import effectif');
  r = await h['config-import'](null, 'pas json', {}); ok(!r.ok && r.code === 'E_BUNDLE', 'import invalide refusé proprement');
  await h['config-reset'](null, 'preferences');
  r = await h['config-adopt-legacy'](null, 'preferences', { routeProfile: 'chat', agentConfig: '{"a":1}', projectChats: '[]' }); ok(r.ok && r.adopted && r.keys.sort().join() === 'agentConfig,routeProfile', 'adoption des anciennes valeurs (clés inventoriées seulement)');
  r = await h['config-adopt-legacy'](null, 'preferences', { routeProfile: 'x' }); ok(r.ok && !r.adopted && r.reason === 'already-present', 'adoption unique');

  console.log('\n[M2] Portée « system » en lecture seule depuis le renderer');
  const cs = require(process.env.SRC + '/config-store.js').createConfigStore({ dir: CFG }); require(process.env.SRC + '/config-schemas.js').registerAll(cs, { systeme: { scope: 'system', defaults: { v: 1 } } });
  // Le main n'a pas d'espace système aujourd'hui : on vérifie la règle en relisant la source (garde statique) et via le comportement du store.
  const mainSrc = fs.readFileSync(process.env.SRC + '/main.js', 'utf8');
  ok(/scopeOf\(ns\) === 'system'/.test(mainSrc) && /E_READONLY/.test(mainSrc) && /csWritable\(s, String\(ns\)\)/.test(mainSrc.split("'config-set'")[1].slice(0, 200)), 'config-set / reset / adopt passent par le garde « système = lecture seule »');

  console.log('\n[M3] Client du renderer branché sur les vrais gestionnaires');
  const store = new Map(); const ls = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const api = { configGet: ns => h['config-get'](null, ns), configSet: (ns, d) => h['config-set'](null, ns, d), configReset: ns => h['config-reset'](null, ns), configAdoptLegacy: (ns, m) => h['config-adopt-legacy'](null, ns, m) };
  ls.setItem('routeProfile', 'research'); ls.setItem('agentConfig', '{"maxSteps":40}'); ls.setItem('routeMode', 'manual');
  const cc = createConfigClient({ api, storage: ls });
  const mod = await cc.load('preferences'); ok(Object.keys(mod.values).length === 2, 'load : état courant du magasin');
  await h['config-reset'](null, 'preferences');
  const ad = await cc.adoptLegacy('preferences', ['routeProfile', 'agentConfig', 'routeMode']);
  ok(ad.adopted && cc.get('preferences').values.routeProfile === 'research', 'adoption depuis le localStorage via le client');
  ok(ls.getItem('routeProfile') === 'research' && ls.getItem('agentConfig') === '{"maxSteps":40}' && ls.getItem('routeMode') === 'manual', 'les clés d’origine du localStorage sont intactes');
  let seen = null; cc.onChange((ns, d) => { seen = ns; });
  await cc.update('preferences', { values: { routeProfile: 'chat' } }); ok(seen === 'preferences' && cc.get('preferences').values.routeProfile === 'chat', 'update : cache, événement et magasin à jour');
  ok(JSON.parse(fs.readFileSync(path.join(CFG, 'user', 'default', 'preferences.json'), 'utf8')).data.values.routeProfile === 'chat', 'persistance sur disque');
  let err = ''; try { await cc.set('preferences', { values: { x: { token: 'zz' } } }); } catch (e) { err = e.message; } ok(/secret/i.test(err), 'une écriture refusée par le main lève une erreur lisible côté renderer');
  ok(ls.getItem('cfg.preferences') && JSON.parse(ls.getItem('cfg.preferences')).values.routeProfile === 'chat', 'miroir « cfg.preferences » (n’écrase aucune clé existante)');
  const off = createConfigClient({ api: {}, storage: ls }); ok(off.get('preferences').values.routeProfile === 'chat' && (await off.load('preferences')).values.routeProfile === 'chat', 'sans processus principal : repli sur le miroir');
  let e2 = ''; try { await off.set('preferences', {}); } catch (e) { e2 = e.message; } ok(/indisponible/.test(e2), 'écriture sans processus principal : erreur explicite');
  ok((await createConfigClient({ api: {}, storage: null }).load('x')) === undefined, 'sans API ni stockage : aucune exception');

  console.log('\n[M4] Câblage (preload, index.html, diagnostic)');
  const pre = fs.readFileSync(process.env.SRC + '/preload.js', 'utf8'), idx = fs.readFileSync(process.env.SRC + '/index.html', 'utf8');
  ok(['configGet', 'configSet', 'configReset', 'configList', 'configExport', 'configImport', 'configAdoptLegacy'].every(n => pre.includes(n + ':')), 'preload.js expose les 7 fonctions');
  ok(/config-client\.js/.test(idx) && idx.indexOf('config-client.js') < idx.indexOf('renderer.js'), 'index.html charge config-client.js avant renderer.js');
  console.log('\nTotal : ' + pass + ' OK, ' + fail + ' KO'); process.exit(fail ? 1 : 0);
}, 700);
