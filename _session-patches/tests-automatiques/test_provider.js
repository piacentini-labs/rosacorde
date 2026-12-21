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
  console.log('\n[PV1] OmniRoute injoignable → fournisseur local, relance OmniRoute demandée');
  let disk = {}; let a = await setup(mkTools(), disk); const calls = []; let starts = 0; let n = 0;
  a.w.api.omniStart = async () => { starts++; return { state: 'starting', detail: 'lancement silencieux' }; };
  a.w.api.omniChatStream = async (c, body, id) => {
    calls.push({ base: c.base, key: c.key, model: body.model });
    if (c.base === BASE) throw new Error('fetch failed');
    n++; const txt = n === 1 ? call('list_dir', { path: '.' }) : 'BILAN : terminé sur le fournisseur local.';
    a.cb({ id, meta: { requested: body.model, model: body.model, account: '(sans clé)', provider: 'Ollama local' } }); a.cb({ id, delta: txt }); await tick(3); return txt;
  };
  await run(a, 'Tâche');
  let t = lastTask(disk); const act = actOf(a);
  const omniCalls = calls.filter(x => x.base === BASE).length;
  ok(t.status === 'done' && omniCalls === 2, 'OmniRoute essayé une fois avec ré-essai (2 appels), pas sur chaque modèle de secours : ' + omniCalls);
  ok(calls.some(x => x.base === LOCAL && x.model === 'qwen2.5-coder:7b') && !calls.some(x => x.base === 'https://x.example/v1'), 'bascule vers le fournisseur local (modèle par défaut) ; fournisseur distant sans clé ignoré');
  ok(calls.filter(x => x.base !== BASE).every(x => x.key === ''), 'la clé OmniRoute n’est jamais envoyée à un autre fournisseur');
  ok(act.events.some(e => /Fournisseur « OmniRoute » injoignable/.test(e.t)) && act.events.some(e => /Changement de fournisseur : « OmniRoute » → « Ollama local »/.test(e.t) && /cause : erreur réseau/.test(e.t)), 'raison expliquée : « Fournisseur indisponible — passage au fournisseur suivant »');
  ok(starts === 1 && act.events.some(e => /relance automatique d’OmniRoute/.test(e.t)), 'relance automatique d’OmniRoute demandée une seule fois');
  ok(t.currentBase === LOCAL && t.currentProviderLabel === 'Ollama local' && t.providerSwitches === 1, 'fournisseur courant enregistré dans la tâche');
  ok(/fournisseur : Ollama local/.test(act.model || ''), 'interface : fournisseur réellement utilisé affiché');

  console.log('\n[PV2] Reprise : la tâche continue sur le fournisseur où elle était');
  const saved = JSON.parse(JSON.stringify(t)); saved.status = 'running'; saved.goal = 'Suite'; saved.final = '';
  const disk2 = { [saved.id]: saved }; const b = await setup(mkTools(), disk2); const calls2 = [];
  b.w.api.omniChatStream = async (c, body, id) => { calls2.push({ base: c.base, model: body.model, state: (body.messages.find(x => /^ÉTAT DE LA TÂCHE/.test(x.content)) || {}).content || '' }); const txt = 'BILAN : repris.'; b.cb({ id, delta: txt }); await tick(3); return txt; };
  await b.ev('refreshTaskBanner()'); await tick(50);
  b.w.document.querySelector('#taskBanner .task-go').click(); await until(() => b.$('stop').hidden && calls2.length, 8000); await tick(150);
  ok(calls2[0] && calls2[0].base === LOCAL && calls2[0].model === 'qwen2.5-coder:7b', 'premier appel après reprise : même fournisseur et même modèle');
  ok(/MOTEUR ACTUEL/.test(calls2[0].state) && /Ollama local/.test(calls2[0].state) && /ne recommence pas/.test(calls2[0].state), 'le modèle reçoit le moteur actuel et la consigne de continuité');

  console.log('\n[PV3] Changement de compte affiché dans l’activité');
  disk = {}; a = await setup(mkTools(), disk);
  a.w.api.omniChatStream = async (c, body, id) => { a.cb({ id, keySwitch: { from: 'Compte 1', to: 'Compte 2', reason: 'quota atteint', kind: 'quota', provider: 'OmniRoute' } }); a.cb({ id, meta: { requested: body.model, model: 'qwen-x', account: 'Compte 2', provider: 'OmniRoute' } }); const txt = 'BILAN : ok.'; a.cb({ id, delta: txt }); await tick(3); return txt; };
  await run(a);
  const ac3 = actOf(a); t = lastTask(disk);
  ok(ac3.events.some(e => e.t === '🔑 Quota atteint — passage de « Compte 1 » à « Compte 2 » (OmniRoute)'), 'événement « Quota atteint — passage au compte 2 »');
  ok(t.keySwitches === 1 && t.currentAccount === 'Compte 2' && /compte : Compte 2 \(OmniRoute\)/.test(ac3.model), 'compte réellement utilisé enregistré et affiché');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nPROVIDER: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
