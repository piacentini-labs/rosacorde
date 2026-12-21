// Maintenance autonome : une tâche « TÂCHE DE MAINTENANCE <id> » confiée à l’agent est RETESTÉE automatiquement à la fin
// (diagnostic → tâche → agent → correction → retest → rapport). Le test fait foi, pas le bilan de l’agent.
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
  for (const [label, okRes] of [['réussi', true], ['échoué', false]]) {
    console.log('\n[MA-' + (okRes ? 'OK' : 'KO') + '] Retest automatique ' + label);
    const disk = {}; const a = await setup(mkTools(), disk); const re = [];
    a.w.api.reportSave = async (id) => 'C:\\data\\rapports\\' + id + '.md';
    a.w.api.maintenanceRetest = async id => { re.push(id); return { task: { id }, result: okRes ? { ok: true, pass: 12, fail: 0, failed: [] } : { ok: false, pass: 10, fail: 2, failed: ['X'] } }; };
    let n = 0;
    a.w.api.omniChatStream = async (c, body, id) => { n++; const txt = n === 1 ? call('list_dir', { path: '.' }) : 'BILAN : corrigé.'; a.cb({ id, meta: { requested: body.model, model: 'qwen-x', account: 'Compte 1', provider: 'OmniRoute' } }); a.cb({ id, delta: txt }); await tick(5); a.cb({ id, done: true }); return { ok: true }; };
    await run(a, 'TÂCHE DE MAINTENANCE m-2026-0001 — régression.\nLe test « test_x.js » échoue.');
    const t = lastTask(disk), ev = actOf(a).events.map(e => e.t).join('\n');
    ok(re.length === 1 && re[0] === 'm-2026-0001', 'fin de tâche : retest lancé automatiquement pour la bonne tâche de maintenance');
    ok(t.maintenanceRetest && t.maintenanceRetest.ok === okRes && t.maintenanceRetest.id === 'm-2026-0001', 'résultat du retest enregistré dans la tâche (checkpoint)');
    ok(okRes ? /Retest automatique : ✅ 12 OK/.test(ev) : /Retest automatique : ❌ 2 échec\(s\).*toujours ouverte/.test(ev), 'résultat affiché dans l’activité de l’agent');
  }
  console.log('\n[MA-NON] Tâche ordinaire : aucun retest');
  { const disk = {}; const a = await setup(mkTools(), disk); const re = [];
    a.w.api.maintenanceRetest = async id => { re.push(id); return { result: { ok: true } }; };
    a.w.api.omniChatStream = async (c, body, id) => { a.cb({ id, delta: 'BILAN : rien.' }); await tick(5); a.cb({ id, done: true }); return { ok: true }; };
    await run(a, 'Explique le projet');
    ok(re.length === 0, 'une tâche qui n’est pas de maintenance ne déclenche pas de retest'); }
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nMAINT-AUTO: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})();
