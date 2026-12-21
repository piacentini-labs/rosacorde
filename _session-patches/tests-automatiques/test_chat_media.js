// PIÈCES JOINTES, RECHERCHE INTERNET, VISION, VOIX dans la discussion.
// 1) Fonctions pures (Node). 2) Interface COMPLÈTE (jsdom : index.html + tous ses scripts dans l'ordre) avec un faux processus principal :
//    images réellement placées dans la requête (image_url), documents lus, contexte de recherche et sources, modèle « aveugle » écarté
//    sans quarantaine, repli OCR signalé, métadonnées seules enregistrées, lecture à voix haute, modification d'image.
// SIMULATION d'interface : ne remplace pas l'essai réel avec les vraies instances (voir REPRISE-IA.md § 24).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }

console.log('\n[M1] Fonctions pures');
const L = require(dir + '/chat-media.js');
ok(L.kindOf('a.PNG') === 'image' && L.kindOf('r.pdf') === 'doc' && L.kindOf('x.docx') === 'doc' && L.kindOf('v.mp3') === 'audio' && L.kindOf('f.mp4') === 'video' && L.kindOf('c.js') === 'text' && L.kindOf('z.exe') === null, 'types de pièces jointes (image, document, audio, vidéo ; texte laissé à la saisie ; exécutable refusé)');
const W = (q, o) => L.wantsWeb(q, o).on;
ok(W('Quelles sont les dernières nouvelles sur Mars ?') && W('cherche sur internet le prix du cuivre') && W('Qui a gagné le match hier ? résultats du championnat 2026'), 'recherche automatique : actualité, demande explicite, année récente');
ok(!W('merci !') && !W('Écris un poème sur la mer') && !W('explique la photosynthèse'), 'pas de recherche automatique sans besoin');
ok(W('Comment fonctionne la photosynthèse ?', { modeCaps: ['text', 'search'] }) && !W('ok', { modeCaps: ['search'] }), 'Mode IA avec capacité « recherche » : recherche pour les vraies questions seulement');
ok(W('Quelle est la dernière version stable de React et ses changements ?', { modeCaps: ['text', 'code'] }) && W('Cette API est-elle dépréciée dans Node 24 ?', { modeCaps: ['code'] }) && !W('Écris une fonction qui trie un tableau', { modeCaps: ['text', 'code'] }) && !W('Que dit la documentation de React sur les hooks ?', { modeCaps: ['text'] }) && W('Que dit la documentation de React sur les hooks ?', { modeCaps: ['code'] }), 'Modes de développement (capacité « code ») : recherche seulement pour la documentation, les versions, les dépréciations (exigence du 12/10/2026)');
ok(W('Ajoute des statistiques récentes sur le télétravail en France', { modeCaps: ['text', 'pdf'] }) && !W('Rédige une lettre de motivation pour un poste de comptable', { modeCaps: ['text', 'pdf'] }) && L.wantsWeb('Vérifie les faits de ce paragraphe', { modeCaps: ['pdf'] }).why.includes('Documents'), 'Mode Documents (capacité « pdf ») : recherche pour les chiffres, statistiques et vérifications, pas pour une simple rédaction');
ok(W('bonjour à tous', { mode: 'on' }) && !W('dernières nouvelles', { mode: 'off' }) && !W('dernières nouvelles', { ephemeral: true }) && W('dernières nouvelles', { mode: 'on', ephemeral: true }), 'Toujours / Jamais ; discussion éphémère : jamais automatique, seulement si « Toujours »');
ok(L.looksBlind('Je ne peux pas voir l’image que vous avez partagée.') && L.looksBlind("I can't see the image you attached.") && L.looksBlind('Aucune image n’a été jointe à votre message.') && !L.looksBlind('L’image montre un chat roux sur un canapé.') && !L.looksBlind('Je ne peux pas te dire son âge exact, mais l’image montre un enfant.'), 'réponse « je ne vois pas l’image » reconnue (fr / en), vraie description acceptée');
const uc = L.buildUserContent('Décris', { images: [{ dataUrl: 'data:image/png;base64,AAA' }], docs: [{ block: '[Document joint : a.pdf]' }] });
ok(Array.isArray(uc) && uc[0].type === 'text' && /Document joint/.test(uc[0].text) && /DEMANDE DE L’UTILISATEUR :\nDécris$/.test(uc[0].text) && uc[1].type === 'image_url' && uc[1].image_url.url === 'data:image/png;base64,AAA', 'contenu multimodal au format OpenAI (texte + image_url)');
ok(L.buildUserContent('Q') === 'Q', 'sans pièce jointe : texte inchangé');
const long = 'intro '.repeat(400) + ('remplissage '.repeat(300) + '\n').repeat(20) + 'La clé du coffre est la tortue verte. ' + 'fin '.repeat(3000);
const rc = L.relevantChunks(long, 'Quelle est la clé du coffre ? tortue', 6000);
ok(rc.partial && rc.text.length <= 6000 + 200 && /tortue verte/.test(rc.text) && rc.text.startsWith('intro'), 'long document : début + passages liés à la question, dans le budget');
const paged = '[Page 1]\nSommaire du rapport.\n\n' + Array.from({ length: 12 }, (_, i) => '[Page ' + (i + 2) + ']\n' + 'texte ordinaire de la page. '.repeat(120) + (i === 6 ? ' Le budget prévisionnel 2027 est de 4,8 millions. ' + 'suite ordinaire. '.repeat(60) : '')).join('\n\n');
const rp = L.relevantChunks(paged, 'Quel est le budget prévisionnel 2027 ?', 6000);
ok(rp.partial && /4,8 millions/.test(rp.text) && /\[Page 8, suite\]/.test(rp.text) && rp.text.startsWith('[Page 1]'), 'long PDF : le passage retenu au milieu d’une page garde son repère (« [Page 8, suite] ») — références de page conservées (12/10/2026)');
const st = L.stripImages([{ role: 'user', content: [{ type: 'text', text: 'T' }, { type: 'image_url', image_url: { url: 'x' } }] }, { role: 'assistant', content: 'R' }]);
ok(st[0].content === 'T\n[Image non transmise]' && st[1].content === 'R', 'retrait des images (repli texte)');
const wav = L.wavFromSamples(new Float32Array([0, 0.5, -0.5, 1]), 16000);
ok(wav.length === 52 && String.fromCharCode(...wav.slice(0, 4)) === 'RIFF' && String.fromCharCode(...wav.slice(8, 12)) === 'WAVE' && new DataView(wav.buffer).getUint32(24, true) === 16000, 'WAV PCM 16 bits mono 16 kHz (format exigé par la dictée Windows)');
ok(L.cleanSearchQuery('Fais une recherche approfondie : quels sont les avantages des pompes à chaleur ?') === 'quels sont les avantages des pompes à chaleur ?' && L.cleanSearchQuery('Peux-tu faire une étude approfondie sur le télétravail') === 'le télétravail' && L.wantsDeep('état de l’art des batteries', { on: true }) && L.wantsDeep('les volcans', { on: true, modeId: 'etudes' }) && !L.wantsDeep('recherche approfondie', { on: false }), 'recherche approfondie : déclencheurs (Mode Études, demande explicite) et requête de repli nettoyée (constat réel : « Fais pas ci… »)');
ok(L.aspectFromPrompt('Crée une bannière pour mon site de boulangerie') === '16:9' && L.aspectFromPrompt('un fond d’écran de téléphone avec des étoiles') === '9:16' && L.aspectFromPrompt('un logo carré pour une association') === '1:1' && L.aspectFromPrompt('image 4:3 d’un salon') === '4:3' && L.aspectFromPrompt('un chat qui dort') === null, 'format d’image tiré de la consigne (bannière 16:9, fond d’écran de téléphone 9:16, logo 1:1, 4:3) ; rien sinon (12/10/2026)');
ok(L.plainForSpeech('**Gras** et `code` [1] https://x.org/a\n```js\nx=1\n```') === 'Gras et code lien (bloc de code)', 'texte lu à voix haute : Markdown, liens et code retirés');

