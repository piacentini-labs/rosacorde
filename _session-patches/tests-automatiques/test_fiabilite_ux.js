// Priorité 7 : messages d'erreur compréhensibles (« Que faire »), récupération après plantage de l'interface (VRAI main.js),
// erreurs de l'interface consignées dans le journal, et garanties du script d'installation portable (jamais les données de l'utilisateur).
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), vm = require('vm');
const SRC = process.env.SRC, root = path.resolve(SRC, '..');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
function fnSrc(name) { const m = new RegExp('function ' + name + '\\(').exec(src); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) break; } return src.slice(m.index, i + 1); }
(async () => {
  console.log('\n[FU1] Conseil « Que faire » selon la cause réelle (même classification que le routeur)');
  const sb = { window: {} }; vm.createContext(sb);
  vm.runInContext(['const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', fnSrc('cleanErr'), fnSrc('classifyProviderError'), fnSrc('chatErrorHint')].join('\n'), sb);
  const H = m => vm.runInContext('chatErrorHint(' + JSON.stringify(m) + ')', sb);
  ok(/Démarrage et dépannage/.test(H('fetch failed ECONNREFUSED 127.0.0.1:20128')), 'instance injoignable → démarrer (Démarrage et dépannage)');
  ok(/clé d’accès/.test(H('Clé OmniRoute manquante : aucune clé active pour OmniRoute B.')), 'clé absente → ajouter la clé');
  ok(/momentanément écartées/.test(H('Aucune ressource actuellement disponible n’a pu être trouvée (modèle d’abord, instance ensuite).')), 'ressources épuisées → elles reviennent seules');
  ok(/clés éphémères/.test(H('[éphémère] Clé OmniRoute manquante : aucune clé éphémère (no_log) vérifiée pour X')), 'discussion éphémère sans clé no_log → créer / vérifier');
  ok(/quota/.test(H('HTTP 429 Too Many Requests')) && /trop lentes/.test(H('Ressource trop lente : aucune réponse utile en 8 s')), 'quota / limite de débit ; lenteur');
  ok(/« Auto »/.test(H('Mode manuel : le modèle choisi a échoué (HTTP 404). Choisissez un autre modèle')), 'mode manuel → passer en Auto');
  ok(H('quelque chose de totalement inconnu') === '', 'cause inconnue : aucun conseil inventé');
  ok(/\+ \(hint \? '\\n\\n💡 Que faire : ' \+ hint : ''\)/.test(src) && /'ERREUR : ' \+ cleanErr\(e\)/.test(src), 'la bulle d’erreur garde « ERREUR : <cause> » et ajoute le conseil');

  console.log('\n[FU2] Récupération après plantage de l’interface (vrai main.js)');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'fiab-'));
  Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'ud'), ENGINE_POOL_FILE_TEST: path.join(D, 'ud', 'pool.json'), ENGINE_CRYPT_TEST_KEY: 'k', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'P') });
  fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
  const h = {}, wins = [];
  function FakeWin() { const ev = {}; const w = { loads: 0, webContents: { on: (n, f) => { ev[n] = f; }, focus() {}, send() {}, isDestroyed: () => false }, loadFile() { w.loads++; }, on() {}, isDestroyed: () => false, emit: (n, ...a) => ev[n] && ev[n](...a) }; wins.push(w); return w; }
  const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
    BrowserWindow: Object.assign(FakeWin, { fromWebContents: () => null, getAllWindows: () => wins }), ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
  const o = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? el : o.call(this, rq, ...a); };
  require(SRC + '/main.js'); await tick(60);
  const w = wins[0]; ok(!!w && w.loads === 1, 'fenêtre principale créée et chargée');
  w.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 1 }); await tick(1000);
  ok(w.loads === 2, 'plantage de l’interface : rechargement automatique');
  const log = path.join(process.env.APP_DATA_TEST, 'incidents.log');
  ok(fs.existsSync(log) && /interface arrêtée \(crashed, code 1\) — rechargement automatique/.test(fs.readFileSync(log, 'utf8')), 'incident consigné (cause, sans contenu de conversation)');
  w.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 }); await tick(1000); ok(w.loads === 2, 'fermeture normale : pas de rechargement');
  w.emit('render-process-gone', {}, { reason: 'oom' }); w.emit('render-process-gone', {}, { reason: 'crashed' }); await tick(1000);
  ok(w.loads === 3 && /trop de plantages récents/.test(fs.readFileSync(log, 'utf8')), 'au-delà de 3 plantages en 10 min : plus de rechargement (jamais de boucle)');

  console.log('\n[FU3] Erreurs de l’interface → journal (module « Journal des erreurs »)');
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><body><div class="app"></div><div id="toast"></div></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.notify = () => {};
  new vm.Script(fs.readFileSync(SRC + '/module-library.js', 'utf8')).runInContext(dom.getInternalVMContext());
  const W = dom.window;
  W.dispatchEvent(new W.ErrorEvent('error', { message: 'x is not defined', filename: 'file:///C:/app/src/layout.js', lineno: 42 }));
  const ev = new W.Event('unhandledrejection'); ev.reason = new Error("Error invoking remote method 'x': Error: disque plein"); W.dispatchEvent(ev);
  const ev2 = new W.Event('unhandledrejection'); ev2.reason = new Error('[annulé] Réponse annulée par l’utilisateur.'); W.dispatchEvent(ev2);
  const L = W.iaActivity.list();
  ok(L.some(i => i.level === 'error' && /x is not defined/.test(i.text) && i.detail === 'layout.js:42'), 'erreur JavaScript consignée (fichier et ligne)');
  ok(L.some(i => i.level === 'warn' && /Opération non aboutie : disque plein/.test(i.text)), 'promesse rejetée consignée, message nettoyé');
  ok(!L.some(i => /annulé/.test(i.text)), 'une annulation volontaire n’est jamais consignée comme une erreur');

  console.log('\n[FU4] Installation portable : garanties du script et de la construction');
  const inst = fs.readFileSync(path.join(root, 'outils-construction', 'windows-sans-exe', 'Installer-Rosacorde.ps1'));
  const s = inst.toString('utf8'), code = s.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
  ok(inst[0] === 0xef && !s.includes('\u2019'), 'UTF-8 avec BOM, sans apostrophe typographique');
  ok(!/APPDATA%?\\?rosacorde[^'"]*Remove|Remove-Item[^\n]*APPDATA/i.test(code) && /données \(%APPDATA%\\rosacorde\) sont CONSERVÉES/.test(s), 'ni l’installation ni la désinstallation ne touchent aux données de l’utilisateur');
  ok(/Programs\\Rosacorde/.test(code) && /-Cible|\$Cible/.test(code) && /SansRaccourcis/.test(code), 'installation pour l’utilisateur courant (sans droits administrateur), options d’essai -Cible / -SansRaccourcis');
  ok(/Rosacorde est ouvert/.test(s), 'refuse de mettre à jour une application ouverte');
  const b = fs.readFileSync(path.join(root, 'outils-construction', 'construire.js'), 'utf8'), relais = fs.readFileSync(path.join(root, 'construire-installateur.ps1'), 'utf8'), doc = fs.readFileSync(path.join(root, 'BUILD.md'), 'utf8');
  ok(/signAndEditExecutable: false/.test(b) && /sha\(exe\) !== sha\(ref\)/.test(b) && (b.match(/controle\(/g) || []).length >= 3 && /Format = 'portable'/.test(relais) && /construire\.js/.test(relais), 'construction portable par défaut : exécutable Electron NON modifié, vérifié par empreinte');
  ok(/peut bloquer la cible `nsis`/.test(doc) && /ne sont pas signés/.test(doc) && /Ne le désactivez pas/.test(doc), 'limite du format NSIS documentée (non signé → bloqué par le contrôle des applications)');
  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
