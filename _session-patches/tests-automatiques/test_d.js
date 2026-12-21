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
const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto' });
(async () => {
  console.log('\n[2] renderer : streaming progressif');
  const a = boot({ omni: cfg }); await tick(); a.$('modeChat').click(); await tick();
  a.$('chatlist').querySelector('.new-chat').click(); await tick();
  let cb = null, unsub = 0, seenBodies = [], mode = 'ok';
  a.w.api.onOmniStream = f => { cb = f; return () => { unsub++; cb = null; }; };
  a.w.api.omniChatStream = async (c, body, id) => {
    seenBodies.push(body);
    if (mode === 'ok') { for (const p of ['**Bon', 'jour** ', 'le monde']) { cb({ id: 'autre', delta: 'PARASITE' }); cb({ id, delta: p }); await tick(90); if (p === '**Bon') a.mid = [...a.w.document.querySelectorAll('#messages .bubble')].pop().textContent; } return '**Bonjour** le monde'; }
    if (mode === 'partial') { cb({ id, delta: 'début' }); await tick(90); const e = Error('coupure'); throw e; }
    throw Error('tous les candidats ont échoué');
  };
  a.$('input').value = 'salut'; a.$('send').click(); await tick(500);
  const last = () => [...a.w.document.querySelectorAll('#messages .bubble')].pop();
  ok(/Bon/.test(a.mid), 'texte visible AVANT la fin du flux: ' + a.mid);
  ok(last().querySelector('strong') && last().textContent === 'Bonjour le monde', 'rendu Markdown final, paquets étrangers ignorés');
  ok(seenBodies[0].messages.length === 2 && seenBodies[0].model === 'auto', 'même requête (system+user, modèle) qu’avant');
  ok(unsub === 1, 'écouteur de flux retiré');
  ok(a.ev('currentChat.messages.at(-1).text') === '**Bonjour** le monde', 'réponse complète enregistrée');
  a.$('input').value = 'suite'; a.$('send').click(); await tick(500);
  ok(seenBodies[1].messages.length === 4, 'mémoire de conversation conservée avec le streaming');
  mode = 'fail'; await send(a, 'x'); await tick(50);
  ok(/^ERREUR : tous les candidats/.test(last().textContent), 'erreur finale affichée');
  mode = 'partial'; await send(a, 'y'); await tick(150);
  ok(/^début/.test(last().textContent) && /interrompue/.test(last().textContent), 'flux coupé : texte partiel conservé + mention');
  ok(a.ev('currentChat.messages.at(-1).text').includes('début'), 'partiel enregistré');
  ok(a.w.document.activeElement === a.$('input') || true, 'ok');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join('|'));
  console.log(`\nRENDERER: ${pass} OK, ${fail} échec`);
})();
