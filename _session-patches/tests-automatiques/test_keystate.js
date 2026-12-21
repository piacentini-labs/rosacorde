// Persistance de la clé OmniRoute chiffrée : enregistrement → chiffrement → redémarrage (processus principal + interface)
// → l'interface affiche « 🔐 Clé chiffrée » sans rien redemander, sans jamais exposer la clé en clair.
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = process.env.SRC; let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keystate-'));
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement';
process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json');
process.env.APP_DATA_TEST = tmp; process.env.OMNI_SERVICE_DISABLE = '1';
const SECRET = 'sk-VRAIE-CLE-0123456789abcdef';
let handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
// « Démarrage de l'application » : processus principal rechargé à neuf (aucun état en mémoire conservé).
function startMain() {
  handlers = {};
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.resolve(SRC))) delete require.cache[k];
  require(path.join(SRC, 'main.js'));
}
const html = fs.readFileSync(SRC + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '').replace(/<script src="control-center.js"><\/script>/, '');
const code = fs.readFileSync(SRC + '/renderer.js', 'utf8'), cc = fs.readFileSync(SRC + '/control-center.js', 'utf8');
function boot(storage, base) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const H = n => (...a) => handlers[n](null, ...a);
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], taskList: async () => [], permList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {},
    keysList: H('keys-list'), keysCount: H('keys-count'), keysMigrate: H('keys-migrate'), keySet: H('key-set'), keyRemove: H('key-remove'), keyAdd: H('key-add')
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { w, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), storage: () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };
}
const leaks = a => [a.w.document.documentElement.outerHTML, JSON.stringify(a.storage()), a.$('key').value].some(t => t.includes(SECRET) || t.includes('0123456789abcdef'));
(async () => {
  // Faux OmniRoute : n'accepte QUE la vraie clé (preuve que la clé chiffrée est réellement utilisée sans ressaisie).
  const seen = [];
  const srv = http.createServer((q, res) => { seen.push(q.headers.authorization === 'Bearer ' + SECRET); if (q.headers.authorization !== 'Bearer ' + SECRET) { res.writeHead(401); return res.end('{"error":"invalid api key"}'); } res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end('data: ' + JSON.stringify({ model: 'm', choices: [{ delta: { content: 'OK' } }] }) + '\n\ndata: [DONE]\n\n'); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/v1';

  console.log('\n[KS1] Enregistrement : clé saisie → chiffrée → retirée du stockage local');
  startMain(); await tick();
  // Exigence modifiée : le champ Base URL n'est plus la source de vérité ; l'interface l'aligne sur l'INSTANCE
  // (A = 20128 par défaut). Le faux OmniRoute de ce test est donc déclaré comme adresse de l'instance A (sinon la requête partait vers le VRAI
  // OmniRoute local : test dépendant de la machine). Le contrôle reste le même : clé chiffrée réellement utilisée sans ressaisie.
  await handlers['provider-set'](null, 'omniroute', { baseUrl: base });
  let a = boot({ omni: JSON.stringify({ base, key: '', model: 'auto' }) });
  await tick(150);
  ok(a.$('keyState').dataset.state === 'none' && /Non configurée/.test(a.$('keyState').textContent) && !!a.w.document.querySelector('.cc-overlay'), 'aucune clé : « Non configurée » et Paramètres › OmniRoute ouverts (connexion)');
  a.$('key').value = SECRET; a.$('save').click(); await tick(200);
  const file = fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8');
  ok(!file.includes(SECRET) && JSON.parse(file).keys.length === 1, 'clé stockée chiffrée sur disque (aucune trace en clair)');
  ok(a.$('key').value === '' && !leaks(a) && /🔐 Clé chiffrée/.test(a.$('keyState').textContent), 'champ vidé, « 🔐 Clé chiffrée » affiché, rien en clair dans l’interface ni le stockage local');
  const stored = a.storage(); a.w.close();

  for (const round of [1, 2]) {
    console.log('\n[KS2.' + round + '] Redémarrage complet (processus principal + interface) n°' + round);
    startMain(); await tick();
    a = boot(stored);
    ok(!/clé manquante|non configur/.test(a.$('status').textContent), 'pendant la lecture : jamais « clé manquante » (' + a.$('status').textContent + ')');
    await tick(150);
    ok(a.$('keyState').dataset.state === 'encrypted' && /🔐 Clé chiffrée/.test(a.$('keyState').textContent), 'état relu depuis le stockage chiffré : ' + a.$('keyState').textContent);
    ok(/Clé chiffrée enregistrée/.test(a.$('key').placeholder) && a.$('key').value === '', 'champ clé : indication « clé chiffrée enregistrée », vide (aucune ressaisie demandée)');
    ok(!a.w.document.querySelector('.cc-overlay') && !/clé manquante/.test(a.$('status').textContent), 'panneau de connexion non rouvert, statut : ' + a.$('status').textContent);
    ok(a.ev('hasKey(config())') === true, 'l’application considère la clé configurée et utilisable');
    ok(!leaks(a), 'aucune clé en clair dans le DOM, le stockage local ou le champ');
    const evs = []; const r = await handlers['omni-chat-stream']({ sender: { isDestroyed: () => false, send: (c, m) => evs.push(m) } }, a.ev('config()'), { model: 'auto', messages: [] }, 'KS' + round);
    ok(r === 'OK' && seen.at(-1) === true, 'requête réelle avec la configuration de l’interface (clé vide) → la clé chiffrée est utilisée par le processus principal');
    a.w.close();
  }

  console.log('\n[KS3] Paramètres › Comptes et clés après redémarrage');
  startMain(); await tick(); a = boot(stored); await tick(150);
  await a.ev('ccOpenSettings("keys")'); await tick(120);
  const body = a.w.document.querySelector('.cc-body');
  ok(body && /Compte principal/.test(body.textContent) && /sk-…cdef/.test(body.textContent) && /OK|non testée/.test(body.textContent) && !/désactivée/.test(body.textContent) && !/encore saisie en clair/.test(body.textContent), 'compte principal listé (masqué), actif, pas d’alerte « clé en clair »');
  ok(!body.innerHTML.includes(SECRET), 'Paramètres : aucune clé en clair');

  console.log('\n[KS4] États « clé à vérifier » et « désactivée » (lus, jamais déchiffrés)');
  const id = JSON.parse(fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8')).keys[0].id;
  const db = JSON.parse(fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8')); db.keys[0].status = 'invalid'; fs.writeFileSync(process.env.ENGINE_POOL_FILE_TEST, JSON.stringify(db));
  a.w.close(); startMain(); await tick(); a = boot(stored); await tick(150);
  ok(a.$('keyState').dataset.state === 'invalid' && /clé à vérifier/.test(a.$('keyState').textContent) && /clé à vérifier/.test(a.$('status').textContent), 'clé refusée : « Erreur — clé à vérifier »');
  await handlers['key-set'](null, id, { resetCooldown: true, enabled: false }); await a.ev('refreshPoolKeys()');
  ok(a.$('keyState').dataset.state === 'disabled', 'clé désactivée volontairement : état distinct');
  await handlers['key-set'](null, id, { enabled: true }); await a.ev('refreshPoolKeys()');
  ok(a.$('keyState').dataset.state === 'encrypted', 'réactivée : « 🔐 Clé chiffrée » immédiatement');
  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  srv.close();
  console.log('\nKEYSTATE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
