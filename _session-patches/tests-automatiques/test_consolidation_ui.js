// Consolidation (9 octobre 2026) — interface RÉELLE (jsdom : index.html + renderer.js + control-center.js + layout.js), faux processus principal.
//  [KU1] module Tâches : sélection multiple (cases), compteur, « Supprimer la sélection », UNE confirmation globale avec les titres, disparition
//        immédiate ; suppression individuelle ✕ conservée hors du mode sélection
//  [KU2] discussion ÉPHÉMÈRE + tâche d'agent : rien n'est écrit (ni task.json, ni archive, ni rapport), outils appelés en mode éphémère,
//        tâche visible pendant la session (⏳), bandeau honnête, « Terminer » efface la tâche et ses copies de sécurité
//  [KU3] discussions : bouton « Supprimer la sélection »
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels|layout)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8'), lay = fs.readFileSync(dir + '/layout.js', 'utf8');
const pre = ['resource-catalog.js', 'instance-registry.js', 'model-router.js', 'free-tiers.js'].map(f => fs.readFileSync(dir + '/' + f, 'utf8')); // ordre d'index.html, avant renderer.js
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
let TASKS;
function boot() {
  TASKS = [
    { id: 'tk1aaaaaa-aaaa', goal: 'Tâche un', status: 'done', chatId: 'c-1', actions: 1, checkpoints: 1, updatedAt: '2026-10-03T10:00:00.000Z' },
    { id: 'tk2bbbbbb-bbbb', goal: 'Tâche deux', status: 'paused', chatId: 'c-2', actions: 2, checkpoints: 1, updatedAt: '2026-10-02T10:00:00.000Z' },
    { id: 'tk3cccccc-cccc', goal: 'Tâche trois', status: 'done', chatId: 'c-3', actions: 3, checkpoints: 1, updatedAt: '2026-10-01T10:00:00.000Z' }];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 1612, configurable: true, writable: true }); Object.defineProperty(w, 'innerHeight', { value: 900, configurable: true, writable: true });
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-x', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => { throw Error('confirm natif interdit'); };
  const calls = { del: [], save: [], archive: [], report: [], tools: [], purge: [] };
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }), getWorkspace: async () => null,
    list: async () => [], scan: async () => [{ path: 'a.js', content: 'X' }], read: async () => 'x', omniModels: async () => ({ data: [{ id: 'auto' }] }), onCodexEvent: () => {}, permList: async () => [],
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true }], keys: [] }), keysCount: async () => 1,
    taskList: async () => JSON.parse(JSON.stringify(TASKS)),
    taskDelete: async id => { calls.del.push(id); const i = TASKS.findIndex(t => t.id === id); if (i < 0) return { success: false, reason: 'not_found' }; TASKS.splice(i, 1); return { success: true, reports: 1 }; },
    taskSave: async (id, t) => { calls.save.push(id); return true; }, taskArchive: async id => { calls.archive.push(id); return true; }, taskLoad: async () => null,
    reportSave: async id => { calls.report.push(id); return 'C:\\data\\rapports\\' + id + '.md'; },
    ephemeralPurge: async id => { calls.purge.push(id); return 1; }, ephemeralRelease: async () => true,
    agentTool: async (n, args, cf, opts) => { calls.tools.push({ n, opts }); return n === 'list_dir' ? 'a.js' : 'ok'; }, agentAbort: () => {}
  };
  const ctx = dom.getInternalVMContext();
  for (const c of [...pre, code, cc, lay]) new vm.Script(c).runInContext(ctx);
  const d = w.document;
  return { w, d, calls, $: id => d.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const modalBtn = (a, re) => [...a.d.querySelectorAll('.modal-overlay button')].find(b => re.test(b.textContent));
const modalText = a => [...a.d.querySelectorAll('.modal-overlay')].map(m => m.textContent).join('\n');

(async () => {
  console.log('\n[KU1] Module Tâches : sélection multiple et suppression groupée (une seule confirmation)');
  let a = boot(); await tick(250);
  const list = () => a.d.querySelector('.ztasks-list'), rows = () => [...list().querySelectorAll('.ztask')];
  const btn = re => [...list().querySelectorAll('button')].find(b => re.test(b.textContent));
  ok(rows().length === 3 && rows().every(r => r.querySelector('.ztask-del')) && !list().querySelector('.ztask-check'), '3 tâches, suppression individuelle ✕ présente, pas de cases hors du mode sélection');
  btn(/☑ Sélection/).click(); await tick(80);
  ok(rows().every(r => r.querySelector('.ztask-check')) && !rows().some(r => r.querySelector('.ztask-del')) && /0 tâche sélectionnée/.test(list().querySelector('.chat-selbar').textContent) && btn(/Supprimer la sélection/).disabled, 'mode sélection : une case par tâche, compteur 0, bouton désactivé');
  rows()[0].querySelector('.ztask-check').click(); await tick(60); rows()[2].click(); await tick(60);
  ok(/2 tâches sélectionnées/.test(list().querySelector('.chat-selbar').textContent) && !btn(/Supprimer la sélection/).disabled, 'case + clic sur la ligne : 2 tâches sélectionnées (compteur)');
  btn(/Supprimer la sélection/).click(); await tick(80);
  ok(a.d.querySelectorAll('.modal-overlay').length === 1 && /Supprimer DÉFINITIVEMENT 2 tâche\(s\)/.test(modalText(a)) && /Tâche un/.test(modalText(a)) && /Tâche trois/.test(modalText(a)) && !/Tâche deux/.test(modalText(a)), 'UNE confirmation globale avec le nombre et les titres concernés');
  ok(a.calls.del.length === 0, 'rien n’est supprimé avant la confirmation');
  modalBtn(a, /Supprimer 2 tâche/).click(); await tick(250);
  ok(a.calls.del.join() === 'tk1aaaaaa-aaaa,tk3cccccc-cccc' && a.d.querySelectorAll('.modal-overlay').length === 0, 'confirmation unique → les 2 tâches supprimées (aucune confirmation individuelle)');
  ok(rows().length === 1 && /Tâche deux/.test(rows()[0].textContent) && !list().querySelector('.chat-selbar'), 'disparition immédiate de l’interface, sortie du mode sélection');
  btn(/☑ Sélection/).click(); await tick(60); btn(/^Tout$/).click(); await tick(60); btn(/Supprimer la sélection/).click(); await tick(80);
  modalBtn(a, /Annuler/).click(); await tick(120);
  ok(TASKS.length === 1 && a.calls.del.length === 2, 'annulation : rien n’est supprimé');
  a.w.close();

  console.log('\n[KU2] Discussion ÉPHÉMÈRE + tâche d’agent : rien n’est enregistré, tout est effacé à la fin');
  a = boot(); await tick(150);
  const clickNav = t => [...a.d.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(40); clickNav('proj'); await tick(40); a.$('workHere').click(); await tick(60);
  [...a.d.querySelectorAll('#chatlist .chat-tool')].find(b => /Éphémère/.test(b.textContent)).click(); await tick(60);
  const banner = (a.$('ephBanner') || {}).textContent || '';
  ok(/TOUT est effacé/.test(banner) && /tâche d’agent, journal technique, rapport/.test(banner) && !/garde son journal/.test(banner), 'bandeau : « À la fermeture, TOUT est effacé » (plus « garde son journal technique et son rapport »)');
  a.$('mode').value = 'agent';
  let cb = null; a.w.api.onOmniStream = f => { cb = f; return () => {}; };
  let n = 0;
  a.w.api.omniChatStream = async (c, body, id) => { n++; const txt = n === 1 ? 'ok.\n```outil\n' + JSON.stringify({ tool: 'list_dir', args: { path: '.' } }) + '\n```' : 'BILAN : liste faite, tâche terminée.'; cb({ id, delta: txt }); await tick(3); return txt; };
  a.$('input').value = 'Liste le projet'; a.$('send').click(); await tick(40); await until(() => a.$('stop').hidden); await tick(150);
  const eph = a.ev('JSON.stringify(window.ephemeralTaskList())'), tl = JSON.parse(eph);
  ok(tl.length === 1 && tl[0].status === 'done' && tl[0].ephemeral, 'tâche terminée, gardée EN MÉMOIRE (liste de session, marquée éphémère)');
  ok(a.calls.save.length === 0 && a.calls.archive.length === 0 && a.calls.report.length === 0, 'aucun task.json, aucune archive de contexte, aucun rapport écrit (0 appel au disque)');
  ok(a.calls.tools.length >= 1 && a.calls.tools.every(t => t.opts && t.opts.ephemeral === true && t.opts.taskId === tl[0].id), 'outils de l’agent appelés en mode éphémère (copies de sécurité suivies par le processus principal)');
  const evs = a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity.events.map(e => e.t))");
  ok(/aucun journal, rapport ni checkpoint n’est enregistré/.test(evs) && !/Rapport enregistré/.test(evs), 'journal d’activité : annonce qu’aucune trace n’est enregistrée');
  ok(!(a.w.localStorage.getItem('projectChats') || '').includes('Liste le projet') && !(a.w.localStorage.getItem('selectedTaskId') || '').includes(tl[0].id), 'localStorage : ni la discussion, ni l’identifiant de la tâche');
  ok([...a.d.querySelectorAll('.ztask')].some(r => /⏳ Liste le projet/.test(r.textContent)), 'module Tâches : la tâche éphémère est visible pendant la session (⏳)');
  [...a.$('ephBanner').querySelectorAll('button')].find(b => /Terminer/.test(b.textContent)).click(); await tick(80);
  ok(/sa tâche d’agent \(journal, état\) et les copies de sécurité/.test(modalText(a)), 'confirmation « Terminer » : annonce l’effacement de la tâche et des copies de sécurité');
  modalBtn(a, /Effacer/).click(); await tick(150);
  ok(a.ev('window.ephemeralTaskList().length') === 0 && a.calls.purge.join() === tl[0].id && ![...a.d.querySelectorAll('.ztask')].some(r => /Liste le projet/.test(r.textContent)), '« Terminer » : tâche retirée de la mémoire, copies de sécurité effacées (ephemeral-purge), disparue de la liste');

  console.log('\n[KU3] Discussions : bouton « Supprimer la sélection »');
  a.$('chatlist').querySelector('.new-chat').click(); await tick(40);
  [...a.d.querySelectorAll('#chatlist .chat-tool')].find(b => /Sélection/.test(b.textContent)).click(); await tick(40);
  ok(!![...a.d.querySelectorAll('.chat-selbar button')].find(b => b.textContent === 'Supprimer la sélection'), 'barre de sélection des discussions : « Supprimer la sélection »');
  console.log('\n[KU4] Paramètres › Ressources / OmniRoute : catalogues relus automatiquement (compteurs justes dès la 1re ouverture)');
  a.w.close(); a = boot(); await tick(150); // application fraîchement démarrée : aucun catalogue relu
  let reads = 0; a.w.api.omniModels = async () => { reads++; return { data: [{ id: 'auto', owned_by: 'combo' }, { id: 'cfp/zai-org/glm-5.2', owned_by: 'cloudflare-playground' }, { id: 'dva/claude-opus-5', owned_by: 'devin-cli-agentic' }] }; };
  a.w.api.keysList = async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', family: 'omniroute', instanceLabel: 'A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true }], keys: [{ id: 'k1', providerId: 'omniroute', enabled: true, status: 'ok', account: 'Compte A' }] });
  await a.ev('loadInstances()');
  a.ev('ccOpenSettings("resview")'); await tick(800);
  const card = (a.d.querySelector('.rv-inst .rv-grid') || {}).textContent || '';
  ok(reads >= 1 && /Annoncés par \/v1\/models3 entrée/.test(card) && /1 ⛔ Écartés d’office/.test(card), '1re ouverture : /v1/models relu une fois, 3 annoncés dont 1 écarté d’office (dva/)');

  console.log('\n[KU5] Clés éphémères (no_log) : état par instance dans le registre, création par le bouton');
  { const body = () => a.d.querySelector('.cc-body');
    const fold = () => [...body().querySelectorAll('details.rv-fold')].find(d => /Clés éphémères/.test(d.textContent));
    ok(!!fold() && /0 prête\(s\) sur 1 instance\(s\) avec clé normale/.test(fold().querySelector('summary').textContent) && /Éphémère|éphémère/.test(fold().textContent) && /⚪ absente/.test(fold().textContent), 'bloc « Clés éphémères » : 0 prête sur 1 instance avec clé normale, état « absente »');
    ok(/Clé éphémère \(no_log\)⚪ absente/.test(body().querySelector('.rv-grid').textContent), 'carte d’instance : ligne « Clé éphémère (no_log) » (⚪ absente)');
    let ensureArgs = null; a.w.api.ephemeralKeysEnsure = async (ids, age) => { ensureArgs = [ids, age]; ephKeys = [{ id: 'e1', providerId: 'omniroute', enabled: true, status: 'ok', purpose: 'ephemeral', noLogVerifiedAt: new Date().toISOString() }]; return { omniroute: { state: 'ok', created: true } }; };
    var ephKeys = []; a.w.api.keysList = async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', family: 'omniroute', instanceLabel: 'A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true }], keys: [{ id: 'k1', providerId: 'omniroute', enabled: true, status: 'ok', account: 'Compte A' }], ephemeralKeys: ephKeys });
    const btn = [...fold().querySelectorAll('button')].find(b => /Créer \/ vérifier/.test(b.textContent)); btn.click(); await tick(900);
    ok(ensureArgs && ensureArgs[0] === null && ensureArgs[1] === 0, 'bouton : demande la création / revérification pour toutes les instances (sans réutiliser une vérification récente)');
    ok(/1 prête\(s\) sur 1/.test(fold().querySelector('summary').textContent) && /✅ vérifiée \(no_log\)/.test(fold().textContent) && /Clé éphémère \(no_log\)✅ vérifiée/.test(body().querySelector('.rv-grid').textContent), 'après création : « 1 prête sur 1 », état « vérifiée (no_log) » dans le bloc et sur la carte de l’instance');
    ok(!/sk-[A-Za-z0-9]{8}/.test(body().innerHTML), 'aucune clé affichée'); }
  ok(errors.length === 0, 'aucune erreur JS ' + errors.slice(0, 3).join(' | '));
  console.log(`\nCONSOLIDATION-UI: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
