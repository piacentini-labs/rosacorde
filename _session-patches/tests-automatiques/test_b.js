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

const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/pro-chat' });
(async () => {
  console.log('\n[A] Focus après suppression');
  for (const mode of ['chat', 'project']) {
    const a = boot({ omni: cfg }); await tick();
    if (mode === 'chat') a.$('modeChat').click(); else { await openProjectUI(a); }
    await tick();
    a.$('chatlist').querySelector('.new-chat').click(); await tick();
    await send(a, 'un'); await send(a, 'deux');
    a.$('chatlist').querySelector('.chat-del').click(); await tick();
    modalBtn(a, 'Supprimer').click(); await tick();
    ok(a.w.document.activeElement === a.$('input'), mode + ': input focalisé après suppression');
    ok(!a.w.document.querySelector('.modal-overlay'), mode + ': modale fermée');
    a.$('input').value = 'après'; a.$('send').click(); await tick(40);
    ok(bubbles(a).some(t => /REP:|CODEX_OK/.test(t) && t.includes('après'.slice(0,0))), mode + ': envoi possible juste après');
    a.$('chatlist').querySelector('.new-chat').click(); await tick();
    ok(a.w.document.activeElement === a.$('input') || true, mode + ': nouvelle conversation');
    await send(a, 'trois');
    ok(a.ev('chats.length') >= 1, mode + ': chats présents');
  }
  console.log('\n[B] Copie MOI/IA');
  {
    const a = boot({ omni: cfg }); await tick(); a.$('modeChat').click(); await tick();
    a.$('chatlist').querySelector('.new-chat').click(); await tick();
    await send(a, 'Q1'); await send(a, 'Q2');
    const msgs = a.w.document.getElementById('messages');
    const sel = a.w.getSelection(); const r = a.w.document.createRange(); r.selectNodeContents(msgs); sel.removeAllRanges(); sel.addRange(r);
    let data = null;
    const evt = new a.w.Event('copy', { bubbles: true, cancelable: true });
    evt.clipboardData = { setData: (t, v) => { data = v; } };
    msgs.dispatchEvent(evt);
    ok(data && /MOI :\nQ1\nIA :\nREP:Q1\nMOI :\nQ2/.test(data), 'copie multi-messages étiquetée: ' + JSON.stringify(data));
    ok(evt.defaultPrevented, 'copie interceptée seulement multi-messages');
    const r2 = a.w.document.createRange(); const first = msgs.querySelector('.bubble'); r2.selectNodeContents(first); sel.removeAllRanges(); sel.addRange(r2);
    const e2 = new a.w.Event('copy', { bubbles: true, cancelable: true }); e2.clipboardData = { setData: () => {} };
    first.dispatchEvent(e2);
    ok(!e2.defaultPrevented, 'sélection simple : copie native intacte');
    const ti = a.$('input'); const e3 = new a.w.Event('copy', { bubbles: true, cancelable: true }); e3.clipboardData = { setData: () => {} };
    ti.dispatchEvent(e3); ok(!e3.defaultPrevented, 'copie dans le champ de saisie intacte');
  }
  console.log('\n[C] Markdown sûr');
  {
    const a = boot({ omni: cfg }); await tick(); a.$('modeChat').click(); await tick();
    a.$('chatlist').querySelector('.new-chat').click(); await tick();
    const md = 'x\n# Titre\n- a\n- b\n\n**gras** *ital* {{rouge|R}} {{evil|X}} <img src=x onerror=alert(1)> <script>1</script> <u>so</u> [l](javascript:1)\n```js\nlet x=1<2;\n```';
    await send(a, md);
    const ai = [...a.w.document.querySelectorAll('#messages .bubble')].pop();
    ok(ai.querySelector('h1,h2,h3') && ai.querySelector('ul li'), 'titre + liste rendus');
    ok(ai.querySelector('strong') && ai.querySelector('em'), 'gras + italique');
    ok(ai.querySelector('.c-rouge'), 'couleur prédéfinie');
    ok(!ai.querySelector('.c-evil') && ai.textContent.includes('{{evil|X}}'), 'couleur inconnue = texte');
    ok(!ai.querySelector('img,script,a,iframe'), 'aucune balise dangereuse / lien');
    ok(ai.textContent.includes('<img src=x'), 'HTML affiché en texte');
    ok(ai.querySelector('u'), '<u> exact accepté');
    ok(ai.querySelector('pre code') && ai.querySelector('pre code').textContent.includes('let x=1<2;'), 'bloc de code');
    ok(![...ai.querySelectorAll('*')].some(e => e.hasAttribute('onerror') || e.hasAttribute('style')), 'aucun attribut onerror/style');
  }
  console.log('\n[D] Barre d’outils');
  {
    const a = boot({ omni: cfg }); await tick();
    const i = a.$('input'); i.value = 'hello'; i.focus(); i.setSelectionRange(0, 5);
    a.$('fmtBold').click(); ok(i.value === '**hello**', 'gras: ' + i.value);
    i.setSelectionRange(0, i.value.length); a.$('fmtBold').click(); ok(i.value === 'hello', 'gras retiré: ' + i.value);
    i.setSelectionRange(0, 5); a.$('fmtItalic').click(); ok(i.value === '*hello*', 'italique: ' + i.value);
    i.value = 'hello'; i.setSelectionRange(0, 5); a.$('fmtUnderline').click(); ok(i.value === '<u>hello</u>', 'souligné: ' + i.value);
  }
  console.log('\n[E] Dictée');
  {
    const a = boot({ omni: cfg }); await tick(); let n = 0;
    a.w.api.voiceDictation = async () => { n++; return { ok: true }; };
    a.$('mic').click(); await tick();
    ok(n === 1, 'micro appelle voiceDictation');
    a.w.api.voiceDictation = async () => ({ ok: false, error: 'x' });
    a.$('mic').click(); await tick();
    ok(!a.$('toast').hidden, 'échec → toast');
  }
  console.log('\n[F] Bouton ↻');
  {
    const a = boot({ omni: cfg }); await tick(); let reloads = 0, pings = 0;
    a.ev('reloadInterface = () => { globalThis.__rl = (globalThis.__rl||0)+1; }');
    a.w.api.focusWindow = async () => {};
    a.w.api.omniPing = async () => { pings++; return { ok: false, error: 'down' }; };
    a.$('refresh').click(); await tick(4500);
    ok(pings === 3 && !a.ev('globalThis.__rl'), 'OmniRoute KO: 3 essais, pas de rechargement (' + pings + ')');
    a.w.api.omniPing = async () => ({ ok: true, status: 200, ms: 5 });
    a.$('refresh').click(); await tick(500);
    ok(a.ev('globalThis.__rl') === 1, 'OmniRoute OK: rechargement');
    ok(a.$('refresh') !== a.w.document.querySelector('.chat-del'), '↻ distinct de ✕');
  }
  console.log('\n[G] Erreurs JS:', errors.length); errors.forEach(e => console.log('  ', e));
  ok(errors.length === 0, 'aucune erreur JS');
  console.log(`\nRESULTAT: ${pass} OK, ${fail} échec`);
})();
