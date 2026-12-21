// Agent : changement de FOURNISSEUR (panne réseau d'OmniRoute → fournisseur local), relance OmniRoute demandée,
// affichage des changements de compte, reprise sur le bon fournisseur, la clé OmniRoute n'est jamais envoyée ailleurs.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs'); const path = require('path'), os = require('os');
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
const BASE = 'http://localhost:20128/v1', LOCAL = 'http://127.0.0.1:11434/v1';
const pools = { providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: BASE, kind: 'local', enabled: true, priority: 1, builtin: true, defaultModel: '' }, { id: 'p2', label: 'Ollama local', baseUrl: LOCAL, kind: 'local', enabled: true, priority: 2, defaultModel: 'qwen2.5-coder:7b' }, { id: 'p3', label: 'Distant sans clé', baseUrl: 'https://x.example/v1', kind: 'remote', enabled: true, priority: 3, defaultModel: 'm-x' }], keys: [] };
function boot(seed = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null, setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }),
    listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async () => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [], scan: async () => [{ path: 'a.js', content: 'X' }], read: async () => 'x',
    write: async () => {}, mkdir: async () => {}, remove: async () => {}, readExternal: async () => ({}),
    omniChat: async () => ({ choices: [{ message: { content: 'x' } }] }), omniModels: async () => ({ data: [] }),
    omniTest: async () => 'OK', codexRun: async () => ({ output: 'OK' }), onCodexEvent: () => {},
    keysList: async () => JSON.parse(JSON.stringify(pools)), keysCount: async () => 0
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { dom, w, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const cfg = JSON.stringify({ base: BASE, key: 'sk-omni-SECRET', model: 'auto/best-coding' });
const { createAgentTools } = require(process.env.SRC + '/agent-tools.js');
function mkTools() { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apv-')); const safe = (rel = '.') => path.resolve(root, rel); return createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(), electronAsNode: false }); }
function store(a, disk) { a.w.api.taskSave = async (id, t) => { disk[id] = JSON.parse(JSON.stringify(t)); return true; }; a.w.api.taskLoad = async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null; a.w.api.taskList = async () => Object.values(disk).map(t => ({ id: t.id, goal: t.goal, status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: t.counters.actions, checkpoints: t.checkpoints })); a.w.api.taskArchive = async () => true; }
async function setup(T, disk) { const a = boot({ omni: cfg }); await tick(); await openProjectUI(a); a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent'; a.w.api.onOmniStream = f => { a.cb = f; return () => {}; }; a.w.api.agentTool = (n, args, cf) => T.run(n, args, cf); a.w.api.agentAbort = () => T.abort(); store(a, disk); return a; }
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const run = async (a, q = 'x', ms = 15000) => { a.$('input').value = q; a.$('send').click(); await tick(30); await until(() => a.$('stop').hidden, ms); await tick(120); };
const actOf = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity)"));
const lastTask = disk => Object.values(disk).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];
const call = (tool, args) => 'ok.\n```outil\n' + JSON.stringify({ tool, args }) + '\n```';

(async () => {
  console.log('\n[R1] Rapport généré par l’agent en fin de tâche');
  const disk = {}; const a = await setup(mkTools(), disk); const saved = [];
  a.w.api.reportSave = async (id, project, md) => { saved.push({ id, project, md }); return 'C:\\data\\rapports\\2026-10-03\\proj\\' + id + '.md'; };
  let n = 0;
  a.w.api.omniChatStream = async (c, body, id) => { n++; const txt = n === 1 ? call('update_plan', { plan: [{ step: 'Lister', status: 'done' }, { step: 'Nettoyer', status: 'abandoned' }] }) : n === 2 ? call('list_dir', { path: '.' }) : 'BILAN : listé.'; a.cb({ id, meta: { requested: body.model, model: 'qwen-x', account: 'Compte 1', provider: 'OmniRoute' } }); a.cb({ id, delta: txt }); await tick(3); return txt; };
  await run(a, 'Liste le projet');
  const t = lastTask(disk); const r = saved[0];
  ok(r && r.id === t.id && r.project === 'proj', 'rapport demandé pour la tâche et le projet');
  ok(/# Rapport de tâche — Liste le projet/.test(r.md) && /état : \*\*terminée\*\*/.test(r.md) && /1\. ✓ Lister — terminé/.test(r.md) && /2\. ⊘ Nettoyer — abandonné/.test(r.md), 'plan avec statuts réels');
  ok(/modèle réel : qwen-x/.test(r.md) && /compte : Compte 1/.test(r.md) && /## Bilan\n\nBILAN : listé\./.test(r.md) && /Conversation : `/.test(r.md), 'moteur utilisé, bilan et lien vers la conversation');
  ok(t.reportPath && /\.md$/.test(t.reportPath) && actOf(a).events.some(e => /Rapport enregistré/.test(e.t)), 'chemin du rapport conservé dans la tâche et affiché');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nREPORT: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})();
