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

const cfg0 = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/pro-chat' });
(async () => {
  console.log('\n[W] Avertissement racine large');
  const a = boot({}); await tick(60);
  const sets = [];
  a.w.api.navList = async rel => rel === '.' ? { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 }
    : rel === '02-LOGICIELS' ? { rel, name: rel, abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'A', type: 'dir', rel: rel + '\\A' }, { name: 'B', type: 'dir', rel: rel + '\\B' }], more: 0 }
    : { rel, name: 'A', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'x.js', type: 'file', rel: rel + '\\x.js' }], more: 0 };
  a.w.api.setWorkspace = async rel => { sets.push(rel); return { name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel }; };
  await a.ev('navTo("02-LOGICIELS")'); await tick(30);
  a.$('workHere').click(); await tick(30);
  ok(/contient 2 dossiers/.test(a.w.document.querySelector('.modal-box')?.textContent || '') && sets.length === 0, 'avertissement affiché avant de changer la racine');
  modalBtn(a, 'Annuler').click(); await tick(30);
  ok(sets.length === 0 && a.$('rootName').textContent === 'Aucune', 'Annuler : racine inchangée');
  a.$('workHere').click(); await tick(30); modalBtn(a, 'Travailler ici').click(); await tick(40);
  ok(sets.join() === '02-LOGICIELS' && a.$('rootName').textContent === '02-LOGICIELS', 'Travailler ici : racine large acceptée (non bloquant)');
  await a.ev('navTo("02-LOGICIELS\\\\A")'); await tick(30); a.$('workHere').click(); await tick(40);
  ok(!a.w.document.querySelector('.modal-overlay') && a.$('rootName').textContent === 'A', 'dossier projet simple : pas d’avertissement');
  ok(errors.length === 0, 'aucune erreur JS');
  console.log(`\nAVERTISSEMENT: ${pass} OK, ${fail} échec`); process.exit(0);
})();
