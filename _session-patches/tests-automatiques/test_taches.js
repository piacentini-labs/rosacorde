// Liste Tâches / activité (mission autonomie) : ID de conversation copiable, sélection réelle (Ouvrir), ✕ suppression définitive,
// panneau repliable, ressources écartées dans Paramètres › Ressources.
// (en-tête repris de test_layout.js) Interface 6 zones (layout.js) : modules indépendants, échange (liste + glisser l'en-tête), vider, réduire, redimensionner
// (souris + clavier, minimum technique), plein écran (zone seule et Conversation + Saisie) avec restauration exacte,
// persistance après redémarrage, migration de l'ancienne disposition, modules Tâches et Fichiers, dépôt de fichier dans la saisie.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels|layout)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8'), lay = fs.readFileSync(dir + '/layout.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const near = (a, b) => Math.abs(a - b) < 1e-6;
const TASKS = [
  { id: 't-1', goal: 'Corriger le module de rapport', status: 'running', chatId: 'c-1', actions: 7, checkpoints: 3, currentProviderLabel: 'Fournisseur Y', currentRealModel: 'Y', currentAccount: 'Compte B', keySwitches: 1, providerSwitches: 1, updatedAt: '2026-10-03T10:00:00.000Z' },
  { id: 't-2', goal: 'Ancienne tâche terminée', status: 'done', chatId: 'c-2', actions: 2, checkpoints: 1, updatedAt: '2026-10-02T10:00:00.000Z' }
];
const MEDIA = [{ day: '2026-10-03', project: 'P', category: 'images', name: 'chat.png', file: 'C:\\media\\chat.png', size: 10, mtime: '2026-10-03T10:00:00.000Z' }];
function boot(storage = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 1612, configurable: true, writable: true }); Object.defineProperty(w, 'innerHeight', { value: 900, configurable: true, writable: true });
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = [];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [{ id: 'auto' }] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [],
    taskList: async () => { calls.push(['taskList']); return JSON.parse(JSON.stringify(TASKS)); },
    omniStatus: async () => ({ state: 'ok', models: 1, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true }], keys: [] }),
    mediaList: async () => { calls.push(['mediaList']); return JSON.parse(JSON.stringify(MEDIA)); },
    mediaRead: async f => { calls.push(['mediaRead', f]); return 'data:image/png;base64,iVBORw0KGgo='; },
    storageOpen: async p => { calls.push(['storageOpen', p]); },
    pathForFile: f => f._p || '',
    readExternal: async p => { calls.push(['readExternal', p]); return { name: p.split('\\').pop(), content: 'contenu du fichier ' + p.split('\\').pop() }; }
  };
  const ctx = dom.getInternalVMContext();
  for (const c of [code, cc, lay]) new vm.Script(c).runInContext(ctx);
  const d = w.document;
  return { w, d, calls, $: id => d.getElementById(id), ev: s => vm.runInContext(s, ctx), Z: () => w.zoneLayout, slot: i => d.querySelector('.zslot[data-slot="' + i + '"]'), store: () => JSON.parse(w.localStorage.getItem('layout.v1') || 'null') };
}
(async () => {
  console.log('\n[TA1] Liste Tâches / activité : ID de conversation affiché et copiable');
  let a = boot(); await tick(200);
  const del = []; a.w.api.taskDelete = async id => { del.push(id); const i = TASKS.findIndex(t => t.id === id); if (i >= 0) TASKS.splice(i, 1); return { success: true, reports: 1 }; };
  let copied = null; Object.defineProperty(a.w.navigator, 'clipboard', { value: { writeText: async s => { copied = s; } }, configurable: true });
  const rowOf = id => a.d.querySelector('.ztask[data-id="' + id + '"]');
  ok(rowOf('t-1') && /Conversation :/.test(rowOf('t-1').textContent) && rowOf('t-1').querySelector('.ztask-chatid').textContent === 'c-1', 'chaque tâche affiche son ID de conversation (chatId)');
  rowOf('t-1').querySelector('.ztask-copy').click(); await tick(30);
  ok(copied === 'c-1' && rowOf('t-1').querySelector('.ztask-copy').textContent === '✓', 'bouton ⧉ : ID copié dans le presse-papiers (confirmation ✓)');

  console.log('\n[TA2] Sélection RÉELLE d’une tâche (Ouvrir / clic) partagée avec les Paramètres');
  a.ev('var __opened = []; openChat = function (id) { __opened.push(id); }; chats.push({ id: "c-1", title: "t1", kind: "project", messages: [] });');
  rowOf('t-1').querySelector('.ztask-open').click(); await tick(40);
  ok(a.ev('__opened.join()') === 'c-1' && a.w.ccSelectedTask() === 't-1' && rowOf('t-1').classList.contains('selected') && !rowOf('t-2').classList.contains('selected'), '« Ouvrir » : tâche sélectionnée (CC.selectedTaskId) + conversation ouverte + surlignage');
  ok(a.w.localStorage.getItem('selectedTaskId') === 't-1', 'sélection mémorisée (persistante)');
  rowOf('t-2').click(); await tick(20);
  ok(a.w.ccSelectedTask() === 't-2' && rowOf('t-2').classList.contains('selected') && !rowOf('t-1').classList.contains('selected') && a.ev('__opened.length') === 1, 'clic sur une ligne : sélection seule (sans ouvrir de conversation)');
  rowOf('t-2').querySelector('.ztask-open').click(); await tick(40);
  ok(a.w.ccSelectedTask() === 't-2' && a.ev('__opened.length') === 1 && /n’existe plus/.test(a.$('toast').textContent), 'conversation absente : tâche quand même sélectionnée, message clair (pas d’échec silencieux)');
  rowOf('t-1').click(); await tick(20);
  a.w.api.resourcesList = async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] });
  a.ev('ccRefresh()'); await tick(80); a.ev('ccOpenSettings("resources")'); await tick(200);
  ok(/Corriger le module de rapport/.test(a.d.querySelector('.cc-body').textContent), 'Paramètres › Ressources : l’activité affichée est celle de la tâche SÉLECTIONNÉE');
  const closeBtn = [...a.d.querySelectorAll('.cc-nav button, .cc-close')].find(b => /Fermer/.test(b.textContent)); if (closeBtn) closeBtn.click(); await tick(40);

  console.log('\n[TA3] ✕ Suppression définitive (confirmation, une seule tâche, traces nettoyées, distincte d’Abandonner)');
  a.ev('chats.push({ id: "c-9", title: "t9", kind: "project", taskId: "t-2", messages: [{ role: "assistant", activity: { taskId: "t-2", resumable: true, events: [] } }] });');
  rowOf('t-2').click(); await tick(20);
  rowOf('t-2').querySelector('.ztask-del').click(); await tick(60);
  const dlg = a.d.querySelector('.modal-overlay');
  ok(dlg && /DÉFINITIVEMENT/.test(dlg.textContent) && /différente de « Abandonner »/.test(dlg.textContent) && del.length === 0, 'confirmation demandée avant toute suppression');
  [...dlg.querySelectorAll('button')].find(b => b.textContent === 'Annuler').click(); await tick(40);
  ok(del.length === 0 && rowOf('t-2'), 'Annuler : rien n’est supprimé');
  rowOf('t-2').querySelector('.ztask-del').click(); await tick(60);
  [...a.d.querySelector('.modal-overlay').querySelectorAll('button')].find(b => /Supprimer définitivement/.test(b.textContent)).click(); await tick(150);
  ok(del.join() === 't-2' && !rowOf('t-2') && rowOf('t-1'), 'confirmé : seule la tâche visée est supprimée (l’autre reste)');
  ok(a.ev('chats.find(c => c.id === "c-9").taskId') === undefined && a.ev('chats.find(c => c.id === "c-9").messages[0].activity.resumable') === false, 'traces côté interface nettoyées : la conversation n’est plus reliée, plus de bouton « Reprendre » mort');
  ok(a.w.ccSelectedTask() === null, 'la sélection pointant vers la tâche supprimée est effacée');
  ok(a.d.querySelector('.ztask-del') && a.d.querySelector('.ztask-del').textContent === '✕', 'petite croix ✕ présente sur chaque tâche');
  a.ev('agentRun = { stop: false, taskId: "t-1" };');
  rowOf('t-1').querySelector('.ztask-del').click(); await tick(60);
  ok(!a.d.querySelector('.modal-overlay') && del.length === 1 && /en cours d’exécution/.test(a.$('toast').textContent), 'tâche en cours d’exécution : suppression refusée (arrêter d’abord)');
  a.ev('agentRun = null;');

  console.log('\n[TA4] Panneau Tâches / activité repliable et rouvrable');
  const i = a.w.zoneLayout.get().slots.indexOf('tasks'), slot = a.d.querySelector('.zslot[data-slot="' + i + '"]');
  a.d.querySelector('.ztasks-fold').click(); await tick(20);
  ok(a.w.zoneLayout.get().collapsed[i] === true && slot.classList.contains('zcollapsed'), 'bouton ▴ : panneau Tâches replié');
  slot.querySelector('.zb-min').click(); await tick(20);
  ok(a.w.zoneLayout.get().collapsed[i] === false && !slot.classList.contains('zcollapsed'), '▣ dans l’en-tête de la zone : rouvert');

  console.log('\n[TA5] Ressources › ressources écartées (quarantaine) visibles et levables');
  a.ev('rqSet("provider:pollinations", 3600000, "budget/crédit épuisé", "budget", "reached its budget ?id=SECRET")');
  a.ev('ccOpenSettings("resources")'); await tick(150);
  let body = a.d.querySelector('.cc-body');
  ok(/Ressources écartées temporairement \(1\)/.test(body.textContent) && /fournisseur pollinations/.test(body.textContent) && /budget\/crédit épuisé/.test(body.textContent) && !/SECRET/.test(body.textContent), 'quarantaine listée (ressource, cause, échéance), sans secret');
  [...body.querySelectorAll('button')].find(b => b.textContent === 'Lever').click(); await tick(150);
  ok(Object.keys(a.w.routeQuarantine.all()).length === 0 && /Ressources écartées temporairement \(0\)/.test(a.d.querySelector('.cc-body').textContent), '« Lever » : la ressource redevient utilisable immédiatement');
  ok(/Mode de choix du modèle : AUTOMATIQUE/.test(a.d.querySelector('.cc-body').textContent), 'mode de routage rappelé dans Ressources');

  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nTACHES-UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