// ------------------------------------------------------------------ interface complète
const page = fs.readFileSync(dir + '/index.html', 'utf8');
const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = order.map(f => [f, fs.readFileSync(dir + '/' + f, 'utf8')]);
const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'chatmedia-'));
const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
const CATALOG = ['claude/claude-opus-5-5', 'claude/claude-haiku-5-5', 'gemini/gemini-3-flash', 'auto'].map(id => ({ id }));
const providers = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A', defaultModel: '' }];
const keys = [{ id: 'k_a', providerId: 'omniroute', account: 'Compte A', hint: 'sk-…A', enabled: true, status: 'ok', priority: 1 }];
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function boot() {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set();
  const calls = { chat: [], web: [], ext: [], ocr: [], media: [], doc: [] };
  const beh = { blind: () => false };
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' })); w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.Audio = function (src) { this.src = src; this.play = async () => { calls.media.push('play'); }; this.pause = () => {}; };
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => ['02-LOGICIELS'], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {}, omniTest: async () => 'OK',
    omniStatus: async () => ({ state: 'ok', models: CATALOG.length, autostart: true }), onOmniStatus: () => {}, keysCount: async () => keys.length,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute ' + p.instanceLabel, port: '20128', priority: 1, label: 'A', enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: CATALOG.length } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: CATALOG }), mediaList: async () => [], mediaRead: async () => IMG,
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }), selftestLast: async () => null,
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    // Faux processus principal : pièces jointes, recherche, OCR, moteurs multimédia
    attachPick: async () => [{ path: 'C:\\x\\photo.png', name: 'photo.png', size: 1200 }, { path: 'C:\\x\\rapport.pdf', name: 'rapport.pdf', size: 90000 }, { path: 'C:\\x\\notes.txt', name: 'notes.txt', size: 10 }],
    attachImage: async p => ({ name: p.split('\\').pop(), mime: 'image/png', dataUrl: IMG, width: 1, height: 1, originalWidth: 1, originalHeight: 1, bytes: 70 }),
    docExtract: async p => { calls.doc.push(p); if (/plan\.docx$/.test(p)) return { ok: true, kind: 'docx', name: 'plan.docx', text: 'Plan du jardin (voir les schémas).', pages: null, chars: 34, truncated: false, warnings: ['3 image(s) incluse(s) dans le document : NON analysée(s) — seul le texte a été lu (joignez les images séparément pour les faire analyser).'], images: 3 }; return { ok: true, kind: 'pdf', name: 'rapport.pdf', text: '[Page 1]\nLe chiffre d’affaires 2025 est de 42 millions (MARQUEUR-PDF).', pages: 3, chars: 60, truncated: false, warnings: [], scannedPages: [], ocr: null }; },
    docImages: async (p, max) => { calls.doc.push('IMAGES:' + p); return { total: 3, images: [{ name: 'plan.docx — image1.png', dataUrl: IMG, width: 1, height: 1 }, { name: 'plan.docx — image2.jpeg', dataUrl: IMG, width: 1, height: 1 }] }; },
    webSearchStatus: async () => ({ enabled: true, providers: ['DuckDuckGo', 'Wikipédia'], lastOkAt: 0, lastError: '' }),
    webResearch: async q => { calls.web.push(q); return { query: q, context: 'RÉSULTATS DE RECHERCHE SUR INTERNET (requête : « ' + q + ' »)\n[1] Source A\nContenu lu : MARQUEUR-WEB', sources: [{ n: 1, title: 'Source A', url: 'https://example.org/a', provider: 'duckduckgo', read: true }, { n: 2, title: 'Source B', url: 'https://example.net/b', provider: 'wikipedia', read: false, readError: 'HTTP 403' }], errors: [], providers: ['duckduckgo'] }; },
    webResearchMany: async qs => { calls.web.push('MANY:' + qs.join('|')); return { query: qs.join(' | '), queries: qs, deep: true, context: 'RECHERCHE APPROFONDIE SUR INTERNET (' + qs.length + ' requêtes)\n[1] Etna\nTrouvée par la requête : « ' + qs[0] + ' »\nMARQUEUR-DEEP', sources: qs.map((q, i) => ({ n: i + 1, q, title: 'Source ' + (i + 1), url: 'https://exemple.org/' + i, read: true })), errors: [], providers: ['wikipedia'] }; },
    chatExportSave: async d => { calls.media.push({ export: d }); return { ok: true, file: 'C:\\x\\' + d.name }; },
    openExternal: async u => { calls.ext.push(u); return true; },
    ocrImage: async () => { calls.ocr.push(1); return 'TEXTE-OCR-RECONNU'; },
    winMediaCaps: async () => ({ ocr: ['fr-FR'], voices: [], recognizers: [] }),
    mediaGenerate: async d => { calls.media.push(d); if (d.category === 'voice') return { ok: true, dataUrl: 'data:audio/wav;base64,UklGRg==', trace: { used: 'Voix de Windows (hors ligne)' } }; if (d.category === 'image') return { ok: true, mime: 'image/png', dataUrl: IMG, file: 'C:\\m\\img.png', trace: { used: 'AI Horde', status: 'réussi', categoryLabel: 'Image' } }; return { ok: false, trace: { reason: 'non simulé' } }; },
    onMediaEvent: () => () => {}, engineDetect: async () => 'text',
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const last = body.messages[body.messages.length - 1];
      calls.chat.push({ model: body.model, messages: JSON.parse(JSON.stringify(body.messages)) });
      await tick(5);
      const hasImg = body.messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === 'image_url'));
      const lastTxt = typeof last.content === 'string' ? last.content : '';
      const txt = /propose 3 requêtes de recherche Web/.test(lastTxt) ? '["volcans actifs", "éruption Etna 2026", "volcano monitoring"]' : hasImg && beh.blind(body.model) ? 'Je ne peux pas voir l’image que vous avez partagée.' : 'Réponse de ' + body.model + (hasImg ? ' : je vois un pixel.' : '.');
      emit({ id, meta: { requested: body.model, model: body.model, headers: {}, account: 'Compte A' } });
      emit({ id, delta: txt }); await tick(3); return txt;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const [f, s] of scripts) { try { new vm.Script(s, { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  return { dom, w, doc: w.document, calls, beh, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const lastUser = c => { const m = c.messages[c.messages.length - 1]; return m.content; };
const textOf = content => Array.isArray(content) ? content.filter(p => p.type === 'text').map(p => p.text).join('\n') : String(content);

(async () => {
  console.log('\n[M2] Interface : barre 📎 ⏺ 🌐 et pièces jointes');
  const a = boot(); await tick(250);
  ok(!errors.length, 'aucune erreur au démarrage' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  ok(a.$('attachBtn') && a.$('recordBtn') && a.$('webBtn') && /Auto/.test(a.$('webBtn').textContent) && a.$('attachList').hidden, 'boutons Joindre, Enregistrer, Recherche Internet (Auto) ; liste vide masquée');
  a.$('modeChat').click(); await tick(40); a.ev('newChat()'); await tick(40);
  a.$('attachBtn').click();
  // Exigence modifiée : un fichier texte choisi avec 📎 est joint comme DOCUMENT (lu, passages pertinents s'il est long) au lieu
  // d'un message « glissez-le dans la saisie » (il était collé puis coupé à 20 000 caractères).
  await until(() => a.doc.querySelectorAll('#attachList .att-ready').length === 3);
  const chips = [...a.doc.querySelectorAll('#attachList .att-chip')];
  ok(chips.length === 3 && chips.every(c => c.classList.contains('att-ready')) && a.doc.querySelector('#attachList .att-thumb') && /3 p\. — 60 caractères lus/.test(a.$('attachList').textContent), 'image (vignette), PDF (3 pages, caractères lus) et fichier texte (joint comme document) prêts');
  ok(a.calls.doc.some(p => /notes\.txt$/.test(p)) && !/glissez/i.test(a.$('toast').textContent), 'fichier texte : lu par l’extraction de documents (plus d’invitation à le glisser dans la saisie)');

  console.log('\n[M3] Envoi : image transmise au modèle, document lu, profil multimodal');
  a.$('input').value = 'Que montre cette image et que dit le rapport ?'; a.$('send').click();
  await until(() => a.calls.chat.length >= 1 && a.ev('pendingRequests') === 0, 4000);
  const req = a.calls.chat[0], uc1 = lastUser(req);
  ok(Array.isArray(uc1) && uc1.some(p => p.type === 'image_url' && p.image_url.url === IMG), 'l’image est RÉELLEMENT dans la requête (image_url)');
  ok(/MARQUEUR-PDF/.test(textOf(uc1)) && /Document joint : rapport\.pdf — 3 page\(s\)/.test(textOf(uc1)) && /DEMANDE DE L’UTILISATEUR :\nQue montre/.test(textOf(uc1)), 'texte du PDF fourni au modèle avec la demande');
  ok(/a joint 2 document\(s\).*1 image\(s\)/.test(req.messages[0].content), 'consigne système : pièces jointes à analyser réellement');
  const lr = a.ev('lastRouteResult');
  ok(lr && lr.profile && lr.profile.id === 'multimodal', 'profil de routage « multimodal » pour une image (modèle d’abord, instance ensuite inchangé)');
  ok(a.$('attachList').hidden && a.doc.querySelectorAll('.msg.user .att-sent .att-chip').length === 3, 'pièces jointes retirées de la saisie et affichées dans la bulle envoyée');
  const saved = a.w.localStorage.getItem('projectChats') || '';
  ok(/"att":\[\{"kind":"image","name":"photo\.png"/.test(saved) && !/base64|MARQUEUR-PDF/.test(saved), 'enregistré : métadonnées seulement (ni image, ni texte du document)');
  ok(JSON.parse(a.w.localStorage.getItem('visionModels.v1') || '[]').length === 1, 'modèle ayant réellement analysé l’image mémorisé (capacité Vision vérifiée par l’usage)');

  console.log('\n[M4] Question de suivi : image et passages du document repris de la session');
  a.$('input').value = 'Et quelle est sa couleur ?'; a.$('send').click();
  await until(() => a.calls.chat.length >= 2 && a.ev('pendingRequests') === 0, 4000); await tick(50);
  const hist = a.calls.chat[1].messages;
  const prevUser = hist.find(m => m.role === 'user' && Array.isArray(m.content));
  ok(prevUser && prevUser.content.some(p => p.type === 'image_url') && /MARQUEUR-PDF/.test(textOf(prevUser.content)) && lastUser(a.calls.chat[1]) === 'Et quelle est sa couleur ?', 'historique : image et document du message précédent, nouvelle question en texte');

  console.log('\n[M5] Recherche Internet (Toujours) : contexte réel et sources cliquables');
  a.$('webBtn').click(); ok(a.$('webBtn').dataset.state === 'on' && a.w.localStorage.getItem('webSearch.mode') === 'on', '🌐 Toujours (réglage conservé)');
  a.$('input').value = 'Bonjour, résume la situation'; a.$('send').click();
  await until(() => a.calls.chat.length >= 3 && a.ev('pendingRequests') === 0 && a.doc.querySelector('.msg.assistant:last-of-type .reply-extras .rx-src'), 4000);
  ok(a.calls.web.length === 1 && /MARQUEUR-WEB/.test(textOf(lastUser(a.calls.chat[2]))) && /citer?|cite tes sources/.test(a.calls.chat[2].messages[0].content), 'pages lues données au modèle + consigne de citation');
  const srcBtns = [...a.doc.querySelectorAll('.msg.assistant:last-of-type .reply-extras .rx-src')];
  ok(srcBtns.length === 2 && /Source A/.test(srcBtns[0].textContent) && /extrait seulement/.test(srcBtns[1].textContent), 'sources affichées sous la réponse (page non lue signalée)');
  srcBtns[0].click(); await tick(20);
  ok(a.calls.ext[0] === 'https://example.org/a', 'clic sur une source : ouverture par le navigateur du système (adresse contrôlée côté principal)');
  const chat = a.ev('currentChat');
  ok(chat.messages.at(-1).sources && chat.messages.at(-1).sources.length === 2, 'sources enregistrées avec la réponse');
  a.ev('openChat(currentChat.id)'); await until(() => a.doc.querySelector('.reply-extras'), 2000);
  ok(a.doc.querySelectorAll('.reply-extras .rx-src').length === 2 && a.doc.querySelectorAll('.msg.user .att-sent').length >= 1, 'réouverture de la discussion : sources et pièces jointes réaffichées');
  // Recherche APPROFONDIE (demande explicite, mode « Toujours ») : requêtes proposées par le modèle, une seule synthèse numérotée.
  const nw = a.calls.web.length;
  a.$('input').value = 'Fais une recherche approfondie sur les volcans actifs'; a.$('send').click();
  await until(() => a.ev('pendingRequests') === 0 && a.calls.web.length > nw && a.doc.querySelector('.msg.assistant:last-of-type .reply-extras'), 6000);
  ok(a.calls.web.at(-1) === 'MANY:volcans actifs|éruption Etna 2026|volcano monitoring' && /MARQUEUR-DEEP/.test(textOf(lastUser(a.calls.chat.at(-1)))), 'recherche approfondie : 3 requêtes proposées par le modèle, pages lues fournies dans UN contexte');
  ok(/Recherche approfondie — 3 requête\(s\)/.test(a.doc.querySelector('.msg.assistant:last-of-type .reply-extras').textContent), 'requêtes affichées avec les sources');  a.$('webBtn').click(); a.$('webBtn').click(); ok(a.$('webBtn').dataset.state === 'auto', 'retour en Automatique');

  console.log('\n[M6] Modèle « aveugle » : écarté pour CETTE requête, sans quarantaine');
  a.beh.blind = m => m !== 'claude/claude-opus-5-5';
  a.$('attachBtn').click(); await until(() => a.doc.querySelectorAll('#attachList .att-ready').length === 2);
  const n0 = a.calls.chat.length;
  a.$('input').value = 'Décris la photo'; a.$('send').click();
  await until(() => a.ev('lastRouteResult') && a.ev('lastRouteResult').ok && a.calls.chat.length > n0 && /Réponse de claude\/claude-opus-5-5 : je vois/.test(a.doc.querySelector('.msg.assistant:last-of-type').textContent), 6000);
  const lr2 = a.ev('lastRouteResult');
  ok(lr2.ok && lr2.model === 'claude/claude-opus-5-5' && (lr2.attempts || []).some(x => /vision/.test(x.reason)), 'réponse « je ne vois pas l’image » refusée → modèle suivant (' + (lr2.attempts || []).map(x => x.model + ':' + x.outcome).join(', ') + ')');
  const blindModel = (lr2.attempts || []).find(x => /vision/.test(x.reason)).model;
  const blk = a.ev('routePairHealth')({ base: providers[0].baseUrl }, blindModel);
  ok(blk === null, 'le modèle sans vision reste utilisable pour le texte (aucune quarantaine ni pause)');
  // Mémoire de vision : image suivante → le modèle qui a réellement vu l'image passe en tête, celui qui l'a refusée en dernier.
  ok(a.ev('chatMedia.noVisionModels()').includes(blindModel), 'modèle ayant refusé l’image mémorisé (classé en dernier ensuite, jamais exclu)');
  a.$('attachBtn').click(); await until(() => a.doc.querySelectorAll('#attachList .att-ready').length === 2);
  a.$('input').value = 'Et cette autre photo ?'; a.$('send').click();
  await until(() => a.ev('pendingRequests') === 0 && a.ev('lastRouteResult') && a.ev('lastRouteResult').ok && /autre photo/.test(JSON.stringify(a.calls.chat.at(-1).messages.at(-1))), 6000);
  const lr3 = a.ev('lastRouteResult');
  ok(lr3.ranking[0] === 'claude/claude-opus-5-5' && lr3.ranking[lr3.ranking.length - 1] === blindModel && (lr3.attempts || []).length === 1, 'image suivante : modèle « vision » vérifié essayé en premier, réponse du 1er coup (classement : ' + lr3.ranking.join(' › ') + ' ; vision ' + a.ev('chatMedia.visionModels()') + ' ; refus ' + a.ev('chatMedia.noVisionModels()') + ' ; tentatives ' + (lr3.attempts||[]).map(x => x.model + ':' + x.outcome).join(',') + ')');

  console.log('\n[M7] Aucun modèle n’accepte l’image : repli OCR signalé');
  a.beh.blind = () => true;
  a.$('attachBtn').click(); await until(() => a.doc.querySelectorAll('#attachList .att-ready').length === 2);
  const n1 = a.calls.chat.length;
  a.$('input').value = 'Lis le texte de la capture'; a.$('send').click();
  await until(() => a.calls.ocr.length >= 1 && a.doc.querySelector('.msg.assistant:last-of-type .reply-extras'), 8000);
  const last = a.calls.chat.at(-1);
  ok(a.calls.ocr.length >= 1 && typeof lastUser(last) === 'string' && /TEXTE-OCR-RECONNU/.test(lastUser(last)) && /AUCUN modèle n’a pu la voir/.test(lastUser(last)) && a.calls.chat.length > n1, 'requête refaite SANS image, avec le texte reconnu par OCR (signalé au modèle)');
  ok(/OCR/.test(a.doc.querySelector('.msg.assistant:last-of-type .reply-extras').textContent), 'avertissement visible sous la réponse : analyse visuelle impossible, OCR utilisé');
  a.beh.blind = () => false;

  console.log('\n[M8] 🔊 Écouter une réponse, ✏️ Modifier une image générée');
  await until(() => a.doc.querySelector('.msg.assistant .tts-btn'), 2000);
  const tts = a.doc.querySelector('.msg.assistant .tts-btn');
  // Préférences de voix : voix choisie, débit et volume appliqués à la lecture.
  a.w.chatMedia.setTtsPrefs({ voice: 'Microsoft Hortense Desktop', rate: 2, volume: 0.4 });
  const A0 = a.w.Audio; let lastAudio = null; a.w.Audio = function (src) { A0.call(this, src); lastAudio = this; };
  tts.click(); await until(() => a.calls.media.some(x => x && x.category === 'voice'), 2000); await tick(30);
  const v = a.calls.media.find(x => x && x.category === 'voice');
  ok(v && v.ephemeral === true && !/\*\*/.test(v.prompt) && a.calls.media.includes('play') && /Arrêter/.test(tts.textContent), 'synthèse vocale demandée (non enregistrée dans la bibliothèque) puis lue');
  ok(v && v.voice === 'Microsoft Hortense Desktop' && v.rate === 2 && lastAudio && lastAudio.volume === 0.4, 'voix, débit et volume choisis dans les réglages appliqués à la lecture');
  a.w.chatMedia.setTtsPrefs({ voice: '', rate: 99, volume: 7 }); const tp = a.w.chatMedia.ttsPrefs();
  ok(tp.voice === '' && tp.rate === 5 && tp.volume === 1, 'préférences de voix bornées (débit -5…+5, volume 0…1)');
  a.w.Audio = A0;

  console.log('\n[M8c] Images incluses dans un document Word : jointes sur demande pour analyse visuelle (12/10/2026)');
  a.w.chatMedia.addPaths([{ path: 'C:\\x\\plan.docx', name: 'plan.docx', size: 5000 }]);
  await until(() => a.doc.querySelector('#attachList .att-more'), 2000);
  const more = a.doc.querySelector('#attachList .att-more');
  ok(more && /🖼️ \+ 3/.test(more.textContent), 'document avec 3 images incluses : bouton « 🖼️ + 3 »');
  more.click(); await until(() => a.ev('chatMedia.pending()').filter(p => p.kind === 'image' && /plan\.docx/.test(p.name)).length === 2, 2000); await tick(60);
  const pl = a.ev('chatMedia.pending()'), docIt = pl.find(p => p.name === 'plan.docx');
  ok(pl.filter(p => p.kind === 'image' && /plan\.docx — image/.test(p.name)).length === 2 && !a.doc.querySelector('#attachList .att-more') && /2 image\(s\) incluse\(s\) jointe\(s\).*sur 3 ; les autres ne sont PAS analysées/.test(docIt.warnings.join(' ')), 'images jointes comme vraies images (vision) ; l’avertissement dit lesquelles seront réellement analysées');
  for (const p of a.ev('chatMedia.pending()').slice()) { const c = [...a.doc.querySelectorAll('#attachList .att-chip')].find(ch => ch.textContent.includes(p.name)); if (c) c.querySelector('.att-x').click(); } await tick(40);

  console.log('\n[M8b] ⏺ Micro : absent, refusé, annulation (12/10/2026)');
  const md = { devs: [{ kind: 'videoinput' }], fail: null };
  Object.defineProperty(a.w.navigator, 'mediaDevices', { configurable: true, value: { enumerateDevices: async () => md.devs, getUserMedia: async () => { if (md.fail) throw Object.assign(new Error('x'), { name: md.fail }); return { getTracks: () => [{ stop() {} }] }; } } });
  a.w.MediaRecorder = function () { this.state = 'inactive'; this.start = () => { this.state = 'recording'; }; this.stop = () => { this.state = 'inactive'; setTimeout(() => this.onstop && this.onstop(), 0); }; };
  const toast = () => a.$('toast').textContent;
  a.$('recordBtn').click(); await tick(40);
  ok(/aucun micro détecté/.test(toast()) && a.$('recordBtn').textContent === '⏺', 'aucun micro : message clair, rien ne démarre');
  md.devs = [{ kind: 'audioinput' }]; md.fail = 'NotAllowedError'; a.$('recordBtn').click(); await tick(40);
  ok(/accès au micro refusé/.test(toast()) && /Confidentialité/.test(toast()), 'micro refusé par Windows : cause et réglage à ouvrir indiqués');
  md.fail = null; const before8 = a.ev('chatMedia.pending().length'); a.$('recordBtn').click(); await tick(40);
  ok(/^⏹ 0:0\d$/.test(a.$('recordBtn').textContent) && !a.$('recordCancelBtn').hidden, 'enregistrement : durée affichée sur le bouton (⏹ 0:00) et bouton ✖ Annuler visible');
  a.$('recordCancelBtn').click(); await tick(60);
  ok(/annulé/.test(toast()) && a.$('recordBtn').textContent === '⏺' && a.$('recordCancelBtn').hidden && a.ev('chatMedia.pending().length') === before8, '✖ : enregistrement annulé, rien n’est joint ni transcrit');
  a.ev("runMedia(currentChat, 'un phare', 'image')"); await until(() => a.doc.querySelector('.media-card .media-edit'), 3000);
  a.doc.querySelector('.media-card .media-edit').click(); await tick(20);
  const row = a.doc.querySelector('.edit-row input'); row.value = 'ciel étoilé';
  a.doc.querySelector('.edit-row .send').click(); await until(() => a.calls.media.filter(x => x && x.category === 'image').length >= 2, 3000);
  const ed = a.calls.media.filter(x => x && x.category === 'image').at(-1);
  ok(ed && ed.prompt === 'ciel étoilé' && ed.image === IMG && /✏️ Modifier l’image : ciel étoilé/.test(a.$('messages').textContent), 'modification : image d’origine + consigne envoyées au moteur (capacité image-edit)');
  // 🔁 Régénérer : sur une image GÉNÉRÉE seulement (pas sur une modification), même description, l'image précédente est gardée.
  await until(() => a.doc.querySelectorAll('.media-card').length >= 2 && a.doc.querySelectorAll('.media-card .media-regen').length >= 1, 3000); await tick(120);
  const cards = [...a.doc.querySelectorAll('.media-card')];
  const nImg0 = a.calls.media.filter(x => x && x.category === 'image').length;
  ok(cards.length >= 2 && cards[0].querySelector('.media-regen') && !cards[cards.length - 1].querySelector('.media-regen'), '🔁 Régénérer sous l’image générée, pas sous l’image MODIFIÉE (il faudrait l’image d’origine)');
  cards[0].querySelector('.media-regen').click(); await until(() => a.calls.media.filter(x => x && x.category === 'image').length > nImg0 && a.doc.querySelectorAll('.media-card').length > cards.length, 3000);
  const rg = a.calls.media.filter(x => x && x.category === 'image').at(-1);
  ok(rg && rg.prompt === 'un phare' && !rg.image && a.doc.querySelectorAll('.media-card').length === cards.length + 1, 'régénération : même description, nouvelle carte (l’ancienne image reste)');
  a.ev("runMedia(currentChat, 'une bannière pour un site de randonnée', 'image')"); await until(() => a.calls.media.filter(x => x && x.category === 'image').some(x => /bannière/.test(x.prompt)), 2000);
  ok(a.calls.media.filter(x => x && x.category === 'image').find(x => /bannière/.test(x.prompt)).aspectRatio === '16:9', 'format tiré de la consigne transmis au moteur (bannière → 16:9)');

  // ⤓ Exporter UNE réponse (Mode Documents) : seulement l'échange question → réponse, au format choisi.
  const lastA = [...a.doc.querySelectorAll('.msg.assistant')].reverse().find(m => m.querySelector('.mtool-export') && /Réponse de .*je vois/.test(m.textContent));
  lastA.querySelector('.mtool-export').click(); await tick(20);
  const items = [...a.doc.querySelectorAll('.exp-menu .exp-item')]; ok(items.length >= 3, 'menu des formats sous la réponse (' + items.map(i => i.textContent).join(', ') + ')');
  items[0].click(); await until(() => a.calls.media.some(x => x && x.export), 2000);
  const ex = a.calls.media.find(x => x && x.export).export;
  const exTxt = JSON.stringify(ex);
  ok(ex && /Réponse de/.test(exTxt) && (exTxt.match(/## Moi/g) || []).length === 1 && (exTxt.match(/## IA/g) || []).length === 1, 'export de l’échange seul (question + réponse), pas de toute la discussion : ' + ex.name + ' :: ' + String(ex.text || ex.html || '').slice(0, 300).replace(/\s+/g, ' '));  console.log('\n[M9] Capacités : recherche, vision, PDF d’après l’état réel');
  const rep = await a.ev('window.capabilities.refresh()');
  ok(rep.vision.state === 'available' && rep.search.state !== 'unavailable' && rep.pdf.state === 'available', 'Vision 🟢 (analyse réussie), Recherche 🟠 (fournisseurs actifs, non encore vérifiée), PDF 🟢 (lecture)');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));

  console.log('\nCHAT-MEDIA: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
