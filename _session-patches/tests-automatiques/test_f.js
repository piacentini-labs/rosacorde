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
const REP = { 'Je m’appelle Jessie.': 'Enchanté Jessie !', 'Quel est mon prénom ?': 'Ton prénom est Jessie.', 'Explique-moi la photosynthèse.': 'La photosynthèse transforme la lumière en sucre.' };
function wire(a) {
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  a.w.api.omniChatStream = async (c, body, id) => { a.calls.omni.push({ c, body }); const q = body.messages.at(-1).content; const r = REP[q] || 'REP<' + q + '>'; for (const p of r.match(/.{1,6}/g)) { a.cb({ id, delta: p }); await tick(5); } return r; };
}
const roles = b => b.messages.map(m => m.role[0] + ':' + m.content.slice(0, 40));
(async () => {
  for (const mode of ['chat', 'project-omni']) {
    console.log('\n[' + mode + ']');
    const a = boot({ omni: cfg }); wire(a); await tick();
    if (mode === 'chat') a.$('modeChat').click(); else { await openProjectUI(a); a.$('mode').value = 'omni'; }
    await tick(); a.$('chatlist').querySelector('.new-chat').click(); await tick();
    const S=async q=>{await send(a,q);await tick(150)};for (const q of ['Je m’appelle Jessie.', 'Quel est mon prénom ?', 'Répète ta réponse précédente en plus détaillé avec des exemples.']) await S(q);
    const b3 = a.calls.omni[2].body;
    ok(b3.messages.length === 6 || (mode !== 'chat' && b3.messages.length === 6), 'req 3 : system + 4 messages d’historique + question (' + b3.messages.length + ')');
    ok(b3.messages[1].content === 'Je m’appelle Jessie.' && b3.messages[2].content === 'Enchanté Jessie !' && b3.messages[4].content === 'Ton prénom est Jessie.', 'historique exact et ordonné');
    await S('Explique-moi la photosynthèse.'); await S('Répète cela avec une illustration.');
    const b5 = a.calls.omni[4].body; if (mode==='chat') console.log(JSON.stringify(roles(b5))); const c = b5.messages.map(m => m.content);
    ok(b5.messages.length === 10 && c.includes('La photosynthèse transforme la lumière en sucre.') && c.at(-1) === 'Répète cela avec une illustration.', 'référence indirecte : réponse précédente présente (' + b5.messages.length + ' msgs)');
    ok([...a.w.document.querySelectorAll('#messages .bubble')].pop().textContent.startsWith('REP<Répète cela'), 'streaming affiché');
    // envoi rapide sans attendre la fin de la réponse précédente
    a.$('input').value = 'un'; a.$('send').click(); await tick(20); a.$('input').value = 'deux'; a.$('send').click(); await tick(400);
    console.log('   messages envoyés pour "deux":', JSON.stringify(roles(a.calls.omni.at(-1).body).slice(-4)));
  }
  console.log('\n[project-codex]');
  const a = boot({ omni: cfg }); wire(a); await tick();
  await openProjectUI(a);
  a.$('chatlist').querySelector('.new-chat').click(); await tick();
  await send(a, 'Je m’appelle Jessie.'); await send(a, 'Répète cela plus détaillé.');
  console.log('   prompts reçus par Codex:', JSON.stringify(a.calls.codex.map(p => p.slice(0, 60))), ' engine par défaut =', a.$('mode').value);
  console.log(`\nRES: ${pass} OK, ${fail} échec`, errors);
})();
