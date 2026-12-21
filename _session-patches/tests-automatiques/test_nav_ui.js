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
const cfg2_unused = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' });
const navItems = a => [...a.w.document.querySelectorAll('#nav .item')].map(d => d.textContent);
const clickNav = (a, t) => [...a.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
(async () => {
  console.log('\n[U1] Navigation / racine dans l’interface');
  const a = boot({ omni: JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' }) }); await tick(60);
  const sets = []; const orig = a.w.api.setWorkspace; a.w.api.setWorkspace = async rel => { sets.push(rel); return orig(rel); };
  ok(navItems(a).some(t => t.includes('02-LOGICIELS')) && a.$('navBack').disabled && a.$('workHere').disabled, 'départ : espaces listés, Retour et Travailler ici inactifs au sommet');
  ok(/Aucune racine/.test(a.$('workspaceBadge').textContent) && a.$('rootName').textContent === 'Aucune', 'aucune racine au départ, clairement affiché');
  clickNav(a, '02-LOGICIELS'); await tick(40);
  ok(a.$('navTitle').textContent === '📁 02-LOGICIELS' && !a.$('navBack').disabled && !a.$('workHere').disabled, 'TEST A : dans 02-LOGICIELS, ← Retour et Travailler ici actifs');
  ok(sets.length === 0, 'entrer dans un dossier n’appelle pas setWorkspace');
  a.$('workHere').click(); await tick(40);
  ok(sets.join() === '02-LOGICIELS' && a.$('rootName').textContent === '02-LOGICIELS' && /Racine de travail : C:\\P\\02-LOGICIELS/.test(a.$('workspaceBadge').textContent), 'TEST B : racine = 02-LOGICIELS affichée (panneau + bannière)');
  ok(a.$('workHere').disabled && /Racine de travail actuelle/.test(a.$('workHere').textContent), 'bouton indique la racine actuelle');
  a.$('input').value = 'Bonjour'; a.$('mode').value = 'omni'; a.$('send').click(); await tick(60);
  ok(a.calls.omni.length === 1 && /C:\\P\\02-LOGICIELS/.test(a.calls.omni[0].body.messages[0].content), 'TEST C (simulé) : prompt envoyé avec la racine 02-LOGICIELS');
  clickNav(a, 'proj'); await tick(40);
  ok(a.$('rootName').textContent === '02-LOGICIELS' && /affichage : 02-LOGICIELS\\proj/.test(a.$('workspaceBadge').textContent), 'TEST D : entrer dans proj ne change pas la racine (affichage distinct)');
  a.$('workHere').click(); await tick(40);
  ok(a.$('rootName').textContent === 'proj' && sets.length === 2, 'TEST E : racine = proj');
  a.$('navBack').click(); await tick(40);
  ok(a.$('navTitle').textContent === '📁 02-LOGICIELS' && sets.length === 2, 'TEST F : ← Retour vers 02-LOGICIELS sans appel setWorkspace');
  ok(a.$('rootName').textContent === 'proj' && /Racine de travail : C:\\P\\02-LOGICIELS\\proj/.test(a.$('workspaceBadge').textContent) && [...a.w.document.querySelectorAll('#nav .item.isroot')].length === 1, 'TEST G : racine toujours proj, marquée 🛡️ dans la liste');
  a.$('workHere').click(); await tick(40);
  ok(a.$('rootName').textContent === '02-LOGICIELS', 'TEST H : racine changée explicitement vers 02-LOGICIELS');
  a.$('navBack').click(); await tick(40);
  ok(a.$('navBack').disabled && a.$('rootName').textContent === '02-LOGICIELS', 'retour au sommet : racine inchangée');
  console.log('\n[U2] Fichiers hors racine');
  clickNav(a, '02-LOGICIELS'); await tick(30); clickNav(a, 'proj'); await tick(30);
  let read = 0; a.w.api.read = async r => { read++; return 'CONTENU ' + r; };
  clickNav(a, 'a.js'); await tick(30);
  ok(read === 1 && bubbles(a).at(-1).includes('CONTENU proj\\a.js'), 'fichier dans la racine : aperçu (chemin relatif à la racine)');
  console.log('\n[U3] Diagnostic OmniRoute (panneau séparé)');
  a.w.api.omniTest = async c => ({ ok: true, status: 200, ms: 321, requested: c.model, headers: { 'x-omniroute-model': 'luna' }, data: { model: 'cx/gpt-5.6-luna', usage: { prompt_tokens: 12, completion_tokens: 1, total_tokens: 13 }, choices: [{ message: { content: 'OK' } }] }, raw: '' });
  a.$('testOmni').click(); await tick(40);
  ok(/Connexion OK \(HTTP 200, 321 ms\) — modèle retourné : cx\/gpt-5.6-luna/.test(a.$('setstatus').textContent) && a.$('setstatus').textContent.length < 160, 'statut court (plus de gros JSON dans la zone principale)');
  a.$('diag').click(); await tick(20);
  const box = a.w.document.querySelector('.modal-box.wide');
  ok(box && /HTTP 200/.test(box.textContent) && /auto\/best-coding/.test(box.textContent) && /cx\/gpt-5.6-luna/.test(box.textContent) && /entrée 12 · sortie 1 · total 13/.test(box.textContent) && box.querySelector('pre.diag-raw').textContent.includes('"total_tokens": 13'), 'panneau : statut, modèle demandé/retourné, tokens, JSON brut');
  a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape' })); await tick(10);
  ok(!a.w.document.querySelector('.modal-overlay'), 'Échap ferme le panneau');
  console.log('\n[U4] Modèle réellement utilisé (streaming, sans deviner)');
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  for (const [ret, exp] of [['cx/gpt-5.6-luna', /modèle réel : cx\/gpt-5.6-luna/], ['auto/best-coding', /non exposé : OmniRoute renvoie la stratégie/], [null, /non exposé par OmniRoute/]]) {
    a.w.api.omniChatStream = async (c, body, id) => { a.cb({ id, delta: 'R' }); a.cb({ id, meta: { requested: body.model, model: ret, models: ret ? [ret] : [], usage: null, headers: {}, status: 200 } }); return 'R'; };
    a.$('input').value = 'x'; a.$('send').click(); await tick(60);
    ok(exp.test(a.$('status').textContent), 'barre d’état : ' + a.$('status').textContent);
  }
  ok(!bubbles(a).some(t => /undefined/.test(t)), 'aucun « undefined » injecté par les métadonnées');
  console.log('\n[U5] Rechargement ↻ : racine restaurée depuis le processus principal');
  const b = boot({ omni: JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' }) }); b.w.api.getWorkspace = async () => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', rel: '02-LOGICIELS\\proj' });
  // getWorkspace est lu au démarrage : on relance init
  await tick(60); b.w.sessionStorage.clear(); await b.ev('init()'); await tick(60);
  ok(b.$('rootName').textContent === 'proj' && b.$('navTitle').textContent === '📁 proj', 'racine et navigation restaurées');
  console.log('\n[U7] Tout l’ordinateur (21/10/2026) : « Parcourir… », retour par le dossier parent, vue « Ce PC »');
  { const c = boot({ omni: JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' }) }); await tick(60);
    const U = 'C:\\Users\\X', P = U + '\\Pictures', sets2 = [];
    const dirInfo = (rel, name, parent) => ({ rel, name, abs: rel, top: false, pc: false, parent, entries: [], more: 0 });
    const base = c.w.api.navList;
    c.w.api.navList = async rel => rel === '::pc' ? { rel: '::pc', name: 'Ce PC', abs: '', top: false, pc: true, parent: '.', entries: [{ name: 'Disque C:\\', type: 'dir', rel: 'C:\\', extra: true }], more: 0 }
      : rel === P ? dirInfo(P, 'Pictures', U) : rel === U ? dirInfo(U, 'X', 'C:\\') : rel === 'C:\\' ? dirInfo('C:\\', 'C:\\', '::pc') : base(rel);
    c.w.api.setWorkspace = async rel => { sets2.push(rel); return { name: 'Pictures', active: rel, rel, category: rel }; };
    c.w.api.navBrowse = async () => ({ ok: true, abs: P });
    ok(!!c.$('navBrowse'), 'bouton « Parcourir… » présent');
    c.$('navBrowse').click(); await tick(40);
    ok(c.$('navTitle').textContent === '📁 Pictures' && !c.$('workHere').disabled, 'dossier choisi (Images) ouvert dans la navigation, « Travailler ici » actif');
    c.$('workHere').click(); await tick(40);
    ok(sets2.join() === P && c.$('rootName').textContent === 'Pictures' && /Racine de travail : C:\\Users\\X\\Pictures/.test(c.$('workspaceBadge').textContent), 'racine = dossier hors Projets, envoyée par chemin absolu');
    c.$('navBack').click(); await tick(30); ok(c.$('navTitle').textContent === '📁 X', '← Retour : dossier parent hors Projets');
    c.$('navBack').click(); await tick(30); c.$('navBack').click(); await tick(30);
    ok(c.$('navTitle').textContent === '📁 Ce PC' && c.$('workHere').disabled && !c.$('navBack').disabled, 'au sommet d’un disque : vue « Ce PC » (pas de racine possible, Retour actif)');
    c.$('navBack').click(); await tick(30); ok(c.$('navBack').disabled && c.$('navTitle').textContent === '📁 Projets', '← Retour depuis « Ce PC » : retour à Projets'); }
  console.log('\n[U6] Erreur IPC lisible');
  ok(a.ev("cleanErr(new Error(\"Error invoking remote method 'agent-tool': Error: Caractères interdits\"))") === 'Caractères interdits', 'préfixe Electron retiré');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log(`\nNAV-UI: ${pass} OK, ${fail} échec`); process.exit(0);
})();
