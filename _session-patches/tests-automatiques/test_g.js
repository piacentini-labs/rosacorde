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
  const open = async a => { await openProjectUI(a); a.$('chatlist').querySelector('.new-chat').click(); await tick(); };
  console.log('\n[G1] aucun historique');
  let a = boot({ omni: cfg }); await tick(); await open(a);
  await send(a, 'Crée page.html');
  ok(a.calls.codex[0] === 'Crée page.html', 'prompt Codex strictement identique sans historique');
  console.log('\n[G2] Jessie');
  await send(a, 'Je m’appelle Jessie.'); await send(a, 'Quel est mon prénom ?');
  const p = a.calls.codex.at(-1);
  ok(/MOI : Je m’appelle Jessie\.\nIA : CODEX_OK/.test(p) && p.endsWith('DEMANDE ACTUELLE :\nQuel est mon prénom ?'), 'historique + demande actuelle');
  console.log('\n[G3] X / davantage d’exemples');
  await send(a, 'Explique-moi X.'); await send(a, 'Répète cela avec davantage d’exemples.');
  ok(/MOI : Explique-moi X\./.test(a.calls.codex.at(-1)), 'référence à X présente');
  console.log('\n[G4] limites');
  const b = boot({ omni: cfg }); await tick(); await open(b);
  b.w.api.codexRun = async pr => { b.calls.codex.push(pr); return { output: 'R'.repeat(5000) }; };
  for (let i = 0; i < 10; i++) await send(b, 'q' + i + ' ' + 'x'.repeat(50));
  const pl = b.calls.codex.at(-1);
  ok((pl.match(/^(MOI|IA) : /gm) || []).length <= 6, 'max 6 messages d’historique');
  ok(pl.length < 6000 + 500, 'taille bornée (' + pl.length + ' car.)');
  ok(!/\bq0 /.test(pl), 'anciens échanges exclus');
  console.log('\n[G5] séparation des conversations + erreurs');
  b.$('chatlist').querySelector('.new-chat').click(); await tick(); await send(b, 'nouveau sujet');
  ok(b.calls.codex.at(-1) === 'nouveau sujet', 'nouvelle conversation : pas d’historique de l’autre');
  const c = boot({ omni: cfg }); await tick(); await open(c);
  c.w.api.codexRun = async pr => { c.calls.codex.push(pr); if (c.calls.codex.length === 1) throw Error('délai dépassé'); return { output: 'OK2' }; };
  await send(c, 'un'); await send(c, 'deux');
  ok(!/ERREUR|délai dépassé/.test(c.calls.codex[1]) && c.calls.codex[1].endsWith('DEMANDE ACTUELLE :\ndeux'), 'ERREUR Codex exclue de l’historique');
  console.log('\n[G6] OmniRoute inchangé');
  const d = boot({ omni: cfg }); await tick(); await open(d); d.$('mode').value = 'omni';
  d.w.api.onOmniStream = () => () => {}; d.w.api.omniChatStream = async (c2, body) => { d.calls.omni.push(body); return 'R'; };
  // Le routage (plan d'instances, catalogue) est asynchrone : on attend que la 1re réponse soit RÉELLEMENT enregistrée avant le 2e envoi
  // (avant : 40 ms fixes → « Réflexion… » encore en place, donc exclu de l'historique ; défaut de synchronisation du test, pas du produit).
  await send(d, 'a'); for (let k = 0; k < 100 && d.ev('currentChat.messages.at(-1).text') !== 'R'; k++) await new Promise(r => setTimeout(r, 20));
  await send(d, 'b'); for (let k = 0; k < 100 && d.calls.omni.length < 2; k++) await new Promise(r => setTimeout(r, 20));
  ok(d.calls.codex.length === 0 && d.calls.omni[1].messages.length === 4 && !JSON.stringify(d.calls.omni[1]).includes('DEMANDE ACTUELLE'), 'OmniRoute : pas de bloc Codex, historique standard');
  ok(errors.length === 0, 'aucune erreur JS');
  console.log(`\nRES: ${pass} OK, ${fail} échec`);
})();
