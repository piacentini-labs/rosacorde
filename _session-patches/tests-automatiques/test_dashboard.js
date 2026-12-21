// CENTRE DE CONTRÔLE : synthèse pure à partir de données réelles typiques, puis page complète dans l'interface
// (jsdom : index.html + tous ses scripts) avec un faux processus principal — lecture seule, aucune clé, aucun appel de modèle.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const D = require(dir + '/dashboard.js');

(async () => {
  console.log('\n[D1] Synthèse');
  const S = D.summarize({
    instances: [{ name: 'OmniRoute A', enabled: true, service: { state: 'ok' } }, { name: 'OmniRoute B', enabled: true, service: { state: 'stopped' } }, { name: 'OmniRoute C', enabled: false, service: { state: 'stopped' } }],
    selftest: { endedAt: '2026-10-12T10:00:00Z', summary: '15/16 scénario(s) réussi(s)', results: [{ n: 13, ok: false, title: '10 instances — ordre' }, { n: 1, ok: true, title: 'A seul' }] },
    caps: { text: { id: 'text', state: 'available' }, video: { id: 'video', state: 'partial' }, image: { id: 'image', state: 'unverified' }, voice: { id: 'voice', state: 'unavailable' } },
    tasks: [{ id: 't1', goal: 'Corriger le bug', status: 'stopped', updatedAt: 1 }, { id: 't2', goal: 'x', status: 'done' }, { id: 't3', goal: 'y', status: 'running' }],
    videos: [{ id: 'v1', subject: 'Volcans', state: 'interrompu', images: 2, scenes: 3 }, { id: 'v2', subject: 'Eau', state: 'terminé' }],
    activity: [{ at: 1, level: 'ok', text: 'r' }, { at: 2, level: 'error', text: 'Requête sans réponse' }, { at: 3, level: 'warn', text: 'quota' }],
    memories: [{ scope: 'general', entries: 3, enabled: true }, { scope: 'projet:x', entries: 2, enabled: false }],
    web: { enabled: true, providers: ['DuckDuckGo', 'Wikipédia'], lastOkAt: 5 }, backups: [{ name: '_backup-b', at: 2 }, { name: '_backup-a', at: 1 }] });
  ok(S.instances.total === 3 && S.instances.ok === 1 && S.instances.down.join() === 'OmniRoute B (arrêtée)', 'instances : 1/3 en marche ; seule une instance ACTIVÉE arrêtée est signalée');
  ok(S.selftest.summary === '15/16 scénario(s) réussi(s)' && S.selftest.failed.join() === '13. 10 instances — ordre', 'dernier auto-test : bilan et scénarios en échec');
  ok(S.caps.available.join() === 'text' && S.caps.partial.length === 2 && S.caps.unavailable.join() === 'voice', 'capacités par état');
  ok(S.tasks.running === 1 && S.tasks.resumable.length === 1 && S.tasks.resumable[0].status === 'arrêtée' && S.videos.interrupted[0].subject === 'Volcans' && S.videos.done === 1, 'tâches à reprendre et productions vidéo interrompues');
  ok(S.errors.length === 2 && S.memory.entries === 5 && S.memory.disabled === 1 && S.backups.latest.name === '_backup-b' && S.web.lastOkAt === 5, 'erreurs récentes, mémoire, sauvegardes, recherche');

  console.log('\n[D2] Page complète (jsdom)');
  const page = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(x => x[1]);
  const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
  const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-'));
  const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window; const seen = [];
  w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.localStorage.setItem('projectChats', JSON.stringify([{ id: 'c-at', title: 'Atelier volcans', kind: 'chat', messages: [{ role: 'user', text: '/atelier volcans' }] }])); w.localStorage.setItem('chatsSchema', '2');
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  const providers = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, family: 'omniroute', instanceLabel: 'A' }];
  w.api = new Proxy({
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [],
    keysList: async () => ({ providers, keys: [] }), omniStatus: async () => ({ state: 'ok', models: 3 }), onOmniStatus: () => {}, keysCount: async () => 0, omniModels: async () => ({ data: [] }), resourcesList: async () => ({ resources: [], payment: {}, backends: [] }),
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    omniInstances: async () => [{ id: 'omniroute', name: 'OmniRoute A', enabled: true, local: true, service: { state: 'ok' } }],
    selftestLast: async () => ({ endedAt: new Date().toISOString(), summary: '15/16 scénario(s) réussi(s)', results: [{ n: 13, ok: false, title: '10 instances — ordre' }] }),
    taskList: async () => [{ id: 't1', goal: 'Corriger le bug de connexion', status: 'stopped', updatedAt: new Date().toISOString() }],
    videoProjectList: async () => [{ id: 'v1', subject: 'Les volcans', state: 'interrompu', images: 2, scenes: 3 }], memoryList: async () => [{ scope: 'general', entries: 4, enabled: true }],
    webSearchStatus: async () => ({ enabled: true, providers: ['DuckDuckGo'], lastOkAt: Date.now() }), backupsList: async () => [{ name: '_backup-avant-session-12-10-20261012-1340', at: Date.now(), info: 'Rosacorde 0.2.0' }],
    atelierList: async () => [{ id: 'a1', goal: 'Synthèse volcans', state: 'interrompu', steps: 5, done: 2, savedAt: new Date().toISOString(), chatId: 'c-at' }]
  }, { get: (t, k) => { const v = t[k]; return typeof v === 'function' ? (...a) => { seen.push(String(k)); return v(...a); } : v; } }); // seuls les APPELS sont notés
  const ctx = dom.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(dir + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  await tick(200);
  vm.runInContext('ccOpenSettings("dashboard")', ctx); await tick(400);
  const body = w.document.querySelector('.cc-body'), txt = body ? body.textContent : '';
  ok(order.includes('dashboard.js') && /Centre de contrôle/.test(txt) && body.querySelectorAll('.dash-card').length === 10, 'page « Centre de contrôle » : 10 cartes (dont Ateliers)');
  vm.runInContext('ccOpenSettings("dashboard"); ccOpenSettings("dashboard")', ctx); await tick(400);
  ok(w.document.querySelectorAll('.cc-body .dash-grid').length === 1 && w.document.querySelectorAll('.cc-body .dash-card').length === 10, 'deux rendus rapprochés de la même page : une seule grille de cartes (pas de doublon)');
  ok(/1 atelier\(s\) · 1 inachevé\(s\)/.test(txt) && /« Synthèse volcans » — interrompu, 2\/5/.test(txt), 'carte Ateliers : atelier inachevé et son avancement');
  const open = [...body.querySelectorAll('.dash-open')].find(b => /Synthèse volcans/.test(b.textContent));
  ok(open && ![...body.querySelectorAll('.dash-open')].some(b => /Les volcans/.test(b.textContent)),'bouton « Ouvrir » pour l’atelier dont la discussion existe (pas pour la vidéo sans discussion connue)');
  open.click(); await tick(150);
  ok(vm.runInContext('currentChat && currentChat.id', ctx) === 'c-at' && !w.document.querySelector('.cc-body'), 'clic : paramètres fermés, discussion de l’atelier ouverte (où se trouve « ▶ Reprendre »)');
  ok(/1 \/ 1 en marche/.test(txt) && /15\/16/.test(txt) && /En échec : 13\. 10 instances/.test(txt) && /Corriger le bug de connexion — arrêtée/.test(txt) && /« Les volcans » — interrompu/.test(txt) && /4 élément\(s\)/.test(txt) && /_backup-avant-session-12-10/.test(txt), 'contenu réel : instances, auto-test, tâche à reprendre, vidéo interrompue, mémoire, sauvegarde');
  ok(!seen.some(k => /^(keySet|keyRemove|omniInstanceStop|omniInstanceStart|providerSet|memoryClear|memoryRemove|memoryAdd|omniChatStream|videoProjectSave)$/.test(k)), 'lecture seule : aucun appel de modèle ni aucune modification (instances, clés, mémoire, projets)');
  ok(!errors.length, 'aucune erreur' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nDASHBOARD: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
