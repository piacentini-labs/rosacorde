// Suivi réel du plan : statuts étendus (todo/doing/done/failed/abandoned),
// mises à jour partielles (updates), préservation des statuts, nudge de fin, persistance.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const path = require('path'), os = require('os');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function openProjectUI(x) {
  const clickNav = t => [...x.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(30); clickNav('proj'); await tick(30); x.$('workHere').click(); await tick(40);
}
function boot(seed = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  vc.on('error', e => errors.push('console.error: ' + e));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = m => { throw new Error('alert: ' + m); }; w.confirm = () => { throw new Error('confirm'); };
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null, setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }),
    listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async r => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [], scan: async () => [{ path: 'a.js', content: 'X' }], read: async () => 'x',
    write: async () => {}, mkdir: async () => {}, remove: async () => {}, readExternal: async () => ({}),
    omniChat: async () => ({ choices: [{ message: { content: 'x' } }] }), omniModels: async () => ({ data: [] }),
    omniTest: async () => 'OK', codexRun: async () => ({ output: 'OK' }), onCodexEvent: () => {}
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { dom, w, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' });
const { createAgentTools } = require(process.env.SRC + '/agent-tools.js');
const norm = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const inside = (r, t) => norm(t) === norm(r) || norm(t).startsWith(norm(r) + path.sep);
function mkTools() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apl-')); fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'exports.add=(a,b)=>a-b;\n');
  const safe = (rel = '.') => { const p = path.resolve(root, rel); if (!inside(root, p)) throw Error('ACCÈS REFUSÉ'); return p; };
  return { root, T: createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(['.agent-backups']), electronAsNode: false }) };
}
const call = (tool, args, pre = 'ok.') => pre + '\n```outil\n' + JSON.stringify({ tool, args }) + '\n```';
function store(a, disk = {}) {
  a.w.api.taskSave = async (id, t) => { disk[id] = JSON.parse(JSON.stringify(t)); return true; };
  a.w.api.taskLoad = async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null;
  a.w.api.taskList = async () => Object.values(disk).map(t => ({ id: t.id, goal: t.goal, status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: t.counters.actions, checkpoints: t.checkpoints }));
  a.w.api.taskArchive = async () => true; return disk;
}
async function setup(script, tools, disk) {
  const a = boot({ omni: cfg }); await tick(); await openProjectUI(a);
  a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent';
  a.turns = []; let i = 0;
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  a.w.api.omniChatStream = async (c, body, id) => { a.turns.push(body); const t = typeof script === 'function' ? script(i++, body) : script[Math.min(i++, script.length - 1)]; a.cb({ id, delta: t }); await tick(3); return t; };
  a.w.api.agentTool = (n, args, cf) => tools.run(n, args, cf); a.w.api.agentAbort = () => tools.abort();
  if (disk) store(a, disk);
  return a;
}
async function until(f, ms = 6000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const run = async (a, q = 'x', ms = 8000) => { a.$('input').value = q; a.$('send').click(); await tick(30); await until(() => a.$('stop').hidden, ms); await tick(120); };
const actOf = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity)"));
const cards = a => [...a.w.document.querySelectorAll('#messages .agent-act')];
const metas = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.flatMap(m => m.activity ? m.activity.events.map(e => e.t) : []))"));
const lastTask = disk => Object.values(disk).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];

