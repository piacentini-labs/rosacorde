// Diagnostic de démarrage (startup-check.js) + IPC startup-diagnose du VRAI main.js + page « Démarrage et dépannage » (jsdom).
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), vm = require('vm');
const SRC = process.env.SRC;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
(async () => {
  const S = require(SRC + '/startup-check.js');
  console.log('\n[DM1] Erreurs de démarrage expliquées en clair');
  const ex = m => S.explain(m);
  ok(/pas installé/.test(ex('OmniRoute introuvable (attendu : C:\\x\\omniroute)').cause) && /-InstallerOmniRoute/.test(ex('OmniRoute introuvable').action), 'OmniRoute absent → cause + comment l’installer');
  ok(/Node\.js/.test(ex('Node.js introuvable (attendu : C:\\Program Files\\nodejs\\node.exe)').cause), 'Node.js absent');
  ok(/port.*déjà utilisé/i.test(ex('listen EADDRINUSE: address already in use 127.0.0.1:20129').cause) && ex('EADDRINUSE').kind === 'start', 'port occupé → réattribution automatique proposée');
  ok(/Droits/.test(ex('EPERM: operation not permitted').cause) && /disque est plein/.test(ex('ENOSPC: no space left').cause), 'droits insuffisants, disque plein');
  ok(/clé/.test(ex('HTTP 401 invalid api key').cause) && ex('HTTP 401').kind === 'key', 'clé refusée');
  ok(/non répertoriée/.test(ex('quelque chose d’imprévu').cause) && ex('quelque chose d’imprévu').raw === 'quelque chose d’imprévu' && ex('') === null, 'message inconnu : montré tel quel, jamais inventé');

  console.log('\n[DM2] Diagnostic : cas typiques');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-')); fs.mkdirSync(path.join(D, 'Projets'));
  let r = S.diagnose({ launcher: { available: false, reason: 'OmniRoute introuvable (attendu : x)' }, instances: [], dataDir: path.join(D, 'ud'), projectsBase: path.join(D, 'Projets') });
  ok(r.state === 'error' && r.checks.find(c => c.id === 'omniroute').state === 'error' && r.checks.find(c => c.id === 'instances').state === 'error' && r.checks.find(c => c.id === 'data').state === 'ok', 'première installation incomplète : OmniRoute et instances signalés, dossier de données OK');
  const prov = (id, label) => ({ id, label, family: 'omniroute', enabled: true });
  const keys = { providers: [prov('omniroute', 'OmniRoute A'), prov('p_B', 'OmniRoute B')], keys: [{ providerId: 'omniroute', enabled: true, status: 'ok' }], ephemeralKeys: [] };
  const insts = [{ id: 'omniroute', name: 'OmniRoute A', port: 20128, enabled: true, service: { state: 'ok' } }, { id: 'p_B', name: 'OmniRoute B', port: 20129, enabled: true, autostart: true, service: { state: 'stopped', lastLaunchError: 'listen EADDRINUSE 20129' } }, { id: 'p_C', name: 'OmniRoute C', port: 20130, enabled: true, held: true, service: { state: 'stopped' } }];
  r = S.diagnose({ launcher: { available: true }, omniVersion: '3.8.51', instances: insts, keys, dataDir: path.join(D, 'ud'), projectsBase: path.join(D, 'nexiste-pas'), configHealth: [{ ns: 'workspaces', health: { state: 'corrupt' } }] });
  const by = id => r.checks.find(c => c.id === id);
  ok(by('omniroute').state === 'ok' && /3\.8\.51/.test(by('omniroute').detail), 'OmniRoute installé (version lue)');
  ok(by('instances').state === 'ok' && /1 en marche sur 3/.test(by('instances').detail), 'instances : 1 en marche sur 3');
  ok(by('inst-p_B').state === 'error' && /port/.test(by('inst-p_B').detail) && by('inst-p_B').action.kind === 'start' && by('inst-p_B').action.id === 'p_B', 'instance B : port occupé expliqué, action « Démarrer »');
  ok(by('inst-p_C').state === 'warn' && /volontairement/.test(by('inst-p_C').detail), 'instance C arrêtée volontairement : simple avertissement');
  ok(by('keys').state === 'warn' && /OmniRoute B/.test(by('keys').detail), 'clé manquante pour B');
  ok(by('ephemeral').state === 'warn' && /OmniRoute A/.test(by('ephemeral').detail) && by('ephemeral').action.kind === 'ephemeral', 'clé éphémère non vérifiée : action « Créer / vérifier »');
  ok(by('projects').state === 'warn' && by('config').state === 'warn' && /illisible/.test(by('config').detail), 'dossier des projets absent ; réglage illisible signalé');
  ok(!JSON.stringify(r).match(/sk-|secret/i), 'aucun secret dans le diagnostic');

  console.log('\n[DM3] IPC startup-diagnose du vrai main.js');
  Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'ud2'), ENGINE_POOL_FILE_TEST: path.join(D, 'ud2', 'pool.json'), ENGINE_CRYPT_TEST_KEY: 'k', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'Projets'), STARTUP_LAUNCHER_TEST: JSON.stringify({ available: false, reason: 'Node.js introuvable (attendu : C:\\Program Files\\nodejs\\node.exe)' }) });
  fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true });
  const h = {}; const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
    BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, { fromWebContents: () => null }),
    ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
  const o = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? el : o.call(this, rq, ...a); };
  require(SRC + '/main.js'); await tick(40);
  const d = await h['startup-diagnose']();
  ok(d && d.state === 'error' && /Node\.js/.test(d.checks.find(c => c.id === 'omniroute').detail) && d.checks.find(c => c.id === 'data').state === 'ok' && d.checks.find(c => c.id === 'projects').state === 'ok', 'diagnostic réel : prérequis manquant expliqué, dossiers vérifiés');
  ok(fs.readFileSync(SRC + '/preload.js', 'utf8').includes("startupDiagnose: () => ipcRenderer.invoke('startup-diagnose')"), 'exposé à l’interface (preload)');

  console.log('\n[DM4] Page « Démarrage et dépannage » (interface complète)');
  const { JSDOM, VirtualConsole } = require('jsdom');
  const page = fs.readFileSync(SRC + '/index.html', 'utf8'); const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const errors = []; const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.detail || e.message)));
  const dom = new JSDOM(page.replace(/<script src="[^"]+"><\/script>/g, ''), { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const W = dom.window; W.matchMedia = () => ({ matches: false, addEventListener() {} }); W.alert = () => {}; W.confirm = () => true;
  const starts = [];
  W.api = { categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {}, omniStatus: async () => ({ state: 'ok' }), onOmniStatus: () => {}, keysCount: async () => 0, keysList: async () => ({ providers: [], keys: [] }),
    startupDiagnose: async () => S.diagnose({ launcher: { available: true }, instances: insts, keys, dataDir: path.join(D, 'ud'), projectsBase: path.join(D, 'Projets') }), omniInstanceStart: async id => { starts.push(id); return {}; } };
  const ctx = dom.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(SRC + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push(f + ' : ' + e.message); } }
  await tick(200); W.ccOpenSettings('startup'); await tick(200);
  const nav = [...W.document.querySelectorAll('.cc-nav-i')].map(b => b.textContent); ok(nav.includes('Démarrage et dépannage'), 'catégorie présente (groupe État)');
  const body = () => W.document.querySelector('.cc-body');
  ok(/point\(s\) à traiter/.test(body().textContent) && body().querySelectorAll('.su-row.su-error').length >= 1 && /déjà utilisé/.test(body().textContent), 'problèmes listés avec leur explication');
  [...body().querySelectorAll('button')].find(b => /Démarrer/.test(b.textContent) && b.closest('.su-row') && /OmniRoute B/.test(b.closest('.su-row').textContent)).click(); await tick(1700);
  ok(starts.includes('p_B'), 'action « Démarrer » : demande réelle de démarrage de l’instance concernée');
  ok(!errors.length, 'aucune erreur d’interface' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
