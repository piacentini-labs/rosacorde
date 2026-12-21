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
  // Tolérant à la mémorisation de la position de navigation (après rechargement, l'app peut déjà être dans le dossier).
  const find = t => [...x.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t));
  if (find('02-LOGICIELS')) { find('02-LOGICIELS').click(); await tick(30); }
  if (find('proj')) { find('proj').click(); await tick(30); }
  x.$('workHere').click(); await tick(40);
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
const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' });
(async () => {
  console.log('\n[R1] Envoi sans racine de travail');
  let a = boot({ omni: cfg }); await tick(60);
  a.$('input').value = 'Bonjour'; a.$('send').click(); await tick(40);
  ok(a.calls.omni.length === 0 && a.calls.codex.length === 0 && a.$('input').value === 'Bonjour' && /Aucune racine/.test(a.$('toast').textContent), 'message conservé + explication (plus d’envoi silencieusement ignoré)');
  console.log('\n[R2] Erreur OmniRoute : historique intact et conversation continuable');
  await openProjectUI(a); a.$('mode').value = 'omni';
  a.$('chatlist').querySelector('.new-chat').click(); await tick();
  await send(a, 'Q1');
  a.w.api.omniChat = async () => { throw new Error("Error invoking remote method 'omni-chat': Error: {\"error\":\"tous les candidats ont échoué\"}"); };
  await send(a, 'Q2');
  ok(/^ERREUR : \{"error":"tous les candidats/.test(bubbles(a).at(-1)), 'erreur affichée lisiblement (sans préfixe IPC) : ' + bubbles(a).at(-1));
  a.w.api.omniChat = async (c, body) => { a.calls.omni.push({ c, body }); return { choices: [{ message: { content: 'REP3' } }] }; };
  await send(a, 'Q3');
  const h = a.calls.omni.at(-1).body.messages.map(m => m.role + ':' + m.content.slice(0, 12));
  ok(h.includes('user:Q1') && h.includes('assistant:REP:Q1') && !h.some(x => /ERREUR/.test(x)) && h.at(-1) === 'user:Q3', 'après erreur : historique propre envoyé ' + JSON.stringify(h.slice(1)));
  console.log('\n[R3] Réponse vide / mal formée');
  a.w.api.omniChat = async () => ({});
  await send(a, 'Q4'); ok(bubbles(a).at(-1) === 'Réponse vide.', 'réponse sans choices → « Réponse vide. »');
  console.log('\n[R4] Rechargement : historique conservé');
  const snap = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); snap[k] = a.w.localStorage.getItem(k); }
  const b = boot(snap); await tick(60); await openProjectUI(b);
  const id = a.ev('currentChat.id');
  b.ev('openChat(' + JSON.stringify(id) + ')'); await tick();
  ok(b.ev('currentChat.messages.length') === a.ev('currentChat.messages.length') && bubbles(b).includes('REP3'), 'conversation relue intégralement après redémarrage (' + b.ev('currentChat.messages.length') + ' messages)');
  console.log('\n[R5] Discussion d’une autre racine');
  b.ev("active = { name: 'autre', active: 'C:\\\\P\\\\02-LOGICIELS\\\\autre', rel: '02-LOGICIELS\\\\autre' }");
  b.ev('openChat(' + JSON.stringify(id) + ')'); await tick();
  ok(/L’agent travaillera dans la racine active actuelle/.test(b.$('toast').textContent), 'avertissement si la discussion vient d’une autre racine');
  console.log('\n[R6] localStorage indisponible');
  const c = boot({ omni: cfg }); await tick(60);
  c.w.Storage.prototype.setItem = function () { throw new Error('QuotaExceeded'); };
  await openProjectUI(c); c.$('chatlist').querySelector('.new-chat').click(); await tick(); await send(c, 'x');
  ok(/Erreur de sauvegarde des conversations/.test(c.$('setstatus').textContent) && bubbles(c).includes('CODEX_OK'), 'quota plein : l’app continue et signale l’échec de sauvegarde');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log(`\nROBUSTESSE: ${pass} OK, ${fail} échec`); process.exit(0);
})();
