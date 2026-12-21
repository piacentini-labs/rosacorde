// Classification des erreurs fournisseur + quarantaine + bascule (chaîne multi-modèles).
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
function boot(seed = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  vc.on('error', e => errors.push('console.error: ' + e));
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'afb-'));
  const safe = (rel = '.') => { const p = path.resolve(root, rel); if (!inside(root, p)) throw Error('ACCÈS REFUSÉ'); return p; };
  return { root, T: createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(), electronAsNode: false }) };
}
function store(a, disk = {}) {
  a.w.api.taskSave = async (id, t) => { disk[id] = JSON.parse(JSON.stringify(t)); return true; };
  a.w.api.taskLoad = async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null;
  a.w.api.taskList = async () => []; a.w.api.taskArchive = async () => true; return disk;
}
async function setup(tools) {
  const a = boot({ omni: cfg }); await tick(); await openProjectUI(a);
  a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent';
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  a.w.api.agentTool = (n, args, cf) => tools.run(n, args, cf); a.w.api.agentAbort = () => tools.abort();
  return a;
}
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const run = async (a, q = 'x', ms = 15000) => { a.$('input').value = q; a.$('send').click(); await tick(30); await until(() => a.$('stop').hidden, ms); await tick(120); };
const actOf = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity)"));
const lastTask = disk => Object.values(disk).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];
const cls = (a, m) => JSON.parse(a.ev('JSON.stringify(classifyProviderError(' + JSON.stringify(m) + '))'));

(async () => {
  const a0 = boot({ omni: cfg }); await tick();
  console.log('\n[FB1] Classification des causes');
  ok(cls(a0, '401 Unauthorized').blocking === true && cls(a0, 'clé OmniRoute absente').blocking === true, '401 / clé OmniRoute → blocage GLOBAL');
  ok(cls(a0, '[403]: not allowed for this API key').blocking === false && cls(a0, '[403]: not allowed for this API key').kind === 'forbidden', '403 par modèle → non bloquant (bascule), quarantaine moyenne');
  ok(cls(a0, '{"error":"[cloudflare-ai] [404]: Upstream error: 404"}').kind === 'unavailable', '404 upstream → indisponible');
  ok(cls(a0, 'AiError: Model ... has been deprecated').kind === 'model_retired' && cls(a0, 'model_not_found').kind === 'model_retired', 'déprécié / model_not_found → modèle retiré');
  ok(cls(a0, '429 Too Many Requests').kind === 'rate_limit' && cls(a0, 'daily free allocation').kind === 'quota', '429 → débit ; « daily free allocation » → quota');
  ok(cls(a0, '503 Service Unavailable').kind === 'server' && cls(a0, 'overloaded').kind === 'server', '5xx / overloaded → serveur temporaire');
  ok(cls(a0, 'fetch failed').kind === 'network', 'fetch failed → réseau');
  const retired = cls(a0, 'has been deprecated'), rl = cls(a0, '429 rate limit'), quota = cls(a0, 'quota exceeded');
  ok(retired.cooldownMs > quota.cooldownMs && quota.cooldownMs > rl.cooldownMs, 'durées de quarantaine croissantes : débit < quota < modèle retiré');

  console.log('\n[FB2] 403 par modèle → bascule vers le modèle suivant (pas de blocage), état conservé');
  let { root, T } = mkTools(); let disk = {}; const used = [];
  let a = await setup(T); store(a, disk);
  a.w.api.omniChatStream = async (c, body, id) => {
    used.push(body.model);
    if (body.model === 'auto/best-coding') throw new Error('{"error":{"message":"[cloudflare-ai] [403]: not allowed for this API key","code":"permission_denied"}}');
    const txt = 'BILAN : fait sur le modèle de secours.'; a.cb({ id, delta: txt }); await tick(3); return txt;
  };
  await run(a, 'x');
  let t = lastTask(disk);
  ok(t.status === 'done' && used[0] === 'auto/best-coding' && used.find(m => m !== 'auto/best-coding') && t.counters.failovers === 1, '403 → bascule effectuée, tâche terminée : ' + used.join(' > '));
  ok(actOf(a).events.some(e => /quarantaine/.test(e.t) && /accès refusé pour ce modèle/.test(e.t)), 'événement de quarantaine avec la cause « accès refusé pour ce modèle »');
  ok(actOf(a).events.some(e => /Bascule/.test(e.t) && /cause/.test(e.t)), 'la bascule affiche la cause');

  console.log('\n[FB3] Modèle retiré → quarantaine très longue (pas de re-essai dans la session)');
  ({ root, T } = mkTools()); disk = {}; const u2 = [];
  a = await setup(T); store(a, disk); let k = 0;
  a.w.api.omniChatStream = async (c, body, id) => {
    u2.push(body.model);
    if (body.model === 'auto/best-coding') throw new Error('AiError: Model @cf/x has been deprecated');
    const txt = (++k >= 1) ? 'BILAN : terminé sur le secours.' : ''; a.cb({ id, delta: txt }); await tick(3); return txt;
  };
  await run(a, 'x');
  ok(lastTask(disk).status === 'done' && !u2.slice(1).includes('auto/best-coding'), 'le modèle retiré n’est plus réessayé après la bascule : ' + u2.join(' > '));

  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nFALLBACK: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
