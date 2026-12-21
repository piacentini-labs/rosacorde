// Agent : fenêtre de permission de dossier (3 choix) — et (base) changement de FOURNISSEUR (panne réseau d'OmniRoute → fournisseur local), relance OmniRoute demandée,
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

const permMock = a => {
  a.grants = []; a.revoked = []; a.toolCalls = 0;
  a.w.api.permGrant = async (dir, scope, tid) => { a.grants.push({ dir, scope, tid }); return a.grants; };
  a.w.api.permRevokeTask = async tid => { a.revoked.push(tid); return 1; };
  a.w.api.agentTool = async (name, args) => { a.toolCalls++; if (String(args.path || '').startsWith('C:\\Ext') && !a.grants.length) throw new Error("Error invoking remote method 'agent-tool': Error: ACCÈS REFUSÉ : chemin hors de la racine active. [PERMISSION_REQUISE:C:\\Ext]"); return 'CONTENU EXTERNE'; };
};
const clickBtn = (a, label) => { const b = [...a.w.document.querySelectorAll('.modal-actions button')].find(x => x.textContent === label); if (b) b.click(); return !!b; };
(async () => {
  console.log('\n[PU1] « Autoriser tout pour cette tâche »');
  let disk = {}; let a = await setup(mkTools(), disk); permMock(a); let n = 0;
  a.w.api.omniChatStream = async (c, body, id) => { n++; const txt = n === 1 ? call('read_file', { path: 'C:\\Ext\\notes.txt' }) : n === 2 ? call('read_file', { path: 'C:\\Ext\\autre.txt' }) : 'BILAN : lu et vérifié.'; a.cb({ id, delta: txt }); await tick(3); return txt; };
  a.$('input').value = 'Lis C:\\Ext'; a.$('send').click();
  await until(() => a.w.document.querySelector('.perm-box'), 6000);
  const box = a.w.document.querySelector('.perm-box');
  ok(box && /C:\\Ext/.test(box.textContent) && ['Refuser', 'Autoriser cette opération', 'Autoriser tout pour cette tâche'].every(l => [...box.querySelectorAll('button')].some(b => b.textContent === l)), 'fenêtre claire : dossier, opération, 3 choix');
  clickBtn(a, 'Autoriser tout pour cette tâche');
  await until(() => a.$('stop').hidden, 8000); await tick(120);
  let t = lastTask(disk); const act = actOf(a);
  ok(a.grants.length === 1 && a.grants[0].scope === 'task' && a.grants[0].tid === t.id && a.toolCalls === 3, 'autorisation « tâche » transmise, opération rejouée, 2e lecture sans nouvelle demande');
  ok(t.permissions && t.permissions[0] === 'C:\\Ext' && act.events.some(e => /Accès autorisé \(pour toute la tâche\)/.test(e.t)), 'autorisation mémorisée dans la tâche et journalisée');
  ok(t.status === 'done' && a.revoked[0] === t.id, 'fin de tâche : autorisations de la tâche retirées');

  console.log('\n[PU2] « Refuser »');
  disk = {}; a = await setup(mkTools(), disk); permMock(a); n = 0; let seen = '';
  a.w.api.omniChatStream = async (c, body, id) => { n++; if (n === 2) seen = body.messages.at(-1).content; const txt = n === 1 ? call('read_file', { path: 'C:\\Ext\\notes.txt' }) : 'BILAN : je reste dans la racine.'; a.cb({ id, delta: txt }); await tick(3); return txt; };
  a.$('input').value = 'x'; a.$('send').click();
  await until(() => a.w.document.querySelector('.perm-box'), 6000); clickBtn(a, 'Refuser');
  await until(() => a.$('stop').hidden, 8000); await tick(120);
  ok(a.grants.length === 0 && /REFUSÉ par l’utilisateur : accès au dossier « C:\\Ext »/.test(seen) && lastTask(disk).status === 'done', 'refus transmis au modèle, aucune autorisation, la tâche continue');

  console.log('\n[PU3] Reprise : autorisations de la tâche rétablies sans redemander');
  const saved = JSON.parse(JSON.stringify(lastTask(disk))); saved.status = 'running'; saved.permissions = ['C:\\Ext'];
  const disk2 = { [saved.id]: saved }; const b = await setup(mkTools(), disk2); permMock(b); let m2 = 0;
  b.w.api.omniChatStream = async (c, body, id) => { m2++; const txt = m2 === 1 ? call('read_file', { path: 'C:\\Ext\\notes.txt' }) : 'BILAN : ok.'; b.cb({ id, delta: txt }); await tick(3); return txt; };
  await b.ev('refreshTaskBanner()'); await tick(50);
  b.w.document.querySelector('#taskBanner .task-go').click(); await until(() => b.$('stop').hidden && m2 >= 2, 8000); await tick(150);
  ok(b.grants[0] && b.grants[0].scope === 'task' && !b.w.document.querySelector('.perm-box') && b.toolCalls === 1, 'autorisation rétablie à la reprise, aucune fenêtre redemandée');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nPERM-UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
