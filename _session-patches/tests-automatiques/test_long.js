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
(async () => {
  console.log('\n[A1] >20 actions réelles (création de 25 fichiers + vérification)');
  let { root, T } = mkTools(); let n = 0;
  let a = await setup(() => { n++; if (n <= 25) return call('write_file', { path: 'gen/f' + String(n).padStart(2, '0') + '.txt', content: 'fichier ' + n }); if (n === 26) return call('list_dir', { path: 'gen' }); return 'Bilan : 25 fichiers créés et vérifiés.'; }, T);
  await run(a, 'Crée 25 fichiers', 20000);
  const act = actOf(a);
  ok(fs.readdirSync(path.join(root, 'gen')).length === 25 && act.actions === 26 && act.state === 'done', '26 actions exécutées sans arrêt à 20, état terminé');
  ok(act.files.length === 25 && /26 actions · 25 fichiers créés\/modifiés/.test(a.ev('currentChat.messages.find(m=>m.activity).text')), 'compteurs : actions et fichiers');
  ok(cards(a).length === 1 && a.w.document.querySelectorAll('#messages .msg').length === 3, 'activité regroupée dans UNE carte (pas de bulle par action)');
  const det = cards(a)[0].querySelector('details');
  ok(det && !det.open && /Afficher l’activité \(\d+\)/.test(det.querySelector('summary').textContent) && det.querySelectorAll('li').length >= 27, 'détail complet conservé, replié par défaut');
  ok(bubbles(a).at(-1) === 'Bilan : 25 fichiers créés et vérifiés.' && /Tâche terminée/.test(cards(a)[0].textContent), 'résultat final lisible + carte « Tâche terminée »');
  ok(!a.ev("JSON.stringify(buildHistory(currentChat))").includes('Écrit gen/'), 'activité exclue de l’historique envoyé au modèle');
  console.log('\n[A1b] Très longue tâche (70 actions) : contexte compacté');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => (++n <= 70 ? call('write_file', { path: 'big/f' + n + '.txt', content: 'contenu '.repeat(200) + n }) : 'Fini (70 fichiers).'), T);
  await run(a, 'x', 40000);
  const last = a.turns.at(-1).messages, sz = JSON.stringify(last).length;
  ok(actOf(a).actions === 70 && actOf(a).state === 'done' && fs.readdirSync(path.join(root, 'big')).length === 70, '70 actions menées à terme');
  ok(last.some(m => /^JOURNAL DES ACTIONS PRÉCÉDENTES/.test(m.content)) && last.length <= 110 && sz < 110000, 'contexte borné (' + last.length + ' messages, ' + sz + ' car.) avec journal résumé');
  console.log('\n[A2] Plafond de sécurité configurable');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => call('search', { pattern: 'p' + (++n) }), T);
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ maxActions: 25 }));
  await run(a, 'x', 20000);
  ok(actOf(a).state === 'guard' && actOf(a).actions === 25 && /plafond de sécurité de cette exécution atteint \(25/.test(actOf(a).reason), 'arrêt au plafond configuré (25) avec raison claire');
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ maxActions: 999999, maxRepeat: -4 }));
  ok(a.ev('agentConfig().maxActions') === 10000 && a.ev('agentConfig().maxRepeat') === 1, 'valeurs de configuration bornées');
  a.w.localStorage.removeItem('agentConfig');
  console.log('\n[A3] Récupération après erreur puis réussite');
  ({ root, T } = mkTools());
  a = await setup([call('read_file', { path: 'src/inexistant.js' }), call('list_dir', { path: 'src' }), call('read_file', { path: 'src/a.js' }), call('replace_in_file', { path: 'src/a.js', old: 'a-b', new: 'a+b' }), call('run_command', { command: 'npm test' }), 'Bilan : corrigé et testé.'], T);
  await run(a);
  ok(/introuvable/.test(a.turns[1].messages.at(-1).content) && /autre action/.test(a.turns[1].messages.at(-1).content) && actOf(a).recovered === 1 && actOf(a).state === 'done', 'erreur récupérable signalée au modèle, tâche poursuivie et terminée');
  ok(fs.readFileSync(path.join(root, 'src/a.js'), 'utf8').includes('a+b'), 'correction effectivement appliquée');
  console.log('\n[A4] Erreurs consécutives');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => call('read_file', { path: 'nope' + (++n) + '.js' }), T);
  await run(a);
  ok(actOf(a).state === 'guard' && /5 erreurs consécutives/.test(actOf(a).reason) && a.turns.length === 5, 'arrêt après 5 erreurs consécutives (configurable)');
  console.log('\n[A5] Fin annoncée après un test en échec');
  ({ root, T } = mkTools());
  a = await setup([call('run_command', { command: 'npm test' }), 'Terminé !', call('replace_in_file', { path: 'src/a.js', old: 'a-b', new: 'a+b' }), call('run_command', { command: 'npm test' }), 'BILAN : terminé, test vert.'], T);
  await run(a);
  ok(a.turns.length === 5 && /a ÉCHOUÉ/.test(a.turns[2].messages.at(-1).content) && actOf(a).state === 'done' && actOf(a).failed === 1, 'le modèle est relancé une fois, corrige, revérifie et termine');
  console.log('\n[A6] Cycle A-B-A-B');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => (n++ % 2 ? call('read_file', { path: 'src/a.js' }) : call('list_dir', { path: 'src' })), T);
  await run(a);
  ok(actOf(a).state === 'guard' && /boucle/.test(actOf(a).reason) && actOf(a).actions <= 9, 'cycle détecté, avertissement puis arrêt (' + actOf(a).actions + ' actions) : ' + actOf(a).reason);
  console.log('\n[A7] Absence de progrès');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => { n++; return call('read_file', { path: ['src/a.js', 'test.js', 'package.json'][n % 3], start_line: 1 + (n % 3 === 0 ? 0 : 0) }); }, T);
  await run(a);
  ok(actOf(a).state === 'guard', 'tourne sans progrès → arrêt (' + actOf(a).reason + ')');
  console.log('\n[A7b] Rotation sans progrès (8 lectures identiques en boucle)');
  ({ root, T } = mkTools()); n = 0;
  a = await setup(() => call('read_file', { path: 'src/a.js', start_line: 1 + (n++ % 8) }), T);
  await run(a, 'x', 15000);
  ok(actOf(a).state === 'guard' && /aucun progrès détecté sur les 15/.test(actOf(a).reason) && actOf(a).actions === 23, 'arrêt « aucun progrès » (' + actOf(a).actions + ' actions) : ' + actOf(a).reason);
  console.log('\n[A8] Stop au milieu d’une longue tâche');
  ({ root, T } = mkTools()); n = 0; let calls = 0;
  a = await setup(() => call('write_file', { path: 'g/s' + (++n) + '.txt', content: 'x' }), T);
  const ot = a.w.api.agentTool; a.w.api.agentTool = async (...x) => { calls++; await tick(15); return ot(...x); };
  a.$('input').value = 'x'; a.$('send').click(); await until(() => calls >= 8, 5000);
  a.$('stop').click(); const at = calls; await until(() => a.$('stop').hidden, 4000); await tick(300);
  ok(calls <= at + 1 && actOf(a).state === 'stopped' && /arrêtée par l’utilisateur/.test(cards(a)[0].textContent), 'aucune nouvelle action après Stop, carte « arrêtée » (' + at + '→' + calls + ')');
  ok(a.$('send').disabled !== true && a.ev('agentRun') === null, 'état revenu stable (agent libre)');
  console.log('\n[A9] Erreur réseau OmniRoute : nouvelle tentative puis reprise');
  ({ root, T } = mkTools()); let fails = 1;
  a = await setup(['Fini.'], T);
  const os = a.w.api.omniChatStream; a.w.api.omniChatStream = async (...x) => { if (fails-- > 0) throw new Error('fetch failed'); return os(...x); };
  await run(a, 'x', 8000);
  ok(actOf(a).state === 'done' && actOf(a).events.some(e => /fetch failed — nouvelle tentative/.test(e.t)), 'erreur réseau récupérée automatiquement');
  ({ root, T } = mkTools()); a = await setup(['Fini.'], T); a.w.api.omniChatStream = async () => { throw new Error('fetch failed'); };
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ providerWaitCycles: 0 }));
  await run(a, 'x', 30000);
  a.w.localStorage.removeItem('agentConfig');
  // Exigence modifiée : quand TOUTES les ressources autorisées sont indisponibles,
  // la tâche est mise EN PAUSE avec une explication (ressources essayées, causes, reprise) au lieu d'« interrompue ».
  ok(actOf(a).state === 'exhausted' && /toutes les ressources autorisées sont indisponibles/.test(actOf(a).reason) && /Ressources essayées : .*erreur réseau/.test(actOf(a).reason) && actOf(a).resumable === true, 'tous les modèles en échec : tâche en pause avec explication, reprise possible : ' + actOf(a).reason);
  console.log('\n[A10] Persistance de la carte et reprise après rechargement');
  const snap = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); snap[k] = a.w.localStorage.getItem(k); }
  const list = JSON.parse(snap.projectChats); const ch = list.find(c => c.messages.some(m => m.activity));
  ch.messages.find(m => m.activity).activity.state = 'running'; snap.projectChats = JSON.stringify(list);
  const b = boot(snap); await tick(60); b.ev('openChat(' + JSON.stringify(ch.id) + ')'); await tick(30);
  ok(cards(b).length === 1 && /Tâche arrêtée/.test(cards(b)[0].textContent) && /interrompue/.test(cards(b)[0].textContent), 'carte relue ; une tâche « en cours » interrompue s’affiche comme arrêtée');
  console.log('\n[A11] need_human');
  ({ root, T } = mkTools()); a = await setup([call('list_dir', { path: '.' }), call('need_human', { question: 'Quel port utiliser ?' })], T);
  await run(a);
  ok(actOf(a).state === 'human' && /Quel port utiliser/.test(bubbles(a).at(-1)), 'arrêt « intervention humaine » + question affichée');
  console.log('\n[A12] Réponse vide / tronquée en cours de tâche (cas réel observé)');
  ({ root, T } = mkTools());
  a = await setup([call('write_file', { path: 'v/1.txt', content: '1' }), '', call('write_file', { path: 'v/2.txt', content: '2' }), '{Jsii code omitted? No, include.', call('list_dir', { path: 'v' }), 'BILAN : 2 fichiers créés et vérifiés.'], T);
  await run(a);
  ok(actOf(a).state === 'done' && actOf(a).actions === 3 && fs.readdirSync(path.join(root, 'v')).length === 2 && bubbles(a).at(-1) === 'BILAN : 2 fichiers créés et vérifiés.', 'réponse vide et réponse tronquée ne terminent pas la tâche : l’agent continue');
  // Exigence modifiée : une réponse VIDE est un ÉCHEC DE LA RESSOURCE (jamais un succès) :
  // la ressource est écartée (cooldown) et l'agent passe à la suivante en conservant le contexte. Avant : 3 relances du même modèle
  // puis arrêt « garde-fou ». Deux contrôles remplacent l'ancien : bascule réussie, et pause expliquée si TOUT répond vide.
  ({ root, T } = mkTools()); let m0 = null;
  a = await setup((i, b) => { if (i === 0) { m0 = b.model; return call('list_dir', { path: '.' }); } return b.model === m0 ? '' : 'BILAN : terminé après bascule.'; }, T);
  await run(a, 'x', 15000);
  const ev12 = actOf(a).events.map(e => e.t).join('\n'), last12 = a.turns.at(-1);
  ok(actOf(a).state === 'done' && actOf(a).actions === 1 && /Réponse vide/.test(ev12) && /ressource suivante/.test(ev12) && last12.model !== m0 && bubbles(a).at(-1) === 'BILAN : terminé après bascule.', 'réponse vide → ressource suivante (' + m0 + ' → ' + last12.model + '), tâche terminée');
  ok(last12.messages.some(x => /RÉSULTAT de list_dir/.test(String(x.content))) && last12.messages.some(x => x.role === 'user' && x.content === 'x'), 'contexte conservé après la bascule (objectif et résultat de list_dir transmis à la nouvelle ressource)');
  ({ root, T } = mkTools()); a = await setup([call('list_dir', { path: '.' }), ''], T);
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ providerWaitCycles: 0 }));
  await run(a, 'x', 15000);
  a.w.localStorage.removeItem('agentConfig');
  ok(actOf(a).state === 'exhausted' && /réponse vide/.test(actOf(a).reason) && actOf(a).resumable === true && actOf(a).actions === 1, 'toutes les ressources répondent vide → pause expliquée et reprenable (pas de faux succès) : ' + String(actOf(a).reason).slice(0, 140));
  console.log('\n[A13] Bilan partiel (« reste à créer ») : l’agent continue');
  ({ root, T } = mkTools());
  a = await setup([call('write_file', { path: 'p/1.txt', content: '1' }), 'BILAN : 1 fichier créé. Le fichier p/2.txt reste à créer.', call('write_file', { path: 'p/2.txt', content: '2' }), 'BILAN : les 2 fichiers sont créés et vérifiés.'], T);
  await run(a);
  ok(actOf(a).state === 'done' && fs.readdirSync(path.join(root, 'p')).length === 2 && /Bilan partiel/.test(actOf(a).events.map(e => e.t).join('|')), 'bilan partiel → relance → tâche achevée');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log(`\nAGENT-LONG: ${pass} OK, ${fail} échec`); process.exit(0);
})();