(async () => {
  console.log('\n[PL1] Mises à jour partielles (updates) + statuts étendus');
  let { root, T } = mkTools(); let disk = {};
  let a = await setup([
    call('update_plan', { plan: [{ step: 'Lire', status: 'todo' }, { step: 'Corriger', status: 'todo' }, { step: 'Nettoyer', status: 'todo' }], next: 'lire' }),
    call('update_plan', { updates: [{ step: 1, status: 'doing' }] }),
    call('read_file', { path: 'src/a.js' }),
    call('update_plan', { updates: [{ step: 1, status: 'done' }, { step: 'Corriger', status: 'doing' }] }),
    call('update_plan', { updates: [{ step: 2, status: 'failed' }, { step: 3, status: 'abandoned' }] }),
    'BILAN : terminé (une étape échouée, une abandonnée).'
  ], T, disk);
  await run(a, 'Test plan');
  let act = actOf(a);
  ok(act.plan.length === 3 && act.plan[0].status === 'done' && act.plan[1].status === 'failed' && act.plan[2].status === 'abandoned', 'statuts finaux: done / failed / abandoned (updates partiels appliqués par index et par texte)');
  ok(act.state === 'done', 'tâche terminée malgré étapes failed/abandoned (pending=0)');
  const c0 = cards(a)[0];
  ok(c0.querySelectorAll('.act-step.s-done').length === 1 && c0.querySelectorAll('.act-step.s-failed').length === 1 && c0.querySelectorAll('.act-step.s-abandoned').length === 1, 'carte: classes CSS s-done / s-failed / s-abandoned rendues');
  let t = lastTask(disk);
  ok(t.plan[0].status === 'done' && t.plan[1].status === 'failed' && t.plan[2].status === 'abandoned', 'statuts étendus persistés sur disque');

  console.log('\n[PL2] Renvoi du plan complet en texte : les statuts acquis ne sont pas réinitialisés');
  ({ root, T } = mkTools()); disk = {};
  a = await setup([
    call('update_plan', { plan: [{ step: 'A', status: 'done' }, { step: 'B', status: 'doing' }, { step: 'C', status: 'todo' }] }),
    call('update_plan', { plan: ['A', 'B', 'C', 'D'] }), // renvoi en simple texte (ajout de D)
    call('update_plan', { updates: [{ step: 'B', status: 'done' }, { step: 'C', status: 'done' }, { step: 'D', status: 'done' }] }),
    'BILAN : fait.'
  ], T, disk);
  await run(a, 'x');
  act = actOf(a);
  ok(act.plan.length === 4 && act.plan[0].status === 'done' && act.plan[1].status === 'done' && act.plan[3].status === 'done', 'A reste done après renvoi texte ; D ajouté ; tout terminé');

  console.log('\n[PL3] Nudge de fin si le plan garde des étapes « à faire » quand le modèle conclut');
  ({ root, T } = mkTools()); disk = {}; let i = 0;
  a = await setup(n => {
    if (n === 0) return call('update_plan', { plan: [{ step: 'E1', status: 'todo' }, { step: 'E2', status: 'todo' }] });
    if (n === 1) return call('read_file', { path: 'src/a.js' });
    if (n === 2) return 'BILAN : fait.'; // conclut alors que E1/E2 encore todo -> nudge
    if (n === 3) return call('update_plan', { updates: [{ step: 1, status: 'done' }, { step: 2, status: 'done' }] });
    return 'BILAN : fait pour de vrai.';
  }, T, disk);
  await run(a, 'x');
  act = actOf(a);
  const nudgeEvents = metas(a).filter(x => /étape\(s\) du plan encore/.test(x));
  ok(nudgeEvents.length === 1, 'le nudge de synchronisation du plan est émis exactement une fois');
  ok(act.state === 'done' && act.plan.every(p => p.status === 'done'), 'après le nudge, le modèle met le plan à jour puis la tâche se termine');

  console.log('\n[PL4] Pas de boucle : si le modèle ignore le nudge, la tâche se termine quand même (plan reflétant la réalité)');
  ({ root, T } = mkTools()); disk = {};
  a = await setup(n => {
    if (n === 0) return call('update_plan', { plan: [{ step: 'X1', status: 'todo' }, { step: 'X2', status: 'doing' }] });
    if (n === 1) return call('read_file', { path: 'src/a.js' });
    return 'BILAN : je conclus sans toucher au plan.'; // ignore le nudge à chaque fois
  }, T, disk);
  await run(a, 'x');
  act = actOf(a);
  const nudges4 = metas(a).filter(x => /étape\(s\) du plan encore/.test(x));
  ok(act.state === 'done' && nudges4.length === 1, 'un seul nudge puis fin (aucune boucle infinie)');
  ok(act.plan[0].status === 'todo' && act.plan[1].status === 'doing', 'le plan n’est PAS trafiqué automatiquement : il reflète l’état réel (todo/doing restants)');

  console.log('\n[PL5] update_plan vide (ni plan ni updates) : géré proprement, sans planter');
  ({ root, T } = mkTools()); disk = {};
  a = await setup([
    call('update_plan', { plan: [{ step: 'U1', status: 'todo' }] }),
    call('update_plan', {}),
    call('update_plan', { updates: [{ step: 1, status: 'done' }] }),
    'BILAN : fait.'
  ], T, disk);
  await run(a, 'x');
  act = actOf(a);
  ok(act.state === 'done' && act.plan[0].status === 'done', 'update_plan vide ignoré avec message, puis progression normale');
  const guide = a.turns.some(b => b.messages.some(m => /Aucun « plan » ni « updates »/.test(m.content)));
  ok(guide, 'un message de guidage est renvoyé au modèle sur update_plan vide');

  console.log('\n[PL6] Persistance des statuts à travers une reprise (close/resume)');
  ({ root, T } = mkTools()); disk = {};
  a = await setup([
    call('update_plan', { plan: [{ step: 'P1', status: 'done' }, { step: 'P2', status: 'failed' }, { step: 'P3', status: 'todo' }] }),
    call('read_file', { path: 'src/a.js' }),
    'BILAN partiel.'
  ], T, disk);
  // on interrompt: force un arrêt utilisateur après la 1re action de plan
  a.$('input').value = 'x'; a.$('send').click();
  await until(() => Object.values(disk)[0] && Object.values(disk)[0].plan && Object.values(disk)[0].plan.length === 3, 6000);
  a.$('stop').click(); await until(() => a.$('stop').hidden, 4000); await tick(100);
  let saved = lastTask(disk); saved.status = 'running';
  const b = boot({ omni: cfg }); await tick(60); await openProjectUI(b);
  const disk2 = { [saved.id]: JSON.parse(JSON.stringify(saved)) }; store(b, disk2);
  await b.ev('refreshTaskBanner()'); await tick(50);
  b.w.api.onOmniStream = f => { b.cb = f; return () => {}; };
  b.w.api.omniChatStream = async (c, body, id) => { const txt = call('update_plan', { updates: [{ step: 3, status: 'done' }] }) ; b.cb({ id, delta: txt }); await tick(3); return txt; };
  b.w.api.omniChatStream = async (c, body, id) => { b._got = b._got || body; const txt = 'BILAN : repris et plan complété côté réel.'; b.cb({ id, delta: txt }); await tick(3); return txt; };
  b.w.api.agentTool = (nm, args, cf) => T.run(nm, args, cf);
  const ban = b.w.document.getElementById('taskBanner');
  ok(ban && /interrompue|arrêtée|pause/i.test(ban.textContent), 'bannière de reprise affichée après fermeture');
  ban.querySelector('.task-go').click(); await until(() => b.$('stop').hidden, 6000); await tick(120);
  const stateMsg = b._got && b._got.messages.find(x => /^ÉTAT DE LA TÂCHE/.test(x.content));
  ok(stateMsg && /\[échoué\]/.test(stateMsg.content) && /✗|P2/.test(stateMsg.content), 'à la reprise, l’état transmis au modèle contient les statuts étendus (échoué)');
  const t2 = disk2[saved.id];
  ok(t2.plan[0].status === 'done' && t2.plan[1].status === 'failed', 'les statuts done/failed ont survécu à la fermeture/reprise');

  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nPLAN-TRACKING: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
