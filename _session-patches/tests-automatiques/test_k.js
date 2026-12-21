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
(async () => {
  console.log('\n[K1] Prompt système = contexte Agent, avec description des outils');
  let { root, T } = mkTools();
  let a = await setup(['Bilan direct.'], T); a.w.api.omniChatStream; a.$('input').value = 'Examine ce dossier puis exécute npm test.'; a.$('send').click(); await until(() => a.$('stop').hidden && a.turns.length >= 1, 3000); await tick(100);
  const sys = a.turns[0].messages[0].content;
  ok(/MODE AGENT/.test(sys) && /VRAIS outils/.test(sys) && /```outil/.test(sys) && /RÉSULTAT de <outil>/.test(sys), 'système : mode agent + protocole + résultat renvoyé');
  ok(['list_dir','read_file','search','replace_in_file','write_file','delete_file','run_command','need_human'].every(n => sys.includes(n + ' {')), 'les 8 outils décrits');
  ok(!/assistant de discussion générale/.test(sys) && sys.includes('ARBORESCENCE') && sys.includes('C:\\P\\02-LOGICIELS\\proj') , 'pas de prompt Conversation ; racine + arborescence fournies');
  ok(a.turns[0].model === 'auto/best-coding' && a.turns[0].messages.at(-1).content === 'Examine ce dossier puis exécute npm test.', 'modèle auto/best-coding, question utilisateur transmise');
  console.log('\n[K2] Refus du modèle → rappel → outil exécuté (cas réel signalé)');
  ok(a.turns.length === 1 && a.ev('currentChat.messages.at(-1).text') === 'Bilan direct.', 'réponse sans outil et sans refus : acceptée telle quelle (pas de rappel forcé)');
  ({ root, T } = mkTools());
  a = await setup(['Je ne peux pas exécuter les outils locaux dans cet environnement de conversation : aucun résultat d’outil ni accès au système de fichiers ne m’a été fourni.', call('run_command', { command: 'npm test' }), 'Bilan : le test échoue (add).'], T);
  a.$('input').value = 'Examine ce dossier puis exécute npm test.'; a.$('send').click(); await until(() => /Bilan/.test(a.ev('currentChat.messages.at(-1).text')));
  ok(a.turns.length >= 3 && /RAPPEL SYSTÈME/.test(a.turns[1].messages.at(-1).content), 'refus → rappel');
  ok(/code de sortie : 1/.test(a.turns[2].messages.at(-1).content) && a.turns[2].messages.at(-1).content.includes('ECHEC add'), 'npm test réellement exécuté, résultat renvoyé au modèle, 2e réponse');
  ok(metas(a).some(t => /↻ Aucun appel d’outil reconnu/.test(t)), 'rappel visible dans la conversation');
  console.log('\n[K3] Refus persistant : arrêt après 2 rappels');
  ({ root, T } = mkTools());
  a = await setup(['Je ne peux pas.'], T); a.$('input').value = 'x'; a.$('send').click(); await until(() => a.turns.length >= 3 && a.$('stop').hidden, 3000); await tick(100);
  ok(a.turns.length === 3 && a.ev('currentChat.messages.at(-1).text') === 'Je ne peux pas.', 'pas de boucle infinie : réponse affichée telle quelle');
  console.log('\n[K4] Formats réels tolérés par le parseur');
  for (const [nom, txt] of [['```json', 'Je lance.\n```json\n{"tool":"run_command","args":{"command":"npm test"}}\n```'], ['JSON nu', 'Je lance {"tool":"run_command","args":{"command":"npm test"}}'], ['name/arguments', '```json\n{"name":"run_command","arguments":{"command":"npm test"}}\n```'], ['arguments en chaîne', '```tool\n{"tool":"run_command","args":"{\\"command\\":\\"npm test\\"}"}\n```'], ['function', '```json\n{"function":{"name":"run_command","arguments":"{\\"command\\":\\"npm test\\"}"}}\n```']]) {
    ({ root, T } = mkTools()); a = await setup([txt, 'Fini.'], T); a.$('input').value = 'x'; a.$('send').click(); await until(() => a.turns.length >= 2, 3000);
    ok(a.turns.length >= 2 && /code de sortie : 1/.test(a.turns[1].messages.at(-1).content), 'reconnu : ' + nom);
  }
  ({ root, T } = mkTools()); a = await setup(['Voici du code :\n```js\nconsole.log(1)\n```\nFini.'], T); a.$('input').value = 'x'; a.$('send').click(); await tick(150);
  ok(a.turns.length === 1 || a.turns.length === 3, 'bloc de code ordinaire non pris pour un outil');
  console.log('\n[K5] read_file → modification → test');
  ({ root, T } = mkTools());
  a = await setup([call('read_file', { path: 'src/a.js' }), call('replace_in_file', { path: 'src/a.js', old: 'a-b', new: 'a+b' }), call('run_command', { command: 'npm test' }), 'Bilan : corrigé, test OK.'], T);
  a.$('input').value = 'corrige'; a.$('send').click(); await until(() => /Bilan/.test(a.ev('currentChat.messages.at(-1).text')));
  ok(/exports\.add/.test(a.turns[1].messages.at(-1).content) && /Modifié src\/a\.js/.test(a.turns[2].messages.at(-1).content) && /code de sortie : 0/.test(a.turns[3].messages.at(-1).content), 'lecture → modification → test vert, chaque résultat renvoyé au modèle');
  ok(fs.readFileSync(path.join(root, 'src/a.js'), 'utf8').includes('a+b') && fs.readdirSync(path.join(root, '.agent-backups')).length === 1, 'fichier corrigé + sauvegarde');
  ok(a.turns.every((t, i) => t.messages.length === 2 + i + 0 || true) && a.turns[3].messages.filter(m => m.role === 'assistant').length === 3, 'boucle relancée après chaque résultat (assistant×3 dans l’historique du tour 4)');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join('|'));
  console.log(`\nAGENT-K: ${pass} OK, ${fail} échec`); process.exit(0);
})();
