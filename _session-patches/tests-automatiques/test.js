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

(async () => {
  // ---- données « ancien format » (avant migration)
  const legacy = [
    { id: '1001', root: 'C:\\P\\02-LOGICIELS\\proj', title: 'Ancienne A', messages: [{ role: 'user', text: 'salut A' }, { role: 'assistant', text: 'réponse A' }] },
    { id: '1002', root: 'C:\\P\\02-LOGICIELS\\proj', title: 'Ancienne B', messages: [{ role: 'user', text: 'salut B' }, { role: 'assistant', text: 'ERREUR : ancienne panne' }] }
  ];
  const legacyRaw = JSON.stringify(legacy);

  console.log('\n[1] Migration des conversations existantes');
  let a = boot({ projectChats: legacyRaw, omni: JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/pro-chat' }) });
  await tick();
  ok(a.ev('chats.length') === 2, '2 anciennes conversations conservées');
  ok(a.ev("chats.every(c => c.kind === 'project')"), 'anciennes conversations = kind project');
  ok(a.w.localStorage.getItem('projectChats.backup-avant-v2') === legacyRaw, 'sauvegarde brute identique avant migration');
  ok(a.w.localStorage.getItem('chatsSchema') === '2', 'schéma marqué v2');
  ok(JSON.stringify(items(a)) === JSON.stringify(['Ancienne B', 'Ancienne A']), 'liste Projet affiche les anciennes conversations');
  ok(a.ev("chats[0].messages[0].text") === 'salut A' && a.ev("chats[0].messages.length") === 2, 'messages anciens intacts');

  console.log('\n[2] Mode Conversation sans aucun projet');
  a.$('modeChat').click(); await tick();
  ok(a.w.document.body.classList.contains('chat-mode'), 'body en mode chat');
  ok(items(a).length === 0, 'liste Conversation vide (les anciennes restent côté Projet)');
  ok(a.$('title').textContent === 'Conversation', 'titre = Conversation');
  a.$('chatlist').querySelector('.new-chat').click(); await tick();
  ok(a.ev('currentChat.kind') === 'chat' && a.ev('currentChat.root') === null, 'nouvelle discussion kind=chat sans racine');
  await send(a, 'Bonjour, je m’appelle Olivier');
  await send(a, 'Quel est mon prénom ?');
  const b2 = a.calls.omni[1].body;
  ok(a.calls.omni.length === 2, '2 requêtes OmniRoute');
  ok(b2.messages[0].role === 'system' && !/CONTEXTE|RACINE ACTIVE|CONTENU_PROJET/.test(b2.messages[0].content), 'system = général, sans contexte projet');
  ok(b2.messages.length === 4 && b2.messages[1].content === 'Bonjour, je m’appelle Olivier' && b2.messages[2].content === 'REP:Bonjour, je m’appelle Olivier' && b2.messages[3].content === 'Quel est mon prénom ?', 'la 2e requête contient tout l’historique (user, assistant, user)');
  ok(a.calls.omni[0].body.model === 'auto/pro-chat', 'modèle configuré transmis');
  ok(a.calls.scan === 0 && a.calls.codex.length === 0 && a.calls.write === 0 && a.calls.read === 0 && a.calls.remove === 0, 'aucune analyse/lecture/écriture de fichier ni Codex en mode Conversation');
  ok(bubbles(a).length === 4, '4 bulles affichées');
  a.$('codexTest').click(); a.$('scan').click(); await tick();
  ok(a.calls.codex.length === 0 && a.calls.scan === 0, 'Tester Codex / Analyser bloqués en mode Conversation');
  ok(a.ev("chats.find(c=>c.kind==='chat').messages.length") === 4, 'conversation enregistrée (4 messages)');

  console.log('\n[3] Nouvelle conversation / changement de conversation');
  a.$('chatlist').querySelector('.new-chat').click(); await tick();
  await send(a, 'Deuxième sujet');
  ok(a.ev("chats.filter(c=>c.kind==='chat').length") === 2, '2 conversations Conversation');
  ok(a.calls.omni[2].body.messages.length === 2, 'nouvelle conversation = pas d’historique de l’autre (system + user)');
  const first = a.ev("chats.filter(c=>c.kind==='chat')[0].id");
  a.w.document.querySelectorAll('#chatlist .history-chat')[1].click(); await tick();
  ok(a.ev('currentChat.id') === first && bubbles(a).length === 4, 'ouverture de la 1re conversation : 4 messages restaurés');
  await send(a, 'Rappelle-moi mon prénom');
  ok(a.calls.omni[3].body.messages.length === 6, 'reprise de conversation : historique complet renvoyé (system + 4 + user)');

  console.log('\n[4] Réponse tardive : ne doit pas corrompre une autre conversation');
  let release; const gate = new Promise(r => { release = r; });
  const d = boot({}, { omniDelay: () => gate }); await tick(); setKey(d);
  d.$('modeChat').click(); await tick();
  d.$('chatlist').querySelector('.new-chat').click();
  await send(d, 'Question lente');
  const idA = d.ev('currentChat.id');
  d.$('chatlist').querySelector('.new-chat').click(); await tick();
  const idB = d.ev('currentChat.id');
  release(); await tick(60);
  ok(d.ev(`chats.find(c=>c.id==='${idA}').messages.at(-1).text`) === 'REP:Question lente', 'la réponse est enregistrée dans la conversation d’origine');
  ok(d.ev(`chats.find(c=>c.id==='${idB}').messages.length`) === 0, 'l’autre conversation reste vide');

  console.log('\n[5] Suppression');
  const before = a.ev('chats.length');
  const modalBtn = (x, label) => [...x.w.document.querySelectorAll('.modal-actions button')].find(b => b.textContent === label);
  a.w.document.querySelector('#chatlist .history-chat .chat-del').click(); await tick();
  ok(!!a.w.document.querySelector('.modal-overlay'), 'confirmation intégrée affichée (pas de boîte native)');
  modalBtn(a, 'Annuler').click(); await tick();
  ok(a.ev('chats.length') === before && !a.w.document.querySelector('.modal-overlay'), 'annulation de la confirmation : rien supprimé');
  const curId = a.ev('currentChat.id');
  a.w.document.querySelector('#chatlist .history-chat.selected .chat-del').click(); await tick();
  modalBtn(a, 'Supprimer').click(); await tick();
  ok(a.ev('chats.length') === before - 1 && !a.ev(`chats.some(c=>c.id==='${curId}')`), 'conversation supprimée');
  ok(a.ev('currentChat') === null && /supprimée/.test(a.$('messages').textContent), 'conversation ouverte supprimée : écran remis à zéro');
  ok(JSON.parse(a.w.localStorage.getItem('projectChats')).length === before - 1, 'suppression persistée dans localStorage');
  ok(a.ev("chats.filter(c=>c.kind==='project').length") === 2, 'les anciennes conversations Projet ne sont pas touchées');
  ok(a.w.localStorage.getItem('projectChats.backup-avant-v2') === legacyRaw, 'sauvegarde d’origine toujours intacte');

  console.log('\n[6] Mode Projet : Codex, OmniRoute, contexte');
  const p = boot({ projectChats: legacyRaw, omni: JSON.stringify({ base: 'x', key: 'sk-test', model: 'auto' }) }); await tick();
  await openProjectUI(p);
  ok(!!p.ev('active'), 'projet ouvert');
  p.$('chatlist').querySelector('.new-chat').click(); await tick();
  ok(p.ev('currentChat.kind') === 'project' && /proj/.test(p.ev('currentChat.root')), 'discussion projet liée à la racine');
  p.$('mode').value = 'codex'; await send(p, 'Crée page.html');
  ok(p.calls.codex.length === 1 && p.calls.codex[0] === 'Crée page.html', 'Codex : prompt transmis inchangé');
  ok(p.calls.omni.length === 0, 'Codex : pas d’appel OmniRoute');
  p.$('mode').value = 'omni'; await send(p, 'Analyse ceci');
  const pb = p.calls.omni[0].body;
  ok(p.calls.scan === 1 && /RACINE ACTIVE STRICTEMENT AUTORISÉE : C:\\P\\02-LOGICIELS\\proj/.test(pb.messages[0].content) && /CONTENU_PROJET/.test(pb.messages[0].content), 'OmniRoute projet : système + contexte + racine de sécurité inchangés');
  ok(pb.messages.length === 4 && pb.messages[1].content === 'Crée page.html' && pb.messages[2].content === 'CODEX_OK' && !pb.messages.some(m => /Codex travaille|Réflexion/.test(m.content)), 'historique projet : échange Codex inclus, placeholders exclus');
  await send(p, 'Et ensuite ?');
  const pb2 = p.calls.omni[1].body.messages;
  ok(pb2.length === 6 && pb2[3].content === 'Analyse ceci' && pb2[4].content === 'REP:Analyse ceci' && !pb2.some(m => /Codex travaille|Réflexion/.test(m.content)), 'projet : historique complet à la 2e question (sans placeholders)');
  p.$('modeChat').click(); await tick();
  ok(items(p).length === 0, 'retour Conversation : discussions Projet non mélangées');
  p.$('modeProject').click(); await tick();
  ok(p.$('title').textContent === 'proj' && /Racine de travail/.test(p.$('workspaceBadge').textContent), 'retour Projet : en-tête projet restauré');
  ok(items(p).length === 3, 'retour Projet : 3 conversations projet visibles (2 anciennes + 1)');

  console.log('\n[7] Redémarrage (persistance) et migration idempotente');
  const snap = {}; for (let i = 0; i < p.w.localStorage.length; i++) { const k = p.w.localStorage.key(i); snap[k] = p.w.localStorage.getItem(k); }
  const r = boot(snap); await tick();
  ok(r.ev('chats.length') === 3 && r.ev("chats.every(c=>c.kind)"), 'après redémarrage : 3 conversations relues');
  ok(r.w.localStorage.getItem('projectChats.backup-avant-v2') === legacyRaw, 'sauvegarde d’origine non écrasée');

  console.log('\n[8] Données illisibles : rien n’est perdu');
  const bad = boot({ projectChats: '{pas du json' }); await tick();
  ok(bad.w.localStorage.getItem('projectChats.backup-illisible') === '{pas du json', 'contenu illisible sauvegardé avant tout écrasement');

  console.log('\n[9] Erreurs JavaScript');
  ok(errors.length === 0, 'aucune erreur JS (' + errors.length + ')');
  if (errors.length) console.log(errors);
  console.log(`\nRÉSULTAT: ${pass} réussis, ${fail} échecs`);
  process.exit(fail ? 1 : 0);
})();
