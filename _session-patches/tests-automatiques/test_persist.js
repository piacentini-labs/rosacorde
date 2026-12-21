const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm');
const fs = require('fs');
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


function boot(seed = {}, opts = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  vc.on('error', e => errors.push('console.error: ' + e));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  const calls = { omni: [], codex: [], scan: 0, write: 0, remove: 0, read: 0 };
  let confirmAnswer = true;
  w.alert = m => { throw new Error('alert natif interdit: ' + m); };
  w.confirm = () => { throw new Error('confirm natif interdit'); };
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null,
    setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }),
    listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async r => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [],
    scan: async () => { calls.scan++; return [{ path: 'a.js', content: 'CONTENU_PROJET' }]; },
    read: async () => { calls.read++; return 'x'; },
    write: async () => { calls.write++; }, mkdir: async () => { calls.write++; }, remove: async () => { calls.remove++; },
    readExternal: async () => ({}),
    omniChat: async (c, body) => { calls.omni.push({ c, body }); if (opts.omniDelay) await opts.omniDelay(body); return { choices: [{ message: { content: 'REP:' + body.messages[body.messages.length - 1].content } }] }; },
    omniModels: async () => ({ data: [] }), omniTest: async () => 'OK',
    codexRun: async p => { calls.codex.push(p); return { output: 'CODEX_OK' }; },
    onCodexEvent: () => {}
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { dom, w, ctx, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), setConfirm: v => { confirmAnswer = v; } };
}
const setKey = a => { a.$('key').value = 'sk-test'; a.$('save').click(); };
async function send(a, text) { a.$('input').value = text; a.$('send').click(); await tick(40); }
const bubbles = a => [...a.w.document.querySelectorAll('#messages .bubble')].map(b => b.textContent);
const items = a => [...a.w.document.querySelectorAll('#chatlist .history-chat .chat-title')].map(x => x.textContent);
const modalBtn = (x, label) => [...x.w.document.querySelectorAll('.modal-actions button')].find(b => b.textContent === label);
const path = require('path'), os = require('os');
const { createAgentTools } = require(process.env.SRC + '/agent-tools.js');
const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' });
const norm = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const inside = (r, t) => norm(t) === norm(r) || norm(t).startsWith(norm(r) + path.sep);
function mkTools() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agl-')); fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'exports.add=(a,b)=>a-b;\n');
  fs.writeFileSync(path.join(root, 'test.js'), "if(require('./src/a.js').add(2,3)!==5){console.error('ECHEC add');process.exit(1)}console.log('OK');\n");
  fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{"test":"node test.js"}}');
  const safe = (rel = '.') => { const p = path.resolve(root, rel); if (!inside(root, p)) throw Error('ACCÈS REFUSÉ'); return p; };
  return { root, T: createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(['.agent-backups']), electronAsNode: false }) };
}
const call = (tool, args, pre = 'Je regarde.') => pre + '\n```outil\n' + JSON.stringify({ tool, args }) + '\n```';
async function setup(script, tools) {
  const a = boot({ omni: cfg }); await tick();
  await openProjectUI(a);
  a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent';
  a.turns = []; let i = 0;
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  a.w.api.omniChatStream = async (c, body, id) => { a.turns.push(body); const t = typeof script === 'function' ? script(i++, body) : script[Math.min(i++, script.length - 1)]; a.cb({ id, delta: t }); await tick(3); return t; };
  a.w.api.agentTool = (n, args, cf) => tools.run(n, args, cf); a.w.api.agentAbort = () => tools.abort();
  return a;
}
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const metas = a => a.ev("JSON.stringify(currentChat.messages.flatMap(m => m.activity ? [...m.activity.events.map(e => e.t + (e.d ? ' ' + e.d : '')), m.text] : (m.meta ? [m.text] : [])))") && JSON.parse(a.ev("JSON.stringify(currentChat.messages.flatMap(m => m.activity ? [...m.activity.events.map(e => e.t + (e.d ? ' ' + e.d : '')), m.text] : (m.meta ? [m.text] : [])))"));
const cards = a => [...a.w.document.querySelectorAll('#messages .agent-act')];
const actOf = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity)"));
const run = async (a, q = 'x', ms = 8000) => { a.$('input').value = q; a.$('send').click(); await tick(30); await until(() => a.$('stop').hidden, ms); await tick(120); };
function store(a, disk = {}) {
  a.saves = 0; a.archives = [];
  a.w.api.taskSave = async (id, t) => { a.saves++; disk[id] = JSON.parse(JSON.stringify(t)); return true; };
  a.w.api.taskLoad = async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null;
  a.w.api.taskList = async () => Object.values(disk).map(t => ({ id: t.id, goal: t.goal, status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: t.counters.actions, checkpoints: t.checkpoints }));
  a.w.api.taskArchive = async (id, n, d) => { a.archives.push({ id, n, len: d.loop.length }); return true; };
  return disk;
}
const lastTask = disk => Object.values(disk).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];
(async () => {
  console.log('\n[P1] Checkpoints persistants (contenu complet)');
  let { root, T } = mkTools(); let disk = {};
  let a = await setup([call('update_plan', { plan: [{ step: 'Lire', status: 'doing' }, { step: 'Corriger', status: 'todo' }, { step: 'Tester', status: 'todo' }], next: 'lire src/a.js' }), call('read_file', { path: 'src/inexistant.js' }), call('read_file', { path: 'src/a.js' }), call('replace_in_file', { path: 'src/a.js', old: 'a-b', new: 'a+b' }), call('run_command', { command: 'npm test' }), call('update_plan', { plan: [{ step: 'Lire', status: 'done' }, { step: 'Corriger', status: 'done' }, { step: 'Tester', status: 'done' }], next: '' }), 'BILAN : corrigé et testé.'], T);
  store(a, disk); await run(a, 'Corrige add');
  let t = lastTask(disk);
  ok(t && t.status === 'done' && t.goal === 'Corrige add' && t.plan.length === 3 && t.plan.every(p => p.status === 'done'), 'objectif, plan et état final enregistrés');
  ok(t.journal.length === 4 && t.files.includes('src/a.js') && t.errors.length === 1 && t.tests.length === 1 && t.tests[0].code === '0' && t.corrections === 1, 'actions, fichiers, erreurs, correction et tests enregistrés');
  ok(a.saves >= 6 && t.checkpoints >= 6, 'checkpoint après chaque action (' + a.saves + ' écritures)');
  ok(/Plan|plan/.test(cards(a)[0].textContent) && cards(a)[0].querySelectorAll('.act-step.s-done').length === 3, 'plan affiché dans la carte');
  console.log('\n[P2] Interruption (fermeture) puis reprise au checkpoint');
  ({ root, T } = mkTools()); disk = {}; let n = 0;
  a = await setup(() => { n++; if (n <= 12) return call('write_file', { path: 'r/f' + n + '.txt', content: 'x' }); return 'jamais'; }, T);
  store(a, disk);
  const ot = a.w.api.agentTool; let calls = 0; a.w.api.agentTool = async (...x) => { calls++; return ot(...x); };
  a.$('input').value = 'Crée 20 fichiers r/f1..f20'; a.$('send').click(); await until(() => calls >= 12, 6000); await tick(200);
  t = lastTask(disk); t.status = 'running'; // simulation : application fermée pendant la tâche
  const saved = JSON.parse(JSON.stringify(t));
  const b = boot({ omni: cfg }); await tick(60); await openProjectUI(b);
  const disk2 = { [saved.id]: saved }; store(b, disk2); let seenState = null, m = 0;
  b.w.api.onOmniStream = f => { b.cb = f; return () => {}; };
  b.w.api.omniChatStream = async (c, body, id) => { if (!seenState) seenState = body.messages.find(x => /^ÉTAT DE LA TÂCHE/.test(x.content)); m++; const txt = m <= 8 ? call('write_file', { path: 'r/f' + (12 + m) + '.txt', content: 'x' }) : (m === 9 ? call('list_dir', { path: 'r' }) : 'BILAN : 20 fichiers créés et vérifiés.'); b.cb({ id, delta: txt }); await tick(3); return txt; };
  b.w.api.agentTool = (nm, args, cf) => T.run(nm, args, cf);
  await b.ev('refreshTaskBanner()'); await tick(50);
  const ban = b.w.document.getElementById('taskBanner');
  ok(ban && /interrompue/.test(ban.textContent) && /12 actions, checkpoint #\d+/.test(ban.textContent), 'au redémarrage : tâche interrompue proposée (' + (ban && ban.textContent.slice(0, 80)) + ')');
  ban.querySelector('.task-go').click(); await tick(50); await until(() => b.$('stop').hidden && m >= 10, 8000); await tick(150);
  const t2 = disk2[saved.id];
  ok(seenState && /12 actions déjà effectuées/.test(seenState.content) && /OBJECTIF : Crée 20 fichiers/.test(seenState.content), 'le modèle reçoit l’état (objectif, actions déjà faites)');
  ok(t2.status === 'done' && t2.counters.actions === 21 && fs.readdirSync(path.join(root, 'r')).length === 20 && t2.runs === 2, 'reprise sans recommencer : 12 + 9 actions, 20 fichiers, tâche terminée');
  console.log('\n[P3] Rotation du contexte');
  ({ root, T } = mkTools()); disk = {}; n = 0;
  a = await setup(() => (++n <= 40 ? call('write_file', { path: 'z/f' + n + '.txt', content: 'y'.repeat(1500) }) : (n === 41 ? call('list_dir', { path: 'z' }) : 'BILAN : 40 fichiers créés et vérifiés.')), T);
  store(a, disk); a.w.localStorage.setItem('agentConfig', JSON.stringify({ contextMaxChars: 20000 }));
  await run(a, 'x', 30000); a.w.localStorage.removeItem('agentConfig');
  t = lastTask(disk); const lastReq = a.turns.at(-1).messages;
  ok(t.status === 'done' && t.rotations >= 2 && a.archives.length === t.rotations && fs.readdirSync(path.join(root, 'z')).length === 40, 'rotations (' + t.rotations + ') avec archivage, tâche menée à terme');
  ok(lastReq.some(x => /^ÉTAT DE LA TÂCHE/.test(x.content) && /RÉSUMÉ DU CONTEXTE ARCHIVÉ/.test(x.content)) && JSON.stringify(lastReq).length < 40000, 'nouveau contexte compact avec état + résumé (' + JSON.stringify(lastReq).length + ' car.)');
  console.log('\n[P4] Contexte saturé signalé par le fournisseur');
  ({ root, T } = mkTools()); disk = {}; let sat = true;
  a = await setup([call('list_dir', { path: '.' }), 'BILAN : terminé, rien à modifier.'], T); store(a, disk);
  const os1 = a.w.api.omniChatStream; a.w.api.omniChatStream = async (c, body, id) => { if (a.turns.length === 1 && sat) { sat = false; throw new Error('{"error":"context_length_exceeded: maximum context length"}'); } return os1(c, body, id); };
  await run(a);
  ok(lastTask(disk).status === 'done' && lastTask(disk).rotations === 1, 'saturation → rotation automatique → reprise');
  console.log('\n[P5] Failover modèle A → B');
  ({ root, T } = mkTools()); disk = {}; const used = [];
  a = await setup([call('list_dir', { path: '.' }), 'BILAN : terminé, liste vérifiée.'], T); store(a, disk);
  const os2 = a.w.api.omniChatStream; a.w.api.omniChatStream = async (c, body, id) => { used.push(body.model); if (body.model === 'auto/best-coding') throw new Error('{"error":"[cloudflare-ai] [404]: Upstream error: 404"}'); return os2(c, body, id); };
  await run(a, 'x', 15000);
  t = lastTask(disk);
  ok(t.status === 'done' && used.slice(0, 2).join() === 'auto/best-coding,auto/best-coding' && used[2] === 'auto/coding' && t.currentModel === 'auto/coding' && t.counters.failovers === 1, 'retry limité (2) puis bascule et état conservé : ' + used.join(' > '));
  ok(!used.slice(3).includes('auto/best-coding'), 'le modèle défaillant n’est pas réessayé en boucle (attente 2 min)');
  console.log('\n[P6] Erreur d’authentification : pas de failover aveugle');
  ({ root, T } = mkTools()); disk = {}; const used2 = [];
  a = await setup(['x'], T); store(a, disk); a.w.api.omniChatStream = async (c, body) => { used2.push(body.model); throw new Error('401 Unauthorized'); };
  await run(a);
  ok(lastTask(disk).status === 'interrupted' && used2.length === 1 && /accès refusé/.test(lastTask(disk).finishedReason), 'arrêt net, tâche reprenable');
  console.log('\n[P7] Vérification stricte de fin');
  ({ root, T } = mkTools()); disk = {};
  a = await setup([call('write_file', { path: 'w.txt', content: 'ok' }), 'BILAN : fichier créé.', call('read_file', { path: 'w.txt' }), 'BILAN : fichier créé et relu.'], T); store(a, disk);
  await run(a);
  ok(lastTask(disk).status === 'done' && a.turns.length === 4 && /sans vérification réussie/.test(a.turns[2].messages.at(-1).content), 'fin refusée tant que la modification n’est pas vérifiée');
  console.log('\n[P8] need_human puis réponse de l’utilisateur : même tâche reprise');
  ({ root, T } = mkTools()); disk = {};
  a = await setup([call('need_human', { question: 'Quel nom de fichier ?' }), call('write_file', { path: 'choix.txt', content: 'ok' }), call('read_file', { path: 'choix.txt' }), 'BILAN : choix.txt créé et vérifié.'], T); store(a, disk);
  await run(a); t = lastTask(disk);
  ok(t.status === 'waiting_human' && /Quel nom de fichier/.test(bubbles(a).at(-1)), 'tâche en attente de l’utilisateur');
  await run(a, 'Appelle-le choix.txt');
  const t3 = disk[t.id];
  ok(Object.keys(disk).length === 1 && t3.status === 'done' && t3.loop.some(x => /RÉPONSE \/ CONSIGNE DE L’UTILISATEUR : Appelle-le choix.txt/.test(x.content)) && fs.existsSync(path.join(root, 'choix.txt')), 'réponse intégrée à la même tâche, menée à terme');
  console.log('\n[P9] Stop puis bouton « Reprendre » de la carte');
  ({ root, T } = mkTools()); disk = {}; n = 0; calls = 0;
  // Faux modèle « conscient de l'état » (comme un vrai modèle qui lit l'ÉTAT DE LA TÂCHE) : il demande le prochain fichier
  // réellement manquant. Une réponse abandonnée par « Arrêter » (pendant l'appel au modèle) est donc redemandée à la reprise.
  let listed = false;
  a = await setup(() => { n++; const dir = path.join(root, 's'); const have = fs.existsSync(dir) ? fs.readdirSync(dir) : []; for (let k = 1; k <= 30; k++) if (!have.includes('f' + k + '.txt')) return call('write_file', { path: 's/f' + k + '.txt', content: 'x' }); if (!listed) { listed = true; return call('list_dir', { path: 's' }); } return 'BILAN : 30 fichiers, vérifié.'; }, T); store(a, disk);
  const ot3 = a.w.api.agentTool; a.w.api.agentTool = async (...x) => { calls++; await tick(10); return ot3(...x); };
  a.$('input').value = 'x'; a.$('send').click(); await until(() => calls >= 6, 5000); a.$('stop').click(); await until(() => a.$('stop').hidden, 4000); await tick(200);
  t = lastTask(disk);
  ok(t.status === 'stopped' && cards(a)[0].querySelector('.act-resume'), 'tâche arrêtée, enregistrée, bouton Reprendre présent');
  cards(a)[0].querySelector('.act-resume').click(); await tick(50); await until(() => a.$('stop').hidden && disk[t.id].status === 'done', 10000); await tick(100);
  ok(disk[t.id].status === 'done' && fs.readdirSync(path.join(root, 's')).length === 30 && disk[t.id].runs === 2, 'reprise jusqu’au bout après Stop');
  const jw = new Set(disk[t.id].journal.map(j => (/s\/(f\d+\.txt)/.exec(j.t) || [])[1]).filter(Boolean));
  ok(fs.readdirSync(path.join(root, 's')).every(f => jw.has(f)), 'toute action réellement exécutée (même pendant l’arrêt) figure dans le journal de la tâche');
  console.log('\n[P10] Plafond par exécution = pause reprenable');
  ({ root, T } = mkTools()); disk = {}; n = 0;
  a = await setup(() => (++n <= 14 ? call('write_file', { path: 'c/f' + n + '.txt', content: 'x' }) : (n === 15 ? call('list_dir', { path: 'c' }) : 'BILAN : 14 fichiers, vérifié.')), T); store(a, disk);
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ maxActions: 10 }));
  await run(a); t = lastTask(disk);
  ok(t.status === 'paused' && t.counters.actions === 10 && /Reprendre/.test(t.finishedReason), 'pause au plafond, tâche reprenable');
  a.w.localStorage.removeItem('agentConfig');
  cards(a).at(-1).querySelector('.act-resume').click(); await tick(50); await until(() => disk[t.id].status === 'done', 8000); await tick(100);
  ok(disk[t.id].status === 'done' && disk[t.id].counters.actions === 15, 'reprise et achèvement (15 actions au total)');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log(`\nPERSISTANCE: ${pass} OK, ${fail} échec`); process.exit(0);
})();
