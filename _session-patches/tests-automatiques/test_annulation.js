// ANNULATION VOLONTAIRE d'une réponse : abandon par l'utilisateur ≠ panne ≠ délai ≠ erreur du fournisseur.
// Couches vérifiées : course modèle-major (model-router.runRace), routeur RÉEL de renderer.js (harnais), rotation de clés (engine-pool.withKeys),
// VRAI main.js (flux SSE réellement interrompu), interface complète (bouton « Arrêter », jsdom). Aucune ressource ne doit être pénalisée.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), vm = require('vm');
const SRC = process.env.SRC;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const settle = p => p.then(v => ({ ok: true, v }), e => ({ ok: false, e }));

(async () => {
  console.log('\n[AN1] Course modèle-major (runRace) : signal d’abandon');
  const L = require(SRC + '/model-router.js');
  const mkSignal = () => { const fns = []; return { aborted: false, onAbort(f) { fns.push(f); }, fire() { this.aborted = true; fns.forEach(f => f()); } }; };
  const cands = ['m1', 'm2', 'm3'].map((m, i) => ({ model: m, inst: { id: 'i' + i, name: 'I' + i }, group: i }));
  let fails = 0; const cancels = []; const pend = [];
  const sig = mkSignal();
  const race = settle(L.runRace({ cands: cands.map(c => ({ ...c })), parallel: 3, hedgeMs: 10, signal: sig,
    attempt: (c) => new Promise((res, rej) => pend.push({ c, rej })), cancel: (c, why) => { cancels.push(why); const p = pend.find(x => x.c === c); if (p) p.rej(Error('[annulé] flux coupé')); },
    onFail: () => { fails++; }, classify: () => ({ kind: 'server', label: 'x' }) }));
  await tick(60); sig.fire(); const r1 = await race;
  ok(!r1.ok && r1.e.userAbort && /annul/.test(r1.e.message), 'abandon : la course est rejetée comme « annulée par l’utilisateur »');
  ok(fails === 0 && cancels.length >= 1 && cancels.every(w => w === 'user'), 'aucun échec enregistré ; candidats en vol annulés avec la raison « user » (' + cancels.length + ')');
  ok(r1.e.stats && r1.e.stats.aborted && r1.e.stats.attempts.every(a => a.outcome === 'aborted'), 'tentatives marquées « aborted » (jamais « fail » ni « timeout »)');
  await tick(80); ok(fails === 0 && pend.length === r1.e.stats.started, 'après l’abandon : plus aucun candidat lancé, aucun échec tardif');
  const sig2 = mkSignal(); sig2.aborted = true; let launched = 0;
  const r2 = await settle(L.runRace({ cands: cands.map(c => ({ ...c })), signal: sig2, attempt: () => { launched++; return new Promise(() => {}); } }));
  ok(!r2.ok && r2.e.userAbort && launched === 0, 'requête déjà annulée : aucun appel envoyé');
  const r3 = await settle(L.runRace({ cands: cands.map(c => ({ ...c })), attempt: () => Promise.resolve('bonjour'), hedgeMs: 5 }));
  ok(r3.ok && r3.v.text === 'bonjour', 'sans signal : course inchangée');
  let f4 = 0; const r4 = await settle(L.runRace({ cands: [{ ...cands[0] }], attempt: () => Promise.reject(Error('HTTP 503')), onFail: () => f4++, classify: () => ({ kind: 'server', label: 'serveur' }) }));
  ok(!r4.ok && f4 === 1, 'une VRAIE panne reste comptée comme échec (contrôle)');

  console.log('\n[AN2] Routeur réel de renderer.js (harnais) : annulation pendant la course, aucune pénalité');
  const H = require('./harness_renderer.js');
  const F = H.fleet(3); const pending = [];
  const t = H.build({ routeTryOne: (bubble, cand) => new Promise((res, rej) => { cand.sid = 'sid-' + cand.model + '-' + cand.inst.id; pending.push({ sid: cand.sid, rej }); }) });
  Object.assign(t.S, { providers: F.providers, keys: F.keys, states: F.states });
  const cancelled = [];
  t.sb.api.omniStreamCancel = (sid, why) => { cancelled.push(why); const p = pending.find(x => x.sid === sid); if (p) p.rej(Error('[annulé] Réponse annulée par l’utilisateur.')); };
  t.sb.routeLoadCatalog = async () => ['claude/claude-opus-5-5', 'claude/claude-haiku-5-5', 'auto'];
  t.run("localStorage.setItem('routeMode','auto'); localStorage.setItem('routeConfig', JSON.stringify({ hedgeMs: 10, parallel: 3 }));");
  await t.run('loadInstances()');
  t.sb.bubbleX = {}; const tok = t.run('makeUserAbort(bubbleX)');
  const pr = settle(t.run("routedChat(bubbleX, config(), { model: 'auto', messages: [] }, 'question', null, {})"));
  await tick(120); ok(pending.length >= 1, 'course lancée (' + pending.length + ' candidat(s) en vol)');
  tok.abort(); const rr = await pr;
  ok(!rr.ok && rr.e.userAbort, 'routedChat rejeté comme abandon volontaire');
  const res = t.run('lastRouteResult');
  ok(res.aborted === true && /annulée par l’utilisateur/.test(res.error) && res.tried.length === 0, 'résultat du routage : « annulée », aucun essai noté en échec');
  ok(Object.keys(t.run('window.routeQuarantine.all()') || {}).length === 0, 'aucune quarantaine créée');
  ok(t.run('instCooldown.size') === 0, 'aucune instance écartée');
  ok(cancelled.length >= 1 && cancelled.every(w => w === 'user'), 'flux en vol annulés avec la raison « user »');
  ok(t.run("classifyProviderError('[annulé] Réponse annulée par l’utilisateur.').kind") === 'user_abort' && t.run("classifyProviderError('Aucune réponse d’OmniRoute (délai dépassé).').kind") !== 'user_abort' && t.run("classifyProviderError('Ressource trop lente : aucune réponse utile en 8 s').kind") === 'timeout', 'classement : abandon ≠ délai dépassé ≠ ressource trop lente');
  t.run("routeQuarantineFailure({ model: 'x', base: 'http://localhost:20128/v1' }, 'http://localhost:20128/v1', classifyProviderError('[annulé] x'), '[annulé] x', null)");
  t.run("instanceFailed({ id: 'omniroute' }, classifyProviderError('[annulé] x'), 'x')");
  ok(Object.keys(t.run('window.routeQuarantine.all()') || {}).length === 0 && t.run('instCooldown.size') === 0, 'garde-fous : quarantaine et exclusion d’instance ignorent toute annulation');

  console.log('\n[AN3] Rotation de clés (withKeys) : une annulation ne pénalise ni ne fait tourner les clés');
  const { withKeys } = require(SRC + '/engine-pool.js');
  const reports = []; let tried = [];
  const pool = { providerForBase: () => ({ id: 'p', label: 'P', family: 'omniroute' }), candidates: () => [{ id: 'k1', account: 'a', secret: () => 's1', providerId: 'p' }, { id: 'k2', account: 'b', secret: () => 's2', providerId: 'p' }], report: (...a) => { reports.push(a); return { kind: a[1] ? 'ok' : 'quota' }; } };
  let e1 = await settle(withKeys(pool, 'http://x', '', async k => { tried.push(k); throw Object.assign(Error('[annulé] Réponse annulée par l’utilisateur.'), { cancelled: true }); }));
  ok(!e1.ok && tried.length === 1 && reports.length === 0, 'annulation : aucune clé marquée en échec, aucune autre clé essayée');
  tried = []; e1 = await settle(withKeys(pool, 'http://x', '', async k => { tried.push(k); if (k === 's1') throw Error('HTTP 402 quota'); return 'ok'; }));
  ok(e1.ok && tried.length === 2 && reports.length === 2, 'contrôle : un vrai quota fait toujours tourner les clés');

  console.log('\n[AN4] VRAI main.js : flux SSE réellement interrompu');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'annul-'));
  Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'ud'), ENGINE_POOL_FILE_TEST: path.join(D, 'ud', 'engine-pool.json'), ENGINE_CRYPT_TEST_KEY: 'k', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'P') });
  fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
  const h = {};
  const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
    BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, { fromWebContents: () => null }),
    ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
  const o = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? el : o.call(this, rq, ...a); };
  // Faux serveur : /chat/completions répond en SSE, envoie un morceau puis se tait (jusqu'à l'abandon) ; tout autre appel échoue.
  let mode = 'stream';
  global.fetch = async (url, opts = {}) => {
    if (!/chat\/completions/.test(url)) throw Error('fetch failed');
    const sig = opts.signal;
    if (mode === 'hang-fetch') return new Promise((res, rej) => sig.addEventListener('abort', () => rej(Object.assign(Error('This operation was aborted'), { name: 'AbortError' }))));
    let sent = false;
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream' }),
      body: { getReader: () => ({ read: () => { if (!sent) { sent = true; return Promise.resolve({ value: new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Bonjour"}}]}\n'), done: false }); } return new Promise((res, rej) => sig.addEventListener('abort', () => rej(Object.assign(Error('aborted'), { name: 'AbortError' })))); } }) } };
  };
  require(SRC + '/main.js'); await tick(50);
  await h['key-add'](null, { providerId: 'omniroute', account: 'Compte test', secret: 'sk-test-annulation' }); await tick(30);
  const ev = { sender: { isDestroyed: () => false, send: () => {} } };
  const keyFails = () => JSON.parse(fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8')).keys.filter(k => (k.purpose || 'normal') === 'normal').map(k => k.failures || 0).reduce((a, b) => a + b, 0);
  const f0 = keyFails();
  let p = settle(h['omni-chat-stream'](ev, { base: 'http://localhost:20128/v1' }, { model: 'm', messages: [] }, 'id-user')); await tick(40);
  ok(h['omni-stream-cancel'](null, 'id-user', 'user') === true, 'omni-stream-cancel trouve le flux en cours');
  let rr4 = await p; ok(!rr4.ok && /^\[annulé\] Réponse annulée par l’utilisateur/.test(rr4.e.message), 'abandon pendant le flux : « [annulé] Réponse annulée par l’utilisateur. » (jamais « flux arrêté » ni « délai dépassé »)');
  p = settle(h['omni-chat-stream'](ev, { base: 'http://localhost:20128/v1' }, { model: 'm', messages: [] }, 'id-loser')); await tick(40); h['omni-stream-cancel'](null, 'id-loser');
  rr4 = await p; ok(!rr4.ok && /^\[annulé\] Requête interrompue/.test(rr4.e.message), 'candidat perdant d’une course : « [annulé] Requête interrompue … » (pas une panne)');
  mode = 'hang-fetch'; p = settle(h['omni-chat-stream'](ev, { base: 'http://localhost:20128/v1' }, { model: 'm', messages: [] }, 'id-fetch')); await tick(40); h['omni-stream-cancel'](null, 'id-fetch', 'user');
  rr4 = await p; ok(!rr4.ok && /^\[annulé\]/.test(rr4.e.message), 'abandon avant la première réponse (requête en attente) : « [annulé] »');
  ok(keyFails() === f0, 'aucune défaillance comptée sur la clé après trois annulations');
  p = settle(h['omni-chat-stream'](ev, { base: 'http://localhost:20128/v1', firstTokenMs: 60 }, { model: 'm', messages: [] }, 'id-timeout'));
  rr4 = await p; ok(!rr4.ok && /Ressource trop lente/.test(rr4.e.message), 'contrôle : un vrai délai de première réponse reste « Ressource trop lente » (panne temporaire)');
  ok(require(SRC + '/engine-pool.js').classifyProviderError(rr4.e.message).kind !== 'user_abort', 'contrôle : le délai n’est pas classé comme abandon');

  console.log('\n[AN5] Interface complète : bouton « Arrêter » d’une réponse de conversation');
  const { JSDOM, VirtualConsole } = require('jsdom');
  const page = fs.readFileSync(SRC + '/index.html', 'utf8'); const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const vc = new VirtualConsole(); const errors = []; vc.on('jsdomError', e => errors.push(String(e.detail || e.message)));
  const dom = new JSDOM(page.replace(/<script src="[^"]+"><\/script>/g, ''), { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, $ = id => w.document.getElementById(id); const listeners = new Set(), uiCancels = []; let uiPending = null;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' })); w.localStorage.setItem('routeMode', 'manual');
  w.matchMedia = () => ({ matches: false, addEventListener() {} }); w.alert = () => {}; w.confirm = () => true;
  w.addEventListener('unhandledrejection', e => errors.push('rejet : ' + (e.reason && e.reason.message)));
  w.api = { categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {},
    omniStatus: async () => ({ state: 'ok', models: 1 }), onOmniStatus: () => {}, keysCount: async () => 1, keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A' }], keys: [{ id: 'k', providerId: 'omniroute', account: 'A', enabled: true, status: 'ok' }] }),
    omniInstances: async () => [{ id: 'omniroute', name: 'OmniRoute A', enabled: true, local: true, service: { state: 'ok' } }], omniModels: async () => ({ data: [{ id: 'auto' }] }),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); },
    omniChatStream: (c, body, id) => new Promise((res, rej) => { uiPending = { id, rej }; setTimeout(() => { for (const f of listeners) f({ id, delta: 'Début de réponse' }); }, 20); }),
    omniStreamCancel: async (id, why) => { uiCancels.push(why); if (uiPending && uiPending.id === id) uiPending.rej(Error("Error invoking remote method 'omni-chat-stream': Error: [annulé] Réponse annulée par l’utilisateur.")); return true; } };
  const ctx = dom.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(SRC + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push(f + ' : ' + e.message); } }
  await tick(250); $('modeChat').click(); await tick(30); vm.runInContext('newChat()', ctx); await tick(30);
  ok($('stop').hidden, 'au repos : bouton « Arrêter » masqué');
  $('input').value = 'Explique la photosynthèse'; $('send').click(); await tick(120);
  ok(!$('stop').hidden && /réponse en cours/.test($('stop').title), 'réponse en cours : bouton « Arrêter » visible');
  $('input').value = 'question suivante'; $('send').click(); await tick(20);
  $('stop').click(); await tick(150);
  const bubbles = [...w.document.querySelectorAll('#messages .bubble')].map(b => b.textContent);
  ok(/Début de réponse/.test(bubbles.at(-1)) && /arrêtée à votre demande/.test(bubbles.at(-1)) && !/ERREUR/.test(bubbles.at(-1)), 'texte déjà reçu conservé, marqué « arrêtée à votre demande », jamais « ERREUR »');
  ok(uiCancels.includes('user'), 'flux annulé avec la raison « user »');
  ok($('stop').hidden && $('input').value === 'question suivante', 'bouton masqué ; le message mis en file n’est pas envoyé : il est rendu dans la saisie');
  ok(!w.localStorage.getItem('resourceQuarantine.v1') || Object.keys(JSON.parse(w.localStorage.getItem('resourceQuarantine.v1'))).length === 0, 'aucune quarantaine enregistrée');
  ok(vm.runInContext('lastRouteResult && lastRouteResult.aborted', ctx) === true, 'résultat du routage : annulé');
  ok(!errors.length, 'aucune erreur d’interface' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
