// Gestion des discussions : suppression simple et MULTIPLE (une seule confirmation), dossiers (créer, renommer, déplacer une ou
// plusieurs discussions, glisser-déposer, ouvrir / revenir, supprimer en gardant ou en supprimant les discussions), discussion ÉPHÉMÈRE
// (jamais écrite, bandeau, fermeture, réouverture de l'application, « Conserver »). Page réelle (jsdom) + renderer.js ; faux processus principal.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 25) => new Promise(r => setTimeout(r, ms));

function boot(seed = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  if (!seed.omni) w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = m => { throw new Error('alert natif interdit: ' + m); };
  w.confirm = () => { throw new Error('confirm natif interdit'); };
  w.prompt = () => { throw new Error('prompt natif interdit'); };
  const sent = [];
  w.api = {
    categories: async () => ['02-LOGICIELS'], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    list: async () => [], scan: async () => [], read: async () => 'x', omniModels: async () => ({ data: [] }), omniTest: async () => 'OK', onCodexEvent: () => {},
    omniChat: async (c, body) => { const q = body.messages[body.messages.length - 1].content; sent.push(q); return { choices: [{ message: { content: 'REP:' + q } }] }; }
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { w, doc: w.document, sent, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const snapshot = a => { const s = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); s[k] = a.w.localStorage.getItem(k); } return s; };
const stored = a => JSON.parse(a.w.localStorage.getItem('projectChats') || '[]');
const titles = a => [...a.doc.querySelectorAll('#chatlist .history-chat .chat-title')].map(x => x.textContent);
const tool = (a, re) => [...a.doc.querySelectorAll('#chatlist .chat-tool')].find(b => re.test(b.textContent));
const modalBtn = (a, re) => [...a.doc.querySelectorAll('.modal-overlay button')].find(b => re.test(b.textContent));
const modalText = a => (a.doc.querySelector('.modal-overlay p') || {}).textContent || '';
async function send(a, text) { a.$('input').value = text; a.$('send').click(); await tick(60); }
async function newChatWith(a, text) { a.$('chatlist').querySelector('.new-chat').click(); await tick(); await send(a, text); }
async function answerText(a, value, okRe) { await tick(); a.doc.querySelector('.modal-input').value = value; modalBtn(a, okRe).click(); await tick(60); }
async function choose(a, re) { await tick(); modalBtn(a, re).click(); await tick(60); }

(async () => {
  const a = boot(); await tick(80);
  a.$('modeChat').click(); await tick();

  console.log('\n[C1] Discussions normales');
  await newChatWith(a, 'Sujet un'); await newChatWith(a, 'Sujet deux'); await newChatWith(a, 'Sujet trois'); await newChatWith(a, 'Sujet quatre');
  ok(JSON.stringify(titles(a)) === JSON.stringify(['Sujet quatre', 'Sujet trois', 'Sujet deux', 'Sujet un']) && stored(a).length === 4, '4 discussions créées et enregistrées : ' + titles(a).join(', '));
  ok(a.$('chatlist').querySelector('.new-chat').textContent === '＋ Nouvelle discussion' && !!tool(a, /Éphémère/) && !!tool(a, /Dossier/) && !!tool(a, /Sélection/), 'barre d’outils : ＋ Nouvelle discussion, ⏳ Éphémère, 📁 Dossier, ☑ Sélection');

  console.log('\n[C2] Suppression simple (inchangée)');
  a.doc.querySelector('#chatlist .history-chat .chat-del').click(); await tick();
  ok(/Supprimer la discussion « Sujet quatre »/.test(modalText(a)), 'confirmation intégrée : « ' + modalText(a).split('\n')[0] + ' »');
  await choose(a, /^Supprimer$/);
  ok(JSON.stringify(titles(a)) === JSON.stringify(['Sujet trois', 'Sujet deux', 'Sujet un']) && stored(a).length === 3, 'discussion supprimée et persistée');

  console.log('\n[C3] Sélection multiple et suppression groupée (UNE confirmation)');
  tool(a, /Sélection/).click(); await tick();
  ok(a.doc.querySelectorAll('#chatlist .history-chat .chat-check').length === 3 && !!a.doc.querySelector('.chat-selbar') && !a.doc.querySelector('#chatlist .history-chat .chat-del'), 'mode sélection : une case par discussion, barre d’actions, pas de ✕ individuel');
  const rows = () => [...a.doc.querySelectorAll('#chatlist .history-chat')];
  rows()[0].click(); await tick(); rows()[2].click(); await tick();
  ok(a.doc.querySelector('.chat-selcount').textContent === '2 sélectionnées' && a.ev('currentChat && currentChat.title') !== 'Sujet un', 'clic = sélection (n’ouvre pas la discussion) : ' + a.doc.querySelector('.chat-selcount').textContent);
  // Exigence modifiée : le bouton s'appelle « Supprimer la sélection » (libellé demandé par l'utilisateur) ; comportement inchangé.
  const delBtn = () => [...a.doc.querySelectorAll('.chat-selbar button')].find(b => b.textContent === 'Supprimer la sélection');
  delBtn().click(); await tick();
  ok(/Supprimer définitivement 2 discussions/.test(modalText(a)) && /• Sujet trois/.test(modalText(a)) && /• Sujet un/.test(modalText(a)) && a.doc.querySelectorAll('.modal-overlay').length === 1, 'une seule confirmation, avec le nombre et les titres');
  await choose(a, /^Annuler$/);
  ok(stored(a).length === 3, 'Annuler : rien supprimé');
  delBtn().click(); await tick(); await choose(a, /Supprimer 2 discussions/);
  ok(JSON.stringify(titles(a)) === JSON.stringify(['Sujet deux']) && stored(a).length === 1 && stored(a)[0].title === 'Sujet deux', 'les 2 discussions sélectionnées supprimées, la 3e intacte');
  ok(!a.doc.querySelector('.chat-selbar'), 'après suppression : sortie du mode sélection');

  console.log('\n[C4] Dossiers : créer, déplacer (une / plusieurs / glisser), ouvrir, revenir, renommer');
  await newChatWith(a, 'Rapport A'); await newChatWith(a, 'Rapport B'); await newChatWith(a, 'Rapport C');
  tool(a, /Dossier/).click(); await answerText(a, 'Travail', /Créer/);
  const folders = () => JSON.parse(a.w.localStorage.getItem('chatFolders.v1') || '[]');
  ok(folders().length === 1 && folders()[0].name === 'Travail' && folders()[0].kind === 'chat', 'dossier « Travail » créé (mode Conversation) et enregistré');
  const fRow = name => [...a.doc.querySelectorAll('#chatlist .folder-row')].find(r => r.textContent.includes(name));
  ok(!!fRow('📁 Travail (0)'), 'dossier visible dans la liste : « 📁 Travail (0) »');
  const rowOf = t => rows().find(r => r.querySelector('.chat-title').textContent === t);
  rowOf('Rapport A').querySelector('.chat-move').click(); await choose(a, /📁 Travail/);
  ok(!titles(a).includes('Rapport A') && !!fRow('Travail (1)') && stored(a).find(c => c.title === 'Rapport A').folder === folders()[0].id, '⇢ : « Rapport A » rangé dans Travail (persisté), retiré de la vue générale');
  tool(a, /Sélection/).click(); await tick();
  rowOf('Rapport B').click(); await tick(); rowOf('Rapport C').click(); await tick();
  [...a.doc.querySelectorAll('.chat-selbar button')].find(b => /Déplacer/.test(b.textContent)).click(); await tick();
  ok(/Déplacer 2 discussions vers/.test(modalText(a)), 'déplacement multiple : « ' + modalText(a) + ' »');
  await choose(a, /Nouveau dossier/); await answerText(a, 'Archive', /Créer/);
  const arch = folders().find(f => f.name === 'Archive');
  ok(arch && stored(a).filter(c => c.folder === arch.id).map(c => c.title).sort().join(',') === 'Rapport B,Rapport C', 'les 2 discussions rangées dans un NOUVEAU dossier « Archive »');
  ok(JSON.stringify(titles(a)) === JSON.stringify(['Sujet deux']), 'vue générale : seulement les discussions sans dossier');
  // glisser-déposer
  const dragId = stored(a).find(c => c.title === 'Sujet deux').id;
  const drop = new a.w.Event('drop', { bubbles: true, cancelable: true }); drop.dataTransfer = { types: ['text/x-chat'], getData: t => t === 'text/x-chat' ? dragId : '' };
  fRow('Travail').dispatchEvent(drop); await tick(40);
  ok(stored(a).find(c => c.id === dragId).folder === folders().find(f => f.name === 'Travail').id && titles(a).length === 0, 'glisser-déposer d’une discussion sur « Travail »');
  fRow('Travail').click(); await tick();
  ok(JSON.stringify(titles(a).sort()) === JSON.stringify(['Rapport A', 'Sujet deux']) && !!a.doc.querySelector('#chatlist .folder-back'), 'ouvrir « Travail » : ses 2 discussions + « ← Toutes les discussions »');
  a.$('chatlist').querySelector('.new-chat').click(); await tick(); await send(a, 'Créée dans le dossier');
  ok(stored(a).find(c => c.title === 'Créée dans le dossier').folder === folders().find(f => f.name === 'Travail').id, 'nouvelle discussion créée depuis un dossier ouvert : rangée dedans');
  rowOf('Rapport A').click(); await tick();
  ok(a.ev('currentChat.title') === 'Rapport A' && a.doc.querySelectorAll('#messages .bubble').length === 2, 'ouvrir une discussion d’un dossier : messages restaurés');
  a.doc.querySelector('#chatlist .folder-back').click(); await tick();
  ok(!a.doc.querySelector('#chatlist .folder-back') && !!fRow('Travail (3)') && !!fRow('Archive (2)'), 'retour à la vue générale : Travail (3), Archive (2)');
  fRow('Archive').querySelector('.folder-act').click(); await answerText(a, 'Archives 2026', /Renommer/);
  ok(folders().some(f => f.name === 'Archives 2026') && !!fRow('Archives 2026 (2)'), 'dossier renommé : « Archives 2026 »');

  console.log('\n[C5] Supprimer un dossier : en gardant les discussions, puis avec ses discussions (nombre annoncé)');
  fRow('Archives 2026').querySelector('.folder-del').click(); await tick();
  ok(/contient 2 discussions/.test(modalText(a)) && !!modalBtn(a, /dossier seulement/) && !!modalBtn(a, /ET ses 2 discussions/), 'choix clair : « dossier seulement » ou « ET ses 2 discussions »');
  await choose(a, /dossier seulement/);
  ok(!folders().some(f => f.name === 'Archives 2026') && stored(a).filter(c => /Rapport [BC]/.test(c.title)).every(c => !c.folder) && titles(a).includes('Rapport B'), 'dossier supprimé, ses 2 discussions conservées dans « Sans dossier »');
  const nBefore = stored(a).length;
  fRow('Travail').querySelector('.folder-del').click(); await tick(); await choose(a, /ET ses 3 discussions/);
  ok(/DÉFINITIVE de 3 discussions/.test(modalText(a)), 'seconde confirmation avec le nombre : « ' + modalText(a).split('\n')[0] + ' »');
  await choose(a, /Supprimer 3 discussions/);
  ok(stored(a).length === nBefore - 3 && !folders().some(f => f.name === 'Travail') && JSON.stringify(titles(a).sort()) === JSON.stringify(['Rapport B', 'Rapport C']), 'dossier « Travail » et ses 3 discussions supprimés ; les autres intactes');
  a.$('modeProject').click(); await tick();
  ok(!a.doc.querySelector('#chatlist .folder-row'), 'les dossiers du mode Conversation n’apparaissent pas en mode Projet');
  a.$('modeChat').click(); await tick();

  console.log('\n[C6] Discussion éphémère');
  const permBefore = JSON.stringify(stored(a));
  tool(a, /Éphémère/).click(); await tick();
  ok(a.ev('currentChat.ephemeral') === true && !!a.$('ephBanner') && !a.$('ephBanner').hidden && /Discussion éphémère/.test(a.$('ephBanner').textContent), 'bandeau « Discussion éphémère » visible');
  await send(a, 'Secret éphémère 42');
  ok(a.sent.includes('Secret éphémère 42') && /REP:Secret éphémère 42/.test(a.$('messages').textContent), 'la discussion éphémère fonctionne (question envoyée, réponse affichée)');
  ok(JSON.stringify(stored(a)) === permBefore && !a.w.localStorage.getItem('projectChats').includes('Secret éphémère'), 'RIEN n’est écrit dans l’historique enregistré');
  ok(!!a.doc.querySelector('#chatlist .eph-chat') && !titles(a).some(t => /Secret/.test(t)), 'listée à part (⏳ Éphémères), jamais parmi l’historique normal');
  rows()[0].click(); await tick();
  ok(a.$('ephBanner').hidden && !!a.doc.querySelector('#chatlist .eph-chat'), 'on ouvre une discussion normale : bandeau masqué, l’éphémère reste accessible pendant la session');
  a.doc.querySelector('#chatlist .eph-chat').click(); await tick();
  ok(a.ev('currentChat.ephemeral') === true && /Secret éphémère 42/.test(a.$('messages').textContent), 'retour dans l’éphémère : contenu présent (mémoire seulement)');
  // fermeture / réouverture de l'application
  const snap = snapshot(a);
  const b = boot(snap); await tick(80); b.$('modeChat').click(); await tick();
  ok(!b.doc.querySelector('#chatlist .eph-chat') && !b.ev('chats.some(c => c.ephemeral)') && b.ev('chats.length') === stored(a).length && JSON.stringify(titles(b).sort()) === JSON.stringify(titles(a).sort()), 'réouverture : l’éphémère a disparu, les discussions normales sont toutes là');
  // éphémère vide quittée : disparaît
  tool(b, /Éphémère/).click(); await tick(); b.doc.querySelectorAll('#chatlist .history-chat')[0].click(); await tick();
  ok(!b.doc.querySelector('#chatlist .eph-chat'), 'une éphémère vide quittée disparaît d’elle-même');
  // ✕ Terminer (avec confirmation, contenu effacé)
  tool(b, /Éphémère/).click(); await tick(); await send(b, 'À effacer');
  [...b.$('ephBanner').querySelectorAll('button')].find(x => /Terminer/.test(x.textContent)).click(); await tick();
  ok(/Terminer la discussion éphémère/.test(modalText(b)), 'Terminer : confirmation');
  await choose(b, /^Effacer$/);
  ok(!b.ev('chats.some(c => c.ephemeral)') && b.ev('currentChat') === null && b.$('ephBanner').hidden, 'éphémère terminée : effacée, bandeau masqué');
  // 📌 Conserver → devient une discussion normale
  tool(b, /Éphémère/).click(); await tick(); await send(b, 'À garder');
  [...b.$('ephBanner').querySelectorAll('button')].find(x => /Conserver/.test(x.textContent)).click(); await tick();
  ok(stored(b).some(c => c.title === 'À garder' && !c.ephemeral && c.messages.length === 2) && titles(b).includes('À garder'), '📌 Conserver : la discussion entre dans l’historique enregistré');
  ok(JSON.stringify(stored(b).filter(c => c.title !== 'À garder')) === JSON.stringify(stored(a)), 'aucune discussion permanente modifiée ou supprimée par le mode éphémère');

  console.log('\n[C7] Données');
  ok(b.w.localStorage.getItem('chatsSchema') === '2' && !b.w.localStorage.getItem('projectChats').includes('"ephemeral"'), 'format des discussions inchangé (schéma 2), aucun indicateur éphémère enregistré');
  ok(errors.length === 0, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
