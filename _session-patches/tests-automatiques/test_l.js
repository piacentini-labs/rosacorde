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
  console.log('\n[L1] Parseur : formes réelles (unitaire)');
  const a0 = boot({ omni: cfg }); await tick();
  const P = (t, l = true) => a0.w.eval ? null : null;
  const parse = (t, loose = true) => JSON.parse(a0.ev('JSON.stringify(parseToolCall(' + JSON.stringify(t) + ', ' + JSON.stringify(loose) + '))'));
  const exp = (name, t, tool, args, loose = true) => { const r = parse(t, loose); ok(r && r.tool === tool && Object.entries(args).every(([k, v]) => r.args[k] === v), name + ' → ' + JSON.stringify(r && [r.tool, r.args])); };
  exp('```outil JSON', 'ok\n```outil\n{"tool":"read_file","args":{"path":"src/renderer.js"}}\n```', 'read_file', { path: 'src/renderer.js' });
  exp('JSON sans fence', '{"tool":"read_file","args":{"path":"src/renderer.js"}}', 'read_file', { path: 'src/renderer.js' });
  exp('<tool_call> JSON', '<tool_call>{"name":"read_file","arguments":{"path":"src/renderer.js"}}</tool_call>', 'read_file', { path: 'src/renderer.js' });
  exp('<invoke>', '<function_calls><invoke name="read_file"><parameter name="path">src/renderer.js</parameter></invoke></function_calls>', 'read_file', { path: 'src/renderer.js' });
  exp('<read_file><path>', '<read_file><path>src/renderer.js</path></read_file>', 'read_file', { path: 'src/renderer.js' });
  exp('<read_file>chemin</read_file>', '<read_file>src/renderer.js</read_file>', 'read_file', { path: 'src/renderer.js' });
  exp('appel fonction key=val', 'read_file(path="src/renderer.js")', 'read_file', { path: 'src/renderer.js' });
  exp('appel fonction positionnel', 'Je lance read_file("src/renderer.js")', 'read_file', { path: 'src/renderer.js' });
  exp('appel fonction JSON', 'read_file({"path":"src/renderer.js","start_line":5})', 'read_file', { path: 'src/renderer.js' });
  exp('ligne', 'read_file src/renderer.js', 'read_file', { path: 'src/renderer.js' });
  exp('ligne avec emoji/outil:', '🔧 outil : read_file src/renderer.js', 'read_file', { path: 'src/renderer.js' });
  exp('ligne path=', 'read_file path=src/renderer.js', 'read_file', { path: 'src/renderer.js' });
  exp('run_command ligne', 'run_command npm test', 'run_command', { command: 'npm test' });
  exp('search appel', 'search(pattern="TODO")', 'search', { pattern: 'TODO' });
  ok(parse('J’attends le résultat de read_file pour continuer.') === null, 'prose « j’attends le résultat » : pas d’appel');
  ok(parse('Bilan : j’ai utilisé\nread_file src/x.js puis npm test', false) === null, 'mode non-loose (après outils) : texte libre ignoré');
  ok(parse('Bilan : ok\nread_file src/x.js puis la suite', 'only') === null && parse('Ok.\nread_file src/x.js', 'only').tool === 'read_file', 'après un outil : appel accepté seulement en fin de réponse');
  ok(parse('Voici :\n```js\nconsole.log(1)\n```') === null, 'bloc de code ordinaire ignoré');
  console.log('\n[L2] Scénario signalé : refus « j’attends le résultat » sans appel');
  let { root, T } = mkTools();
  let a = await setup(['J’attends le résultat de read_file avant de continuer.'], T);
  a.$('input').value = 'Ouvre tout de suite src/renderer.js avec read_file, sans rien expliquer au préalable.'; a.$('send').click(); await until(() => a.turns.length >= 3 && a.$('stop').hidden, 3000); await tick(100);
  ok(a.turns.length === 3 && metas(a).filter(t => /Aucun appel d’outil reconnu/.test(t) && /J’attends le résultat/.test(t)).length === 2, 'rappels affichés avec le début de la réponse brute du modèle (diagnostic)');
  console.log('\n[L3] Le même modèle répond enfin avec une forme alternative → outil exécuté');
  for (const alt of ['read_file(path="src/a.js")', '<read_file><path>src/a.js</path></read_file>', 'read_file src/a.js', '```json\n{"name":"read_file","arguments":{"path":"src/a.js"}}\n```']) {
    ({ root, T } = mkTools()); a = await setup(['J’attends le résultat de read_file.', alt, 'BILAN : le fichier définit add.'], T);
    a.$('input').value = 'Lis src/a.js'; a.$('send').click(); await until(() => /le fichier définit/.test(a.ev('currentChat.messages.at(-1).text')));
    ok(a.turns.length === 3 && /exports\.add/.test(a.turns[2].messages.at(-1).content) && /RÉSULTAT de read_file/.test(a.turns[2].messages.at(-1).content), 'read_file exécuté et résultat renvoyé : ' + alt.slice(0, 40).replace(/\n/g, ' '));
  }
  console.log('\n[L4] Appel direct sans rappel, puis suite (autres outils)');
  ({ root, T } = mkTools()); a = await setup(['<invoke name="list_dir"><parameter name="path">.</parameter></invoke>', 'run_command npm test', 'Bilan.'], T);
  a.$('input').value = 'x'; a.$('send').click(); await until(() => /Bilan/.test(a.ev('currentChat.messages.at(-1).text')));
  ok(a.turns.length >= 3 && !metas(a).some(t => /Aucun appel d’outil reconnu/.test(t)) && /package\.json/.test(a.turns[1].messages.at(-1).content) && /code de sortie : 1/.test(a.turns[2].messages.at(-1).content), 'list_dir XML puis run_command en ligne, sans rappel');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join('|'));
  console.log(`\nAGENT-L: ${pass} OK, ${fail} échec`); process.exit(0);
})();
